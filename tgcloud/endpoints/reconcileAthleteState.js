import { api, db } from 'sdk';
import { and, desc, eq, ne } from 'sdk/db';
import {
  bodyMeasurements,
  notificationSettings,
  trainees,
  userStates,
  workoutLogs,
  workoutRecommendations,
} from '../schema.js';
import { computeAverageWorkoutTime, DEFAULT_TIMEZONE_OFFSET_MINUTES } from '../lib/notifications.js';
import { requireAuth, isCoachUser } from '../lib/auth.js';
import { COACH_CHAT_ID_NUM, COACH_CHAT_ID_STR } from '../lib/constants.js';
import { escapeHtml } from '../lib/html.js';
import { formatIso, toMs } from '../lib/time.js';
import { withErrorGuard, reportAppError } from '../lib/errorService.js';
import { resolveOrMigrateTraineeByUser } from '../lib/trainees.js';
import { upsertWorkoutLog } from '../lib/workouts.js';
import { upsertBodyMeasurement } from '../lib/measurements.js';

function formatServerSnapshot({
  trainee,
  logs,
  measurements,
  userStateRow,
  recommendations,
}) {
  const formattedLogs = (logs || []).map((log) => {
    let exercises = [];
    try {
      exercises = log.exercisesJson
        ? typeof log.exercisesJson === 'string'
          ? JSON.parse(log.exercisesJson)
          : log.exercisesJson
        : [];
    } catch {
      exercises = [];
    }

    return {
      id: log.id,
      workoutNumber: Number(log.workoutNumber),
      microcycle: Number(log.microcycle) || 1,
      durationSeconds: Number(log.durationSeconds) || 0,
      tonnageKg: Number(log.tonnageKg) || 0,
      powerKgPerMin: Number(log.powerKgPerMin) || 0,
      athleticScore: Number(log.athleticScore) || 0,
      notes: log.notes || '',
      exercises: Array.isArray(exercises) ? exercises : [],
      source: log.source || 'finish',
      completedAt: formatIso(log.completedAt || log.createdAt),
      completedAtMs: toMs(log.completedAt || log.createdAt),
      updatedAtMs: toMs(log.updatedAt || log.createdAt),
    };
  });

  const formattedMeasurements = (measurements || []).map((m) => ({
    id: m.clientId || `m-${m.id}`,
    serverId: m.id,
    date: m.date || formatIso(m.createdAt).split('T')[0],
    weightKg: Number(m.weightKg),
    waistCm: m.waistCm ?? undefined,
    bicepsCm: m.bicepsCm ?? undefined,
    chestCm: m.chestCm ?? undefined,
    thighCm: m.thighCm ?? undefined,
    hipsCm: m.hipsCm ?? undefined,
    notes: m.notes || undefined,
    updatedAtMs: toMs(m.updatedAt || m.createdAt),
  }));

  let parsedUserState = null;
  if (userStateRow?.payloadJson) {
    try {
      parsedUserState =
        typeof userStateRow.payloadJson === 'string'
          ? JSON.parse(userStateRow.payloadJson)
          : userStateRow.payloadJson;
    } catch {
      parsedUserState = null;
    }
  }

  const formattedRecs = (recommendations || []).map((r) => {
    let plan = [];
    try {
      plan = typeof r.planJson === 'string' ? JSON.parse(r.planJson) : r.planJson || [];
    } catch {
      plan = [];
    }
    return {
      id: r.id,
      traineeTelegramId: Number(r.traineeTelegramId),
      microcycle: Number(r.microcycle) || 1,
      workoutNumber: Number(r.workoutNumber) || 1,
      workoutInMicrocycle: Number(r.workoutInMicrocycle) || ((Number(r.workoutNumber) - 1) % 9) + 1,
      title: r.title || '',
      coachNote: r.coachNote || '',
      restSeconds: r.restSeconds ? Number(r.restSeconds) : undefined,
      plan: Array.isArray(plan) ? plan : [],
      status: r.status || 'active',
      appliedAt: r.appliedAt ? toMs(r.appliedAt) : undefined,
      createdAt: toMs(r.createdAt),
      updatedAt: toMs(r.updatedAt),
    };
  });

  return {
    trainee: trainee
      ? {
          telegramId: Number(trainee.telegramId),
          username: trainee.username || '',
          firstName: trainee.firstName || 'Атлет',
          currentMicrocycle: Number(trainee.currentMicrocycle) || 1,
          currentWorkout: Number(trainee.currentWorkout) || 1,
          totalWorkouts: Number(trainee.totalWorkouts) || formattedLogs.length,
          weightKg: Number(trainee.weightKg) || 80,
          athleticScore: Number(trainee.athleticScore) || 70,
          status: trainee.status || 'active',
          updatedAtMs: toMs(trainee.updatedAt),
        }
      : null,
    workouts: formattedLogs,
    measurements: formattedMeasurements,
    userState: parsedUserState,
    userStateUpdatedAtMs: userStateRow?.updatedAt ? toMs(userStateRow.updatedAt) : 0,
    recommendations: formattedRecs,
  };
}

