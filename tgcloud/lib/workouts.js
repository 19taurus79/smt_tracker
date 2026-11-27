import { api, db } from 'sdk';
import { and, eq } from 'sdk/db';
import { trainees, workoutLogs, workoutRecommendations } from '../schema.js';
import { COACH_CHAT_ID_NUM, COACH_CHAT_ID_STR } from './constants.js';
import { isCoachUser } from './auth.js';
import { escapeHtml } from './html.js';
import { toMs } from './time.js';
import { resolveOrMigrateTraineeByUser } from './trainees.js';
import { reportAppError } from './errorService.js';

export async function upsertWorkoutLog({
  user,
  payload,
  sourceOverride = '',
}) {
  const userId = Number(user.id);
  const now = Date.now();

  const {
    workoutNumber = 1,
    microcycle = 1,
    durationSeconds = 0,
    tonnageKg = 0,
    powerKgPerMin = 0,
    athleticScore = 70,
    exercises = [],
    notes = '',
    weightKg = 80,
    name = '',
    username = '',
    completedAt = null,
    silent = false,
    forceNotify = false,
    authoritativeOverwrite = false,
    source = 'finish',
  } = payload || {};

  const wNum = Math.max(1, Number(workoutNumber) || 1);
  const mcNum = Math.max(1, Math.min(4, Number(microcycle) || Math.ceil(wNum / 9)));
  const cleanDuration = Math.max(0, Math.round(Number(durationSeconds) || 0));
  const cleanTonnage = Math.max(0, Math.round(Number(tonnageKg) || 0));
  const cleanPower = Math.max(0, Math.round(Number(powerKgPerMin) || 0));
  const cleanScore = Math.max(0, Math.min(100, Math.round(Number(athleticScore) || 0)));
  const cleanWeight = Number(weightKg) > 0 ? Number(weightKg) : 80;
  const effectiveCompletedMs = completedAt ? toMs(completedAt, now) : now;
  const effectiveSource = sourceOverride || source || 'finish';

  // Ensure any coach-created synthetic trainee is linked to this real Telegram user
  const existingTrainee = await resolveOrMigrateTraineeByUser({
    telegramId: userId,
    username: username || user.username || '',
    firstName: name || user.first_name || '',
    weightKg: cleanWeight,
  });

  const effectiveName =
    name && name !== 'Атлет'
      ? name
      : existingTrainee?.firstName || user.first_name || 'Атлет';

  const effectiveUsername = String(
    username || user.username || existingTrainee?.username || ''
  )
    .replace(/^@/, '')
    .trim();

  const exercisesJsonStr =
    typeof exercises === 'string' ? exercises : JSON.stringify(exercises || []);

  const existingLog = await db
    .select()
    .from(workoutLogs)
    .where(
      and(
        eq(workoutLogs.traineeTelegramId, userId),
        eq(workoutLogs.workoutNumber, wNum),
        eq(workoutLogs.microcycle, mcNum)
      )
    )
    .get();

  let actionTaken = 'created';

  if (existingLog) {
    actionTaken = 'updated';
    const incomingEmpty =
      !exercises ||
      (Array.isArray(exercises) && exercises.length === 0) ||
      exercisesJsonStr === '[]';
    const finalExercisesJson =
      incomingEmpty && existingLog.exercisesJson && existingLog.exercisesJson !== '[]'
        ? existingLog.exercisesJson
        : exercisesJsonStr;

    const nextDuration = authoritativeOverwrite
      ? cleanDuration
      : cleanDuration || existingLog.durationSeconds;
    const nextTonnage = authoritativeOverwrite
      ? cleanTonnage
      : cleanTonnage || existingLog.tonnageKg;
    const nextPower = authoritativeOverwrite
      ? cleanPower
      : cleanPower || existingLog.powerKgPerMin;
    const nextScore = authoritativeOverwrite
      ? cleanScore
      : cleanScore || existingLog.athleticScore;
    const nextNotes = authoritativeOverwrite
      ? String(notes ?? '')
      : String(notes || existingLog.notes || '');

    await db
      .update(workoutLogs)
      .set({
        durationSeconds: nextDuration,
        tonnageKg: nextTonnage,
        powerKgPerMin: nextPower,
        athleticScore: nextScore,
        exercisesJson: finalExercisesJson,
        notes: nextNotes,
        source: effectiveSource,
        completedAt: completedAt ? effectiveCompletedMs : existingLog.completedAt || existingLog.createdAt || now,
        updatedAt: now,
      })
      .where(eq(workoutLogs.id, existingLog.id))
      .run();
  } else {
    await db
      .insert(workoutLogs)
      .values({
        traineeTelegramId: userId,
        workoutNumber: wNum,
        microcycle: mcNum,
        durationSeconds: cleanDuration,
        tonnageKg: cleanTonnage,
        powerKgPerMin: cleanPower,
        athleticScore: cleanScore,
        exercisesJson: exercisesJsonStr,
        notes: String(notes || ''),
        source: effectiveSource,
        completedAt: effectiveCompletedMs,
        updatedAt: now,
        createdAt: effectiveCompletedMs,
      })
      .run();
  }

  // Mark any matching active/applied coach recommendation as completed
  try {
    await db
      .update(workoutRecommendations)
      .set({
        status: 'completed',
        updatedAt: now,
      })
      .where(
        and(
          eq(workoutRecommendations.traineeTelegramId, userId),
          eq(workoutRecommendations.workoutNumber, wNum),
          eq(workoutRecommendations.microcycle, mcNum)
        )
      )
      .run();
  } catch (recErr) {
    console.warn('[workouts] Failed updating recommendation status:', recErr);
  }

  // Recompute trainee aggregates cleanly
  const allLogs = await db
    .select()
    .from(workoutLogs)
    .where(eq(workoutLogs.traineeTelegramId, userId))
    .all();

  const uniqueKeys = new Set();
  let maxWorkoutNumber = 0;
  let maxMicrocycle = mcNum;
  for (const l of allLogs || []) {
    const wn = Number(l.workoutNumber);
    const mc = Number(l.microcycle) || 1;
    if (!isNaN(wn) && wn > 0) {
      uniqueKeys.add(`${mc}:${wn}`);
      if (wn > maxWorkoutNumber) {
        maxWorkoutNumber = wn;
        maxMicrocycle = mc;
      }
    }
  }

  const totalCount = uniqueKeys.size || 1;
  const nextWorkoutNumber = Math.min(36, Math.max(wNum + 1, maxWorkoutNumber + 1));
  const resolvedCoachId = existingTrainee?.coachId || COACH_CHAT_ID_STR;
  const resolvedWeight =
    Number(weightKg) > 0 && Number(weightKg) !== 80
      ? Number(weightKg)
      : existingTrainee?.weightKg || cleanWeight;

  await db
    .insert(trainees)
    .values({
      telegramId: userId,
      username: effectiveUsername,
      firstName: effectiveName,
      coachId: resolvedCoachId,
      currentMicrocycle: Math.max(1, maxMicrocycle),
      currentWorkout: nextWorkoutNumber,
      totalWorkouts: totalCount,
      weightKg: resolvedWeight,
      athleticScore: cleanScore,
      status: existingTrainee?.status === 'blocked' ? 'blocked' : 'active',
      updatedAt: now,
      createdAt: existingTrainee?.createdAt || now,
    })
    .onConflictDoUpdate({
      target: trainees.telegramId,
      set: {
        username: effectiveUsername,
        firstName: effectiveName,
        coachId: resolvedCoachId,
        currentMicrocycle: Math.max(1, maxMicrocycle),
        currentWorkout: nextWorkoutNumber,
        totalWorkouts: totalCount,
        weightKg: resolvedWeight,
        athleticScore: cleanScore,
        status: existingTrainee?.status === 'blocked' ? 'blocked' : 'active',
        updatedAt: now,
      },
    })
    .run();

  // Coach Telegram notification logic:
  // - Athletes notify whenever NOT silent, OR whenever forceNotify === true
  // - Coach self-tests notify ONLY when forceNotify === true (prevents accidental self-spam)
  const callerIsCoach = isCoachUser({ id: userId, username: effectiveUsername });
  const shouldNotifyCoach = callerIsCoach
    ? Boolean(forceNotify)
    : !silent || Boolean(forceNotify);

  let coachNotified = false;
  let notifyError = null;

  if (shouldNotifyCoach) {
    try {
      const athleteTag = effectiveUsername
        ? `@${escapeHtml(effectiveUsername)}`
        : escapeHtml(effectiveName);
      const minutes = Math.floor(cleanDuration / 60);
      const seconds = cleanDuration % 60;
      const timeFormatted = `${minutes}:${seconds < 10 ? '0' : ''}${seconds}`;
      const headerBadge = callerIsCoach
        ? `👑 <b>[ТЕСТ ТРЕНЕРА] ОТЧЕТ О ТРЕНИРОВКЕ!</b>`
        : `👑 <b>НОВИЙ ЗВІТ ДЛЯ ТРЕНЕРА!</b>`;

      const lines = [
        headerBadge,
        ``,
        `👤 <b>Підопічний:</b> ${athleteTag} (${escapeHtml(effectiveName)})`,
        `📅 <b>Тренування:</b> #${wNum} (МКЦ-${mcNum})`,
        `⏱ <b>Час:</b> ${timeFormatted}`,
        `📦 <b>Тоннаж:</b> ${cleanTonnage.toLocaleString()} кг`,
        `⚡ <b>Потужність:</b> ${cleanPower} кг/хв`,
        `🏆 <b>Індекс:</b> ${cleanScore} / 100`,
        `⚖ <b>Вага атлета:</b> ${resolvedWeight} кг`,
      ];

      let parsedExercisesList = [];
      try {
        parsedExercisesList = Array.isArray(exercises)
          ? exercises
          : JSON.parse(exercisesJsonStr);
      } catch {
        parsedExercisesList = [];
      }

      if (parsedExercisesList.length > 0) {
        lines.push(``, `📋 <b>Виконані ваги:</b>`);
        for (const ex of parsedExercisesList) {
          const safeName = escapeHtml(ex.name || 'Вправа');
          const safeWeight = Number(ex.weight) || 0;
          const safeReps = Number(ex.reps) || 0;
          const safeSets = Number(ex.setsCount) || 4;
          lines.push(`• <b>${safeName}:</b> ${safeWeight} кг × ${safeReps} (${safeSets} підх)`);
        }
      }

      if (notes) {
        lines.push(``, `💬 <i>"${escapeHtml(notes)}"</i>`);
      }

      lines.push(``, `━━━━━━━━━━━━━━━━━━`);
      if (effectiveUsername) {
        lines.push(`💬 <i>Написати:</i> https://t.me/${escapeHtml(effectiveUsername)}`);
      }

      await api.sendMessage({
        chat_id: COACH_CHAT_ID_NUM,
        text: lines.join('\n'),
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      });
      coachNotified = true;
    } catch (e) {
      notifyError = e?.description || e?.message || String(e);
      console.error('[saveWorkout] Coach notification error:', e);
      await reportAppError({
        source: 'bot_api',
        severity: 'error',
        code: e?.code ? String(e.code) : 'BOT_NOTIFY_FAILED',
        message: `Не вдалося відправити звіт про тренування #${wNum} тренеру: ${notifyError}`,
        stack: e?.stack || '',
        endpoint: 'saveWorkout',
        user,
        context: { workoutNumber: wNum, microcycle: mcNum, tonnageKg: cleanTonnage },
      });
    }
  }

  return {
    ok: true,
    action: actionTaken,
    savedAt: now,
    completedAt: effectiveCompletedMs,
    totalWorkouts: totalCount,
    coachNotified,
    notifyError,
  };
}
