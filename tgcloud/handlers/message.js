import { api, db } from 'sdk';
import { eq } from 'sdk/db';
import { trainees } from '../schema.js';
import { APP_URL, COACH_CHAT_ID_NUM } from '../lib/constants.js';
import { isCoachUser } from '../lib/auth.js';
import { escapeHtml } from '../lib/html.js';
import { reportAppError } from '../lib/errorService.js';

export default async function messageHandler(message, ctx) {
  try {
    const chatId = message?.chat?.id;
    if (!chatId) return;
    const text = message.text || '';

    const fromUser = message.from;
    const isCoach = isCoachUser(fromUser);

    if (text.startsWith('/start') || text.startsWith('/app')) {
      if (fromUser && !isCoach) {
        try {
          const existing = await db
            .select()
            .from(trainees)
            .where(eq(trainees.telegramId, Number(fromUser.id)))
            .get();
          const isEstablished =
            existing && ((existing.totalWorkouts || 0) > 0 || existing.status === 'active');

          if (!isEstablished) {
            const safeName = escapeHtml(fromUser.first_name || 'Атлет');
            const safeUsername = fromUser.username ? escapeHtml(fromUser.username) : '';
            await api.sendMessage({
              chat_id: COACH_CHAT_ID_NUM,
              text: [
                `🎯 <b>НОВИЙ АТЛЕТ ЗАПУСТИВ БОТА!</b>`,
                ``,
                `👤 <b>Атлет:</b> ${safeName}${safeUsername ? ` (@${safeUsername})` : ''}`,
                `🆔 <b>TG ID:</b> <code>${fromUser.id}</code>`,
                `⚡️ <i>Натиснув /start та відкрив SMT-1</i>`,
                safeUsername
                  ? `━━━━━━━━━━━━━━━━━━\n💬 <i>Написати:</i> https://t.me/${safeUsername}`
                  : '',
              ]
                .filter(Boolean)
                .join('\n'),
              parse_mode: 'HTML',
              disable_web_page_preview: true,
            });
          }
        } catch (err) {
          await reportAppError({
            source: 'server_handler',
            severity: 'warn',
            code: 'BOT_START_NOTIFY_ERROR',
            message: err?.message || String(err),
            stack: err?.stack || '',
            endpoint: 'handlers/message',
            user: fromUser,
          });
        }
      }

      const lines = [
        '🔥 <b>Вітаємо в SMT-1 Tracker!</b>',
        '',
        '⚡️ <b>СМТ-1 (Високощільний тренінг)</b> — 36 тренувань, відпочинок суворо 30 секунд.',
        '',
        'Тисніть кнопку нижче, щоб відкрити трекер на повний екран:',
      ];

      await api.sendMessage({
        chat_id: chatId,
        text: lines.join('\n'),
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [
              {
                text: '⚡️ Відкрити SMT-1 Трекер',
                web_app: { url: APP_URL },
              },
            ],
            [
              {
                text: '🏆 Канал Результатів та Челенджу',
                url: 'https://t.me/athletic_league',
              },
            ],
          ],
        },
      });
      return;
    }

    if (text.startsWith('/coach')) {
      await api.sendMessage({
        chat_id: chatId,
        text: "👤 <b>Головний Тренер Челенджу:</b> @OnyshchenkoSergey\n\nВи можете надіслати запитання щодо техніки, підбору робочих ваг або харчування:",
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [
              {
                text: '💬 Написати Тренеру',
                url: 'https://t.me/OnyshchenkoSergey',
              },
            ],
          ],
        },
      });
      return;
    }

    if (text.startsWith('/results') || text.startsWith('/channel')) {
      const lines = [
        '🏆 <b>Офіційний Канал Результатів та Челенджу СМТ:</b>',
        '',
        'Тут публікуються щоденні звіти атлетів, рейтинг Індексу Атлетичності, спільний тоннаж ліги та поради Головного Тренера.',
        '',
        '👇 <i>Приєднуйтесь до каналу та слідкуйте за успіхами команди:</i>',
      ];

      await api.sendMessage({
        chat_id: chatId,
        text: lines.join('\n'),
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [
              {
                text: '🏆 Перейти в Канал Результатів',
                url: 'https://t.me/athletic_league',
              },
            ],
            [
              {
                text: '⚡️ Відкрити SMT-1 Трекер',
                web_app: { url: APP_URL },
              },
            ],
          ],
        },
      });
      return;
    }

    if (text.startsWith('/rules')) {
      const rules = [
        '📜 <b>ЗОЛОТІ ПРАВИЛА СМТ-1:</b>',
        '',
        '1. ⏱ <b>Відпочинок між підходами</b> — суворо до 30 секунд.',
        '2. ⚡️ <b>Тривалість тренування</b> — 24-30 хвилин (24 підходи).',
        '3. ⚖️ <b>Підбір робочих ваг</b> — атлет самостійно або за планом тренера підбирає вагу для збереження чистоти техніки та інтенсивності.',
        '4. 🏆 <b>Індекс Атлетичності</b> — розраховується автоматично за тоннажем та щільністю роботи.',
      ];

      await api.sendMessage({
        chat_id: chatId,
        text: rules.join('\n'),
        parse_mode: 'HTML',
      });
    }
  } catch (err) {
    await reportAppError({
      source: 'server_handler',
      severity: 'error',
      code: 'MESSAGE_HANDLER_FAILED',
      message: err?.message || String(err),
      stack: err?.stack || '',
      endpoint: 'handlers/message',
      user: message?.from || null,
      context: { chatId: message?.chat?.id, text: message?.text },
    });
  }
}
