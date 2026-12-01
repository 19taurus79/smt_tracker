import { db } from 'sdk';
import { eq } from 'sdk/db';
import { notificationSettings, workoutLogs } from '../schema.js';
import { requireAuth } from '../lib/auth.js';
import { withErrorGuard } from '../lib/errorService.js';
import {
  computeAverageWorkoutTime,
  DEFAULT_MEASUREMENT_INTERVAL_DAYS,
  DEFAULT_TIMEZONE_OFFSET_MINUTES,
  normalizeTimeString,
} from '../lib/notifications.js';

export default withErrorGuard(
  'updateNotificationSettings',
  async function updateNotificationSettings(input, ctx) {
    const user = requireAuth(ctx);
    const userId = Number(user.id);
    const now = Date.now();

    const existing = await db
      .select()
      .from(notificationSettings)
      .where(eq(notificationSettings.traineeTelegramId, userId))
      .get();

    const tzOffset = Number.isFinite(Number(input?.timezoneOffsetMinutes))
      ? Number(input.timezoneOffsetMinutes)
      : existing?.timezoneOffsetMinutes ?? DEFAULT_TIMEZONE_OFFSET_MINUTES;

    const timeMode =
      input?.timeMode === 'manual' || input?.timeMode === 'auto'
        ? input.timeMode
        : existing?.timeMode || 'auto';

    let preferredTime;
    if (timeMode === 'auto') {
      const logs = await db
        .select()
        .from(workoutLogs)
        .where(eq(workoutLogs.traineeTelegramId, userId))
        .all();
      preferredTime = computeAverageWorkoutTime(logs, tzOffset);
    } else {
      preferredTime = normalizeTimeString(
        input?.preferredTime || existing?.preferredTime || '19:00'
      );
    }

    const enabled =
      typeof input?.enabled === 'boolean'
        ? input.enabled
        : existing?.enabled ?? true;

    const language = ['uk', 'ru', 'en'].includes(input?.language)
      ? input.language
      : existing?.language || 'uk';

    const intervalDays =
      Number.isFinite(Number(input?.measurementIntervalDays)) &&
      Number(input.measurementIntervalDays) >= 7 &&
      Number(input.measurementIntervalDays) <= 60
        ? Math.round(Number(input.measurementIntervalDays))
        : existing?.measurementIntervalDays ?? DEFAULT_MEASUREMENT_INTERVAL_DAYS;

    if (existing) {
      await db
        .update(notificationSettings)
        .set({
          enabled,
          timeMode,
          preferredTime,
          timezoneOffsetMinutes: tzOffset,
          measurementIntervalDays: intervalDays,
          language,
          updatedAt: now,
        })
        .where(eq(notificationSettings.traineeTelegramId, userId))
        .run();
    } else {
      await db
        .insert(notificationSettings)
        .values({
          traineeTelegramId: userId,
          enabled,
          timeMode,
          preferredTime,
          timezoneOffsetMinutes: tzOffset,
          measurementIntervalDays: intervalDays,
          language,
          updatedAt: now,
          createdAt: now,
        })
        .run();
    }

    const updated = await db
      .select()
      .from(notificationSettings)
      .where(eq(notificationSettings.traineeTelegramId, userId))
      .get();

    return {
      ok: true,
      settings: updated,
    };
  }
);
