import { api, db } from 'sdk';
import { eq } from 'sdk/db';
import { trainees } from '../schema.js';
import { requireAuth, isCoachUser } from '../lib/auth.js';
import { COACH_CHAT_ID_NUM, COACH_CHAT_ID_STR } from '../lib/constants.js';
import { escapeHtml } from '../lib/html.js';
import { reportAppError, withErrorGuard } from '../lib/errorService.js';
import { resolveOrMigrateTraineeByUser } from '../lib/trainees.js';

export default withErrorGuard('syncTrainee', async function syncTrainee(input, ctx) {
  const user = requireAuth(ctx);
  const userId = Number(user.id);
  const now = Date.now();

  const cleanUsername = String(input?.username || user.username || '')
    .replace(/^@/, '')
    .trim();
  const cleanFirstName =
    String(input?.firstName || input?.name || user.first_name || '').trim() || 'Атлет';

  const existing = await resolveOrMigrateTraineeByUser({
    telegramId: userId,
    username: cleanUsername,
    firstName: cleanFirstName,
  });

  if (!existing) {
    const [newTrainee] = await db
      .insert(trainees)
      .values({
        telegramId: userId,
        username: cleanUsername,
        firstName: cleanFirstName,
        coachId: COACH_CHAT_ID_STR,
        status: 'new_lead',
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .run();

    if (!isCoachUser(user)) {
      try {
        await api.sendMessage({
          chat_id: COACH_CHAT_ID_NUM,
          text: [
            `🎯 <b>НОВИЙ АТЛЕТ ЗАПУСТИВ ДОДАТОК!</b>`,
            ``,
            `👤 <b>Атлет:</b> ${escapeHtml(cleanFirstName)} ${cleanUsername ? `(@${escapeHtml(cleanUsername)})` : ''}`,
            `🆔 <b>TG ID:</b> <code>${userId}</code>`,
            cleanUsername ? `💬 <i>Написати:</i> https://t.me/${escapeHtml(cleanUsername)}` : '',
          ]
            .filter(Boolean)
            .join('\n'),
          parse_mode: 'HTML',
          disable_web_page_preview: true,
        });
      } catch (notifyErr) {
        await reportAppError({
          source: 'bot_api',
          severity: 'warn',
          code: 'NEW_LEAD_NOTIFY_FAILED',
          message: `Не вдалося повідомити тренера про нового ліда: ${notifyErr?.message || notifyErr}`,
          endpoint: 'syncTrainee',
          user,
        });
      }
    }

    return { ok: true, trainee: newTrainee, created: true };
  }

  await db
    .update(trainees)
    .set({
      username: cleanUsername || existing.username,
      firstName: cleanFirstName && cleanFirstName !== 'Атлет' ? cleanFirstName : existing.firstName,
      updatedAt: now,
    })
    .where(eq(trainees.telegramId, userId))
    .run();

  const updated = await db
    .select()
    .from(trainees)
    .where(eq(trainees.telegramId, userId))
    .get();

  return { ok: true, trainee: updated || existing, created: false };
});
