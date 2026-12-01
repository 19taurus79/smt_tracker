import { api, BotApiError, db, EndpointError } from 'sdk';
import { desc, eq } from 'sdk/db';
import {
  bodyMeasurements,
  notificationLogs,
  notificationSettings,
  trainees,
  workoutLogs,
} from '../schema.js';
import { isCoachUser } from '../lib/auth.js';
import { withErrorGuard } from '../lib/errorService.js';
import { toMs } from '../lib/time.js';
import {
  buildMeasurementReminderMessage,
  computeAverageWorkoutTime,
  DEFAULT_MEASUREMENT_INTERVAL_DAYS,
  DEFAULT_TIMEZONE_OFFSET_MINUTES,
  isWithinNotificationHour,
} from '../lib/notifications.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export default withErrorGuard('dispatchReminders', async function dispatchReminders(input, ctx) {
  // If invoked from Mini App HTTP endpoint, only allow the coach
  if (ctx?.initData?.user && !isCoachUser(ctx.initData.user)) {
    throw new EndpointError('Forbidden', { code: 'FORBIDDEN' });
  }

  const dryRun = Boolean(input?.dryRun);
  const force = Boolean(input?.force);
  const onlyTelegramId = input?.telegramId ? Number(input.telegramId) : null;
  const now = Date.now();

  const allTrainees = await db.select().from(trainees).all();
  const allSettings = await db.select().from(notificationSettings).all();
  const settingsMap = new Map(allSettings.map((s) => [Number(s.traineeTelegramId), s]));

  let checked = 0;
  let sent = 0;
  let skipped = 0;
  let failed = 0;
  const details = [];

  for (const trainee of allTrainees) {
    const tgId = Number(trainee.telegramId);
    // Skip synthetic negative/placeholder IDs
    if (!Number.isFinite(tgId) || tgId <= 0) continue;
    if (onlyTelegramId && tgId !== onlyTelegramId) continue;

    checked += 1;
    const settings = settingsMap.get(tgId);
    const enabled = settings ? Boolean(settings.enabled) : true;

    if (!enabled && !force) {
      skipped += 1;
      continue;
    }

    const tzOffset = settings?.timezoneOffsetMinutes ?? DEFAULT_TIMEZONE_OFFSET_MINUTES;
    const timeMode = settings?.timeMode || 'auto';
    const intervalDays = settings?.measurementIntervalDays || DEFAULT_MEASUREMENT_INTERVAL_DAYS;
    const lang = settings?.language || 'uk';

    // Determine target notification time
    let targetTime = settings?.preferredTime || '19:00';
    if (timeMode === 'auto' || !settings) {
      const logs = await db
        .select()
        .from(workoutLogs)
        .where(eq(workoutLogs.traineeTelegramId, tgId))
        .all();
      targetTime = computeAverageWorkoutTime(logs, tzOffset);
    }

    if (!force && !isWithinNotificationHour(now, targetTime, tzOffset)) {
      skipped += 1;
      continue;
    }

    // Check cooldown since last reminder (avoid spamming daily)
    const lastReminderMs = settings?.lastMeasurementReminderAt
      ? toMs(settings.lastMeasurementReminderAt, 0)
      : 0;
    if (!force && lastReminderMs > 0 && now - lastReminderMs < intervalDays * DAY_MS) {
      skipped += 1;
      continue;
    }

    // Check latest body measurement date
    const latestMeasurement = await db
      .select()
      .from(bodyMeasurements)
      .where(eq(bodyMeasurements.traineeTelegramId, tgId))
      .orderBy(desc(bodyMeasurements.createdAt))
      .get();

    let baselineMs = 0;
    if (latestMeasurement) {
      const parsedDateMs = latestMeasurement.date ? Date.parse(latestMeasurement.date) : 0;
      const createdMs = toMs(latestMeasurement.createdAt, 0);
      baselineMs = Math.max(Number.isFinite(parsedDateMs) ? parsedDateMs : 0, createdMs);
    } else {
      baselineMs = toMs(trainee.createdAt, 0);
    }

    const daysSinceLast = baselineMs > 0 ? Math.floor((now - baselineMs) / DAY_MS) : intervalDays;

    if (!force && daysSinceLast < intervalDays) {
      skipped += 1;
      continue;
    }

    const message = buildMeasurementReminderMessage({
      lang,
      daysSinceLast,
      firstName: trainee.firstName || '',
    });

    if (dryRun) {
      sent += 1;
      details.push({
        telegramId: tgId,
        targetTime,
        daysSinceLast,
        status: 'dry_run',
      });
      continue;
    }

    try {
      await api.sendMessage({
        chat_id: tgId,
        text: message.text,
        parse_mode: 'HTML',
        reply_markup: message.reply_markup,
      });

      await db
        .insert(notificationLogs)
        .values({
          traineeTelegramId: tgId,
          type: 'measurement_reminder',
          status: 'sent',
          sentAt: now,
        })
        .run();

      if (settings) {
        await db
          .update(notificationSettings)
          .set({
            preferredTime: targetTime,
            lastMeasurementReminderAt: now,
            updatedAt: now,
          })
          .where(eq(notificationSettings.traineeTelegramId, tgId))
          .run();
      } else {
        await db
          .insert(notificationSettings)
          .values({
            traineeTelegramId: tgId,
            enabled: true,
            timeMode: 'auto',
            preferredTime: targetTime,
            timezoneOffsetMinutes: tzOffset,
            measurementIntervalDays: intervalDays,
            language: lang,
            lastMeasurementReminderAt: now,
            updatedAt: now,
            createdAt: now,
          })
          .run();
      }

      sent += 1;
      details.push({ telegramId: tgId, targetTime, daysSinceLast, status: 'sent' });
    } catch (err) {
      const isBlocked = err instanceof BotApiError && err.code === 403;
      const errMsg = err?.message || String(err);

      await db
        .insert(notificationLogs)
        .values({
          traineeTelegramId: tgId,
          type: 'measurement_reminder',
          status: isBlocked ? 'blocked' : 'failed',
          errorMessage: errMsg.slice(0, 500),
          sentAt: now,
        })
        .run();

      if (isBlocked) {
        if (settings) {
          await db
            .update(notificationSettings)
            .set({ enabled: false, updatedAt: now })
            .where(eq(notificationSettings.traineeTelegramId, tgId))
            .run();
        } else {
          await db
            .insert(notificationSettings)
            .values({
              traineeTelegramId: tgId,
              enabled: false,
              timeMode: 'auto',
              preferredTime: targetTime,
              timezoneOffsetMinutes: tzOffset,
              measurementIntervalDays: intervalDays,
              language: lang,
              updatedAt: now,
              createdAt: now,
            })
            .run();
        }
      }

      failed += 1;
      details.push({
        telegramId: tgId,
        status: isBlocked ? 'blocked' : 'failed',
        error: errMsg,
      });
    }
  }

  return {
    ok: true,
    dryRun,
    checked,
    sent,
    skipped,
    failed,
    details: details.slice(0, 50),
  };
});
