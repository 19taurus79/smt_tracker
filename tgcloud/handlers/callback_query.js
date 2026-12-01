import { api, db } from 'sdk';
import { eq } from 'sdk/db';
import { notificationSettings } from '../schema.js';
import { reportAppError } from '../lib/errorService.js';
import {
  DEFAULT_MEASUREMENT_INTERVAL_DAYS,
  DEFAULT_NOTIFICATION_TIME,
  DEFAULT_TIMEZONE_OFFSET_MINUTES,
} from '../lib/notifications.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export default async function callbackQueryHandler(query) {
  try {
    const data = query?.data || '';
    const userId = Number(query?.from?.id);
    const chatId = query?.message?.chat?.id || userId;
    if (!userId || !data.startsWith('notif:')) return;

    const now = Date.now();
    const existing = await db
      .select()
      .from(notificationSettings)
      .where(eq(notificationSettings.traineeTelegramId, userId))
      .get();

    const lang = existing?.language || 'uk';

    if (data === 'notif:disable') {
      if (existing) {
        await db
          .update(notificationSettings)
          .set({ enabled: false, updatedAt: now })
          .where(eq(notificationSettings.traineeTelegramId, userId))
          .run();
      } else {
        await db
          .insert(notificationSettings)
          .values({
            traineeTelegramId: userId,
            enabled: false,
            timeMode: 'auto',
            preferredTime: DEFAULT_NOTIFICATION_TIME,
            timezoneOffsetMinutes: DEFAULT_TIMEZONE_OFFSET_MINUTES,
            measurementIntervalDays: DEFAULT_MEASUREMENT_INTERVAL_DAYS,
            language: lang,
            updatedAt: now,
            createdAt: now,
          })
          .run();
      }

      const answerText =
        lang === 'en'
          ? 'Notifications turned off. You can re-enable them in Settings.'
          : lang === 'ru'
          ? 'Уведомления выключены. Включить их снова можно в Настройках.'
          : 'Сповіщення вимкнено. Увімкнути їх знову можна в Налаштуваннях.';

      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: answerText,
        show_alert: false,
      });

      if (chatId && query?.message?.message_id) {
        await api.editMessageReplyMarkup({
          chat_id: chatId,
          message_id: query.message.message_id,
          reply_markup: { inline_keyboard: [] },
        });
      }
      return;
    }

    if (data === 'notif:snooze_7d') {
      const intervalDays = existing?.measurementIntervalDays || DEFAULT_MEASUREMENT_INTERVAL_DAYS;
      // Set lastMeasurementReminderAt so next reminder triggers in 7 days
      const snoozedLastAt = now - Math.max(0, intervalDays - 7) * DAY_MS;

      if (existing) {
        await db
          .update(notificationSettings)
          .set({ lastMeasurementReminderAt: snoozedLastAt, updatedAt: now })
          .where(eq(notificationSettings.traineeTelegramId, userId))
          .run();
      } else {
        await db
          .insert(notificationSettings)
          .values({
            traineeTelegramId: userId,
            enabled: true,
            timeMode: 'auto',
            preferredTime: DEFAULT_NOTIFICATION_TIME,
            timezoneOffsetMinutes: DEFAULT_TIMEZONE_OFFSET_MINUTES,
            measurementIntervalDays: intervalDays,
            language: lang,
            lastMeasurementReminderAt: snoozedLastAt,
            updatedAt: now,
            createdAt: now,
          })
          .run();
      }

      const answerText =
        lang === 'en'
          ? 'Got it! I will remind you in 7 days.'
          : lang === 'ru'
          ? 'Хорошо! Напомню через 7 дней.'
          : 'Добре! Нагадаю через 7 днів.';

      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: answerText,
        show_alert: false,
      });

      if (chatId && query?.message?.message_id) {
        await api.editMessageReplyMarkup({
          chat_id: chatId,
          message_id: query.message.message_id,
          reply_markup: { inline_keyboard: [] },
        });
      }
    }
  } catch (err) {
    await reportAppError({
      source: 'server_handler',
      severity: 'warn',
      code: 'CALLBACK_QUERY_ERROR',
      message: err?.message || String(err),
      stack: err?.stack || '',
      endpoint: 'handlers/callback_query',
      user: query?.from,
    });
  }
}
