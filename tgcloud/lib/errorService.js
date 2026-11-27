import { api, db, EndpointError } from 'sdk';
import { and, eq, gte } from 'sdk/db';
import { errorLogs } from '../schema.js';
import { COACH_CHAT_ID_NUM } from './constants.js';
import { escapeHtml, truncateText } from './html.js';

const DEDUP_WINDOW_MS = 60 * 1000;

function safeStringify(obj, maxLen = 1100) {
  if (!obj) return '';
  try {
    const raw = typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2);
    return truncateText(raw, maxLen);
  } catch {
    return truncateText(String(obj), maxLen);
  }
}

/**
 * Logs any server or client error into SQLite `error_logs` and dispatches
 * a rich formatted HTML alert directly to Coach/Admin in Telegram.
 * Guaranteed NEVER to throw and NEVER to recurse infinitely.
 */
export async function reportAppError({
  source = 'server_endpoint',
  severity = 'error',
  code = '',
  message = 'Unknown error',
  stack = '',
  route = '',
  endpoint = '',
  user = null,
  context = null,
  appVersion = '',
  skipTelegram = false,
  forceNotify = false,
}) {
  const now = Date.now();
  const cleanMessage = truncateText(String(message || 'Unknown error'), 800);
  const cleanStack = truncateText(String(stack || ''), 1600);
  const cleanCode = truncateText(String(code || ''), 80);
  const cleanSource = truncateText(String(source || 'server_endpoint'), 60);
  const cleanRoute = truncateText(String(route || ''), 120);
  const cleanEndpoint = truncateText(String(endpoint || ''), 120);
  const userTgId = user?.id ? Number(user.id) : null;
  const username = user?.username ? String(user.username).replace(/^@/, '') : '';
  const firstName = user?.first_name || user?.firstName || '';

  const fingerprint = `${cleanSource}:${cleanEndpoint || cleanRoute}:${cleanCode}:${cleanMessage.slice(0, 100)}`;
  const contextStr = safeStringify(context, 1500);

  // 1. Check recent duplicate Telegram notifications to avoid alert storms
  let shouldNotifyTg = !skipTelegram;
  if (shouldNotifyTg && !forceNotify) {
    try {
      const recent = await db
        .select({ id: errorLogs.id })
        .from(errorLogs)
        .where(
          and(
            eq(errorLogs.fingerprint, fingerprint),
            eq(errorLogs.notifiedTg, 1),
            gte(errorLogs.createdAt, now - DEDUP_WINDOW_MS)
          )
        )
        .get();
      if (recent) {
        shouldNotifyTg = false;
      }
    } catch (e) {
      console.error('[errorService] dedup check failed:', e);
    }
  }

  // 2. Dispatch detailed alert to Coach/Admin in Telegram
  let notifiedTg = 0;
  if (shouldNotifyTg) {
    try {
      const severityEmoji = severity === 'fatal' ? '🔥' : severity === 'warn' ? '⚠️' : '🚨';
      const userLineParts = [];
      if (firstName) userLineParts.push(escapeHtml(firstName));
      if (username) userLineParts.push(`@${escapeHtml(username)}`);
      if (userTgId) userLineParts.push(`<code>${userTgId}</code>`);
      const userDisplay = userLineParts.length > 0 ? userLineParts.join(' · ') : 'Анонім / Unknown';

      const lines = [
        `${severityEmoji} <b>[${escapeHtml(severity.toUpperCase())}] ОШИБКА В SMT-1</b>`,
        ``,
        `📍 <b>Источник:</b> <code>${escapeHtml(cleanSource)}</code>`,
      ];

      if (cleanEndpoint) lines.push(`🔌 <b>Endpoint:</b> <code>${escapeHtml(cleanEndpoint)}</code>`);
      if (cleanRoute) lines.push(`🧭 <b>Экран/Route:</b> <code>${escapeHtml(cleanRoute)}</code>`);
      if (cleanCode) lines.push(`🏷 <b>Код:</b> <code>${escapeHtml(cleanCode)}</code>`);
      lines.push(`👤 <b>Пользователь:</b> ${userDisplay}`);
      if (appVersion) lines.push(`📦 <b>Версия:</b> <code>${escapeHtml(appVersion)}</code>`);
      lines.push(`🕒 <b>Время (UTC):</b> <code>${new Date(now).toISOString()}</code>`);

      lines.push(``, `❌ <b>Сообщение:</b>`);
      lines.push(`<pre>${escapeHtml(truncateText(cleanMessage, 700))}</pre>`);

      if (cleanStack) {
        lines.push(`🧵 <b>Stack Trace:</b>`);
        lines.push(`<pre>${escapeHtml(truncateText(cleanStack, 1100))}</pre>`);
      }

      if (contextStr) {
        lines.push(`🧩 <b>Контекст:</b>`);
        lines.push(`<pre>${escapeHtml(truncateText(contextStr, 700))}</pre>`);
      }

      if (username) {
        lines.push(`💬 <i>Связаться:</i> https://t.me/${escapeHtml(username)}`);
      }

      // Ensure Telegram 4096-char cap is respected safely
      const finalText = truncateText(lines.join('\n'), 3950);

      await api.sendMessage({
        chat_id: COACH_CHAT_ID_NUM,
        text: finalText,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      });
      notifiedTg = 1;
    } catch (sendErr) {
      console.error('[errorService] Failed to send error alert to Telegram:', sendErr);
    }
  }

  // 3. Persist in SQLite `error_logs`
  try {
    await db
      .insert(errorLogs)
      .values({
        fingerprint,
        source: cleanSource,
        severity: String(severity || 'error'),
        code: cleanCode || null,
        message: cleanMessage,
        stack: cleanStack || null,
        route: cleanRoute || null,
        endpoint: cleanEndpoint || null,
        userTelegramId: userTgId,
        username: username || null,
        appVersion: appVersion || null,
        contextJson: contextStr || null,
        notifiedTg,
        createdAt: now,
      })
      .run();
  } catch (dbErr) {
    console.error('[errorService] Failed to persist error log:', dbErr);
  }

  return { logged: true, notifiedTg: Boolean(notifiedTg) };
}

