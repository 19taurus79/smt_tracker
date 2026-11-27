import { db } from 'sdk';
import {
  trainees,
  workoutLogs,
  bodyMeasurements,
  workoutRecommendations,
  errorLogs,
} from '../schema.js';
import { desc } from 'sdk/db';
import { requireCoach } from '../lib/auth.js';
import { withErrorGuard } from '../lib/errorService.js';
import { toMs } from '../lib/time.js';

export default withErrorGuard('getAdminDatabase', async function getAdminDatabase(input, ctx) {
  requireCoach(ctx);

  const traineeRows = await db
    .select()
    .from(trainees)
    .orderBy(desc(trainees.updatedAt))
    .all();

  const workoutRows = await db
    .select()
    .from(workoutLogs)
    .orderBy(desc(workoutLogs.createdAt))
    .all();

  let bodyRows = [];
  try {
    bodyRows = await db
      .select()
      .from(bodyMeasurements)
      .orderBy(desc(bodyMeasurements.createdAt))
      .all();
  } catch {
    bodyRows = [];
  }

  let recRows = [];
  try {
    recRows = await db
      .select()
      .from(workoutRecommendations)
      .orderBy(desc(workoutRecommendations.updatedAt))
      .all();
  } catch {
    recRows = [];
  }

  let errRows = [];
  try {
    errRows = await db
      .select()
      .from(errorLogs)
      .orderBy(desc(errorLogs.createdAt))
      .limit(100)
      .all();
  } catch {
    errRows = [];
  }

  const totalTrainees = traineeRows?.length || 0;
  const activeTrainees = traineeRows?.filter((t) => t.status === 'active').length || 0;
  const newLeads = traineeRows?.filter((t) => t.status === 'new_lead').length || 0;
  const pausedTrainees =
    traineeRows?.filter((t) => t.status === 'paused' || t.status === 'blocked').length || 0;

  const totalWorkouts = workoutRows?.length || 0;
  let totalTonnageKg = 0;
  let totalPower = 0;
  let totalScore = 0;

  // All comparisons strictly in unix milliseconds
  const nowMs = Date.now();
  const oneDayAgoMs = nowMs - 86400 * 1000;
  const sevenDaysAgoMs = nowMs - 7 * 86400 * 1000;

  let workoutsLast24h = 0;
  let workoutsLast7d = 0;

  const sanitizedWorkouts = (workoutRows || []).map((w) => {
    totalTonnageKg += Number(w.tonnageKg || 0);
    totalPower += Number(w.powerKgPerMin || 0);
    totalScore += Number(w.athleticScore || 0);

    const createdMs = toMs(w.completedAt || w.createdAt, 0);
    if (createdMs >= oneDayAgoMs) workoutsLast24h++;
    if (createdMs >= sevenDaysAgoMs) workoutsLast7d++;

    let exercises = [];
    if (w.exercisesJson) {
      try {
        exercises =
          typeof w.exercisesJson === 'string'
            ? JSON.parse(w.exercisesJson)
            : w.exercisesJson;
      } catch {
        exercises = [];
      }
    }

    return {
      ...w,
      createdAt: toMs(w.createdAt),
      completedAt: w.completedAt ? toMs(w.completedAt) : toMs(w.createdAt),
      updatedAt: w.updatedAt ? toMs(w.updatedAt) : toMs(w.createdAt),
      exercises: Array.isArray(exercises) ? exercises : [],
    };
  });

  const sanitizedTrainees = (traineeRows || []).map((t) => ({
    ...t,
    createdAt: t.createdAt ? toMs(t.createdAt) : null,
    updatedAt: t.updatedAt ? toMs(t.updatedAt) : null,
  }));

  const sanitizedRecommendations = (recRows || []).map((r) => {
    let plan = [];
    try {
      plan = typeof r.planJson === 'string' ? JSON.parse(r.planJson) : r.planJson || [];
    } catch {
      plan = [];
    }
    return {
      ...r,
      plan,
      createdAt: toMs(r.createdAt),
      updatedAt: toMs(r.updatedAt),
    };
  });

  const errorsLast24h = (errRows || []).filter((e) => toMs(e.createdAt, 0) >= oneDayAgoMs).length;

  return {
    ok: true,
    stats: {
      totalTrainees,
      activeTrainees,
      newLeads,
      pausedTrainees,
      totalWorkouts,
      workoutsLast24h,
      workoutsLast7d,
      totalTonnageKg,
      avgPower: totalWorkouts > 0 ? Math.round(totalPower / totalWorkouts) : 0,
      avgScore: totalWorkouts > 0 ? Math.round(totalScore / totalWorkouts) : 0,
      totalMeasurements: bodyRows?.length || 0,
      activeRecommendations: (recRows || []).filter((r) => r.status === 'active' || r.status === 'applied').length,
      errorsLast24h,
      totalErrorLogs: errRows?.length || 0,
      lastUpdated: new Date(nowMs).toISOString(),
    },
    trainees: sanitizedTrainees,
    workoutLogs: sanitizedWorkouts,
    bodyMeasurements: bodyRows || [],
    recommendations: sanitizedRecommendations,
    errorLogs: errRows || [],
    schema: {
      traineesColumns: [
        'id',
        'telegramId',
        'username',
        'firstName',
        'alias',
        'coachNotes',
        'coachId',
        'currentMicrocycle',
        'currentWorkout',
        'totalWorkouts',
        'weightKg',
        'athleticScore',
        'status',
        'updatedAt',
        'createdAt',
      ],
      workoutLogsColumns: [
        'id',
        'traineeTelegramId',
        'workoutNumber',
        'microcycle',
        'durationSeconds',
        'tonnageKg',
        'powerKgPerMin',
        'athleticScore',
        'exercisesJson',
        'notes',
        'source',
        'completedAt',
        'updatedAt',
        'createdAt',
      ],
    },
  };
});