export default withErrorGuard(
  'reconcileAthleteState',
  async function reconcileAthleteState(input, ctx) {
    const user = requireAuth(ctx);
    const userId = Number(user.id);
    const now = Date.now();
    const {
      action = 'pull',
      workoutsToSync = [],
      measurementsToSync = [],
      profile = null,
      userState = null,
      markRecommendationAppliedIds = [],
      transferMeta = null,
    } = input || {};

    // Ensure any coach-added synthetic record matches & upgrades to real Telegram ID
    await resolveOrMigrateTraineeByUser({
      telegramId: userId,
      username: profile?.username || user.username || '',
      firstName: profile?.firstName || user.first_name || '',
      weightKg: profile?.weightKg,
    });

    const syncedWorkouts = [];
    const syncedMeasurements = [];
    let updatedUserState = false;

    if (action === 'push_reconcile') {
      // 1. Authoritative athlete workouts push (athlete's local data overwrites differing server rows)
      if (Array.isArray(workoutsToSync) && workoutsToSync.length > 0) {
        for (const w of workoutsToSync) {
          if (!w || !w.workoutNumber) continue;
          const res = await upsertWorkoutLog({
            user,
            payload: {
              ...w,
              silent: true,
              forceNotify: false,
              authoritativeOverwrite: true,
            },
            sourceOverride: 'reconcile',
          });
          syncedWorkouts.push({
            workoutNumber: Number(w.workoutNumber),
            microcycle: Number(w.microcycle) || 1,
            action: res.action,
          });
        }
      }

      // 2. Authoritative athlete body measurements push
      if (Array.isArray(measurementsToSync) && measurementsToSync.length > 0) {
        for (const m of measurementsToSync) {
          if (!m || !Number(m.weightKg)) continue;
          const res = await upsertBodyMeasurement({ user, payload: m });
          if (res.ok) {
            syncedMeasurements.push({
              clientId: res.clientId,
              action: res.action,
            });
          }
        }
      }

      // 3. Authoritative athlete profile progress update
      if (profile && typeof profile === 'object') {
        const existingTrainee = await db
          .select()
          .from(trainees)
          .where(eq(trainees.telegramId, userId))
          .get();

        const cleanName = String(profile.firstName || user.first_name || existingTrainee?.firstName || 'Атлет').trim();
        const cleanUsername = String(profile.username || user.username || existingTrainee?.username || '')
          .replace(/^@/, '')
          .trim();

        const nextValues = {
          username: cleanUsername,
          firstName: cleanName,
          gender: profile.gender === 'female' ? 'female' : existingTrainee?.gender || 'male',
          age: Number(profile.age) || existingTrainee?.age || 28,
          currentMicrocycle: Number(profile.currentMicrocycle) || existingTrainee?.currentMicrocycle || 1,
          currentWorkout: Number(profile.currentWorkout) || existingTrainee?.currentWorkout || 1,
          weightKg: Number(profile.weightKg) || existingTrainee?.weightKg || 80,
          updatedAt: now,
        };

        if (existingTrainee) {
          await db
            .update(trainees)
            .set(nextValues)
            .where(eq(trainees.telegramId, userId))
            .run();
        } else {
          await db
            .insert(trainees)
            .values({
              telegramId: userId,
              ...nextValues,
              coachId: COACH_CHAT_ID_STR,
              totalWorkouts: syncedWorkouts.length,
              status: syncedWorkouts.length > 0 ? 'active' : 'new_lead',
              createdAt: now,
            })
            .run();
        }
      }

      // 4. Full compact userState persistence (no 4096-byte TG CloudStorage cap)
      if (userState && typeof userState === 'object') {
        const payloadStr = JSON.stringify(userState);
        await db
          .insert(userStates)
          .values({
            telegramId: userId,
            payloadJson: payloadStr,
            updatedAt: now,
            createdAt: now,
          })
          .onConflictDoUpdate({
            target: userStates.telegramId,
            set: {
              payloadJson: payloadStr,
              updatedAt: now,
            },
          })
          .run();
        updatedUserState = true;
      }

      // 5. Mark recommendations applied on device
      if (Array.isArray(markRecommendationAppliedIds) && markRecommendationAppliedIds.length > 0) {
        for (const recId of markRecommendationAppliedIds) {
          const numId = Number(recId);
          if (!Number.isFinite(numId) || numId <= 0) continue;
          try {
            const existingRec = await db
              .select()
              .from(workoutRecommendations)
              .where(
                and(
                  eq(workoutRecommendations.id, numId),
                  eq(workoutRecommendations.traineeTelegramId, userId)
                )
              )
              .get();
            if (existingRec && existingRec.status === 'active') {
              await db
                .update(workoutRecommendations)
                .set({
                  status: 'applied',
                  appliedAt: now,
                  updatedAt: now,
                })
                .where(eq(workoutRecommendations.id, numId))
                .run();
            }
          } catch {}
        }
      }

      // 6. Notify Coach ONCE with concise summary if missing/differing workouts were recovered or cross-domain transfer happened
      if ((syncedWorkouts.length > 0 || transferMeta) && !isCoachUser(user)) {
        try {
          const uname = (profile?.username || user.username || '').replace(/^@/, '');
          const label = uname ? `@${escapeHtml(uname)}` : escapeHtml(profile?.firstName || user.first_name || 'Атлет');
          const summaryNums = syncedWorkouts
            .slice(0, 12)
            .map((w) => `#${w.workoutNumber}`)
            .join(', ');
          const extra = syncedWorkouts.length > 12 ? ` (+${syncedWorkouts.length - 12})` : '';
          await api.sendMessage({
            chat_id: COACH_CHAT_ID_NUM,
            text: [
              transferMeta
                ? `📲 <b>ПЕРЕНОС ДАНИХ У БОТ (CloudStorage)</b>`
                : `🔄 <b>АВТО-СИНХРОНІЗАЦІЯ ДАНИХ АТЛЕТА</b>`,
              ``,
              `👤 <b>Атлет:</b> ${label}`,
              transferMeta
                ? `🌐 <b>З домену:</b> <code>${escapeHtml(transferMeta.sourceHost || 'vercel')}</code> (${escapeHtml(transferMeta.trigger || 'auto')}, у хмарі: ${Number(transferMeta.workoutsCount || 0)})`
                : '',
              `📦 <b>Оновлено/відновлено тренувань у БД:</b> ${syncedWorkouts.length}${syncedWorkouts.length > 0 ? ` (${summaryNums}${extra})` : ''}`,
              syncedMeasurements.length > 0
                ? `📏 <b>Синхронізовано замірів:</b> ${syncedMeasurements.length}`
                : '',
              `✅ <i>Пріоритет: локальні дані з телефону атлета.</i>`,
            ]
              .filter(Boolean)
              .join('\n'),
            parse_mode: 'HTML',
            disable_web_page_preview: true,
          });
        } catch (err) {
          await reportAppError({
            source: 'bot_api',
            severity: 'warn',
            code: 'RECONCILE_NOTIFY_FAILED',
            message: `Не вдалося надіслати зведення авто-синхронізації: ${err?.message || err}`,
            endpoint: 'reconcileAthleteState',
            user,
          });
        }
      }
    }

    // Read fresh canonical state back
    const traineeRow = await db
      .select()
      .from(trainees)
      .where(eq(trainees.telegramId, userId))
      .get();

    const logRows = await db
      .select()
      .from(workoutLogs)
      .where(eq(workoutLogs.traineeTelegramId, userId))
      .orderBy(desc(workoutLogs.workoutNumber))
      .all();

    const measurementRows = await db
      .select()
      .from(bodyMeasurements)
      .where(eq(bodyMeasurements.traineeTelegramId, userId))
      .orderBy(desc(bodyMeasurements.createdAt))
      .all();

    const userStateRow = await db
      .select()
      .from(userStates)
      .where(eq(userStates.telegramId, userId))
      .get();

    const recRows = await db
      .select()
      .from(workoutRecommendations)
      .where(
        and(
          eq(workoutRecommendations.traineeTelegramId, userId),
          ne(workoutRecommendations.status, 'archived')
        )
      )
      .orderBy(workoutRecommendations.workoutNumber)
      .all();

    const notifRow = await db
      .select()
      .from(notificationSettings)
      .where(eq(notificationSettings.traineeTelegramId, userId))
      .get();

    const tzOffset = notifRow?.timezoneOffsetMinutes ?? DEFAULT_TIMEZONE_OFFSET_MINUTES;
    const averageWorkoutTime = computeAverageWorkoutTime(logRows, tzOffset);

    const snapshot = formatServerSnapshot({
      trainee: traineeRow,
      logs: logRows,
      measurements: measurementRows,
      userStateRow,
      recommendations: recRows,
    });

    return {
      ok: true,
      syncedWorkoutsCount: syncedWorkouts.length,
      syncedMeasurementsCount: syncedMeasurements.length,
      updatedUserState,
      notificationSettings: notifRow
        ? {
            enabled: Boolean(notifRow.enabled),
            timeMode: notifRow.timeMode || 'auto',
            preferredTime:
              notifRow.timeMode === 'auto' ? averageWorkoutTime : notifRow.preferredTime || averageWorkoutTime,
            averageWorkoutTime,
          }
        : {
            enabled: true,
            timeMode: 'auto',
            preferredTime: averageWorkoutTime,
            averageWorkoutTime,
          },
      ...snapshot,
    };
  }
);