/**
 * Wraps a tgcloud endpoint handler so ANY uncaught exception:
 * 1) Gets persisted in `error_logs`
 * 2) Immediately sends a detailed alert to Coach/Admin in Telegram
 * 3) Surfaces a clean EndpointError instead of an opaque 500
 */
export function withErrorGuard(endpointName, handler) {
  return async function guardedEndpoint(input, ctx) {
    try {
      return await handler(input, ctx);
    } catch (err) {
      if (err instanceof EndpointError) {
        const code = err?.parameters?.code || 'ENDPOINT_ERROR';
        // Log non-auth validation errors as warnings without crashing flow
        if (code !== 'UNAUTHORIZED' && code !== 'FORBIDDEN') {
          await reportAppError({
            source: 'server_endpoint',
            severity: 'warn',
            code,
            message: err.message,
            stack: err.stack || '',
            endpoint: endpointName,
            user: ctx?.initData?.user || null,
            context: input,
          });
        }
        throw err;
      }

      const message = err?.message || String(err);
      await reportAppError({
        source: 'server_endpoint',
        severity: 'fatal',
        code: err?.code ? String(err.code) : 'UNHANDLED_SERVER_ERROR',
        message,
        stack: err?.stack || '',
        endpoint: endpointName,
        user: ctx?.initData?.user || null,
        context: input,
      });

      throw new EndpointError(
        `Помилка сервера (${endpointName}): ${truncateText(message, 180)}`,
        {
          code: 'SERVER_ERROR',
          endpoint: endpointName,
          logged: true,
        }
      );
    }
  };
}
