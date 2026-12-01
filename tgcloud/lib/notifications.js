import { APP_URL } from './constants.js';
import { escapeHtml } from './html.js';
import { toMs } from './time.js';

export const DEFAULT_NOTIFICATION_TIME = '19:00';
export const DEFAULT_MEASUREMENT_INTERVAL_DAYS = 14;
export const DEFAULT_TIMEZONE_OFFSET_MINUTES = -120; // UTC+2

/**
 * Normalizes a time string to 'HH:MM' (24-hour). Returns fallback if invalid.
 */
export function normalizeTimeString(value, fallback = DEFAULT_NOTIFICATION_TIME) {
  if (typeof value !== 'string') return fallback;
  const match = value.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return fallback;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (!Number.isInteger(hh) || !Number.isInteger(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return fallback;
  }
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/**
 * Converts UTC timestamp to local minutes since midnight [0..1439] using JS getTimezoneOffset() convention.
 */
export function getLocalMinutesOfDay(utcMs, timezoneOffsetMinutes = DEFAULT_TIMEZONE_OFFSET_MINUTES) {
  const offsetMin = Number.isFinite(Number(timezoneOffsetMinutes))
    ? Number(timezoneOffsetMinutes)
    : DEFAULT_TIMEZONE_OFFSET_MINUTES;
  const localDate = new Date(utcMs - offsetMin * 60_000);
  return localDate.getUTCHours() * 60 + localDate.getUTCMinutes();
}

/**
 * Computes circular mean of workout completion times (in local timezone), rounded to nearest 30 minutes.
 */
export function computeAverageWorkoutTime(logs, timezoneOffsetMinutes = DEFAULT_TIMEZONE_OFFSET_MINUTES) {
  if (!Array.isArray(logs) || logs.length === 0) {
    return DEFAULT_NOTIFICATION_TIME;
  }

  let sumSin = 0;
  let sumCos = 0;
  let count = 0;

  for (const log of logs) {
    const rawTs = log?.completedAt || log?.createdAt;
    if (!rawTs) continue;
    const ms = toMs(rawTs, 0);
    if (!ms) continue;

    const mins = getLocalMinutesOfDay(ms, timezoneOffsetMinutes);
    const angle = (mins / 1440) * 2 * Math.PI;
    sumSin += Math.sin(angle);
    sumCos += Math.cos(angle);
    count += 1;
  }

  if (count === 0) {
    return DEFAULT_NOTIFICATION_TIME;
  }

  let avgAngle = Math.atan2(sumSin / count, sumCos / count);
  if (avgAngle < 0) avgAngle += 2 * Math.PI;

  const avgMinutes = (avgAngle / (2 * Math.PI)) * 1440;
  const roundedMinutes = (Math.round(avgMinutes / 30) * 30) % 1440;
  const hh = Math.floor(roundedMinutes / 60);
  const mm = roundedMinutes % 60;

  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/**
 * Checks whether current UTC time matches target 'HH:MM' in user's local timezone (hour-level window).
 */
export function isWithinNotificationHour(
  nowUtcMs,
  targetTime = DEFAULT_NOTIFICATION_TIME,
  timezoneOffsetMinutes = DEFAULT_TIMEZONE_OFFSET_MINUTES
) {
  const normalized = normalizeTimeString(targetTime);
  const [targetHour] = normalized.split(':').map(Number);
  const currentLocalMinutes = getLocalMinutesOfDay(nowUtcMs, timezoneOffsetMinutes);
  const currentLocalHour = Math.floor(currentLocalMinutes / 60);
  return currentLocalHour === targetHour;
}

/**
 * Builds localized Telegram message and inline keyboard for body measurement reminder.
 */
export function buildMeasurementReminderMessage({ lang = 'uk', daysSinceLast = 14, firstName = '' }) {
  const safeName = firstName ? escapeHtml(firstName) : '';
  const days = Math.max(1, Math.round(Number(daysSinceLast) || 14));
  const bodyUrl = `${APP_URL.replace(/\/$/, '')}/body`;

  if (lang === 'en') {
    const greeting = safeName ? `Hi, ${safeName}! ` : '';
    return {
      text: [
        `📏 <b>Time to log your weight &amp; body measurements!</b>`,
        ``,
        `${greeting}It has been <b>${days} days</b> since your last check-in.`,
        `Regular weight and circumference tracking (waist, chest, biceps, thigh) helps objectively analyze your SMT-1 progress.`,
        ``,
        `👇 <i>Tap below to record today's measurements in 30 seconds:</i>`,
      ].join('\n'),
      reply_markup: {
        inline_keyboard: [
          [{ text: '📏 Log Weight & Measurements', web_app: { url: bodyUrl } }],
          [
            { text: '⏰ Remind in 7 days', callback_data: 'notif:snooze_7d' },
            { text: '🔕 Turn off', callback_data: 'notif:disable' },
          ],
        ],
      },
    };
  }

  if (lang === 'ru') {
    const greeting = safeName ? `Привет, ${safeName}! ` : '';
    return {
      text: [
        `📏 <b>Пора записать вес и замеры тела!</b>`,
        ``,
        `${greeting}Прошло уже <b>${days} дн.</b> с последнего замера.`,
        `Регулярная фиксация веса и объёмов (талия, грудь, бицепс, бедро) нужна для объективного анализа твоего прогресса в SMT-1.`,
        ``,
        `👇 <i>Нажми кнопку ниже, чтобы внести данные за 30 секунд:</i>`,
      ].join('\n'),
      reply_markup: {
        inline_keyboard: [
          [{ text: '📏 Записать вес и замеры', web_app: { url: bodyUrl } }],
          [
            { text: '⏰ Напомнить через 7 дней', callback_data: 'notif:snooze_7d' },
            { text: '🔕 Выключить', callback_data: 'notif:disable' },
          ],
        ],
      },
    };
  }

  // Default: 'uk'
  const greeting = safeName ? `Привіт, ${safeName}! ` : '';
  return {
    text: [
      `📏 <b>Час записати вагу та заміри тіла!</b>`,
      ``,
      `${greeting}Минуло вже <b>${days} дн.</b> з останнього фіксування параметрів.`,
      `Регулярні заміри ваги та об'ємів (талія, груди, біцепс, стегно) потрібні для об'єктивного аналізу твого прогресу в SMT-1.`,
      ``,
      `👇 <i>Натисни кнопку нижче, щоб внести дані за 30 секунд:</i>`,
    ].join('\n'),
    reply_markup: {
      inline_keyboard: [
        [{ text: '📏 Записати вагу та заміри', web_app: { url: bodyUrl } }],
        [
          { text: '⏰ Нагадати через 7 днів', callback_data: 'notif:snooze_7d' },
          { text: '🔕 Вимкнути', callback_data: 'notif:disable' },
        ],
      ],
    },
  };
}
