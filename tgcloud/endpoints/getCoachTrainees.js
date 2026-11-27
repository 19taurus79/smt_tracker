import { db } from 'sdk';
import { trainees, workoutLogs, bodyMeasurements, workoutRecommendations } from '../schema.js';
import { desc } from 'sdk/db';
import { requireCoach } from '../lib/auth.js';
import { withErrorGuard } from '../lib/errorService.js';
import { getTierKey, getTierLabel } from '../lib/scoring.js';
import { formatIso, toMs } from '../lib/time.js';

export default withErrorGuard('getCoachTrainees', async function getCoachTrainees(input, ctx) {
  requireCoach(ctx);

  const traineeRows = await db
    .select()
    .from(trainees)
    .orderBy(desc(trainees.updatedAt))
    .all();

  const allLogs = await db
    .select()
    .from(workoutLogs)
    .orderBy(desc(workoutLogs.createdAt))
    .all();

  let allMeasurements = [];
  try {
    allMeasurements = await db
      .select()
      .from(bodyMeasurements)
      .orderBy(desc(bodyMeasurements.createdAt))
      .all();
  } catch {
    allMeasurements = [];
  }

  let allRecs = [];
  try {
    allRecs = await db
      .select()
      .from(workoutRecommendations)
      .orderBy(desc(workoutRecommendations.updatedAt))
      .all();
  } catch {
    allRecs = [];
  }

  const recsByTrainee = new Map();
  for (const r of allRecs || []) {
    if (r.status === 'archived') continue;
    const key = Number(r.traineeTelegramId);
    if (!recsByTrainee.has(key)) recsByTrainee.set(key, []);
    let parsedPlan = [];
    try {
      parsedPlan = typeof r.planJson === 'string' ? JSON.parse(r.planJson) : r.planJson || [];
    } catch {
      parsedPlan = [];
    }
    recsByTrainee.get(key).push({
      id: r.id,
      traineeTelegramId: key,
      microcycle: Number(r.microcycle) || 1,
      workoutNumber: Number(r.workoutNumber) || 1,
      workoutInMicrocycle: Number(r.workoutInMicrocycle) || ((Number(r.workoutNumber) - 1) % 9) + 1,
      title: r.title || '',
      coachNote: r.coachNote || '',
      restSeconds: r.restSeconds ? Number(r.restSeconds) : undefined,
      plan: parsedPlan,
      status: r.status || 'active',
      updatedAt: toMs(r.updatedAt),
      createdAt: toMs(r.createdAt),
    });
  }

  const measurementsByTrainee = new Map();
  for (const m of allMeasurements || []) {
    const key = Number(m.traineeTelegramId);
    if (!measurementsByTrainee.has(key)) {
      measurementsByTrainee.set(key, []);
    }
    measurementsByTrainee.get(key).push({
      id: m.clientId || `m-${m.id}`,
      serverId: m.id,
      date: m.date || formatIso(m.createdAt),
      weightKg: Number(m.weightKg),
      waistCm: m.waistCm || undefined,
      bicepsCm: m.bicepsCm || undefined,
      chestCm: m.chestCm || undefined,
      thighCm: m.thighCm || undefined,
      hipsCm: m.hipsCm || undefined,
      notes: m.notes || undefined,
    });
  }

  const logsByTrainee = new Map();
  for (const log of allLogs || []) {
    const key = Number(log.traineeTelegramId);
    if (!logsByTrainee.has(key)) {
      logsByTrainee.set(key, []);
    }

    let parsedExercises = [];
    if (log.exercisesJson) {
      try {
        parsedExercises =
          typeof log.exercisesJson === 'string'
            ? JSON.parse(log.exercisesJson)
            : log.exercisesJson;
      } catch {
        parsedExercises = [];
      }
    }

    const tierKey = getTierKey(log.athleticScore);
    logsByTrainee.get(key).push({
      id: `w-${log.id}`,
      serverId: log.id,
      workoutNumber: Number(log.workoutNumber),
      microcycle: Number(log.microcycle) || 1,
      date: formatIso(log.completedAt || log.createdAt),
      durationSeconds: Number(log.durationSeconds) || 0,
      tonnageKg: Number(log.tonnageKg) || 0,
      powerKgPerMin: Number(log.powerKgPerMin) || 0,
      athleticScore: Number(log.athleticScore) || 0,
      tierKey,
      tierLabel: getTierLabel(log.athleticScore),
      notes: log.notes || '',
      exercises: Array.isArray(parsedExercises) ? parsedExercises : [],
      source: log.source || 'finish',
    });
  }

  const handledTgIds = new Set();
  const formattedTrainees = (traineeRows || []).map((t) => {
    const tgId = Number(t.telegramId);
    handledTgIds.add(tgId);
    const history = logsByTrainee.get(tgId) || [];
    history.sort((a, b) => (b.workoutNumber || 0) - (a.workoutNumber || 0));

    const latestScore =
      history.length > 0 ? history[0].athleticScore : t.athleticScore || 70;
    const tierKey = getTierKey(latestScore);
    const tierLabel = getTierLabel(latestScore);
    const totalCount = Math.max(t.totalWorkouts || 0, history.length);
    const totalTonnage = history.reduce((sum, h) => sum + (h.tonnageKg || 0), 0);
    const currentMc = history.length > 0 ? history[0].microcycle : t.currentMicrocycle || 1;
    const nextWorkout =
      t.currentWorkout && t.currentWorkout > 0
        ? Math.min(36, Math.max(t.currentWorkout, totalCount + 1))
        : Math.min(36, totalCount + 1);

    const mHistory = measurementsByTrainee.get(tgId) || [];
    const currentWeight = mHistory.length > 0 ? mHistory[0].weightKg : t.weightKg || 76;
    let weightDelta = 0;
    if (mHistory.length > 1) {
      const oldestWeight = mHistory[mHistory.length - 1].weightKg;
      weightDelta = Math.round((currentWeight - oldestWeight) * 10) / 10;
    }

    const effectiveMeasurements =
      mHistory.length > 0
        ? mHistory
        : [
            {
              id: `m-init-${t.telegramId}`,
              date: history.length > 0 ? history[0].date : formatIso(t.updatedAt),
              weightKg: t.weightKg || 76,
            },
          ];

    const cleanUsername = (t.username || '').replace(/^@/, '');
    const autoSummary = `Атлет СМТ-1. Загальний тоннаж: ${totalTonnage.toLocaleString()} кг. Тренувань: ${totalCount}.`;

    return {
      id: `trainee-${t.telegramId}`,
      name: t.firstName || 'Атлет',
      alias: t.alias || undefined,
      username: cleanUsername,
      telegramChatId: String(t.telegramId),
      avatarColor: 'from-blue-500 to-indigo-600',
      gender: t.gender === 'female' ? 'female' : 'male',
      age: Number(t.age) || 28,
      currentMicrocycle: currentMc,
      currentWorkoutNumber: nextWorkout,
      totalWorkouts: totalCount,
      weightKg: currentWeight,
      weightDeltaKg: weightDelta,
      lastWorkoutDate:
        history.length > 0 ? history[0].date : formatIso(t.updatedAt),
      athleticScore: latestScore,
      tierKey,
      tierLabel,
      status: t.status || 'active',
      transferNotified: true,
      coachNotes: t.coachNotes && t.coachNotes.trim() ? t.coachNotes : autoSummary,
      workoutHistory: history,
      measurementHistory: effectiveMeasurements,
      recommendations: recsByTrainee.get(tgId) || [],
    };
  });

  // Include orphan logs whose trainee record is missing
  for (const [tgId, history] of logsByTrainee.entries()) {
    if (!handledTgIds.has(tgId)) {
      history.sort((a, b) => (b.workoutNumber || 0) - (a.workoutNumber || 0));
      const latestScore = history[0]?.athleticScore || 70;
      const totalCount = history.length;
      const totalTonnage = history.reduce((sum, h) => sum + (h.tonnageKg || 0), 0);
      const mHistory = measurementsByTrainee.get(tgId) || [];
      const currentWeight = mHistory.length > 0 ? mHistory[0].weightKg : 76;
      let weightDelta = 0;
      if (mHistory.length > 1) {
        const oldestWeight = mHistory[mHistory.length - 1].weightKg;
        weightDelta = Math.round((currentWeight - oldestWeight) * 10) / 10;
      }

      formattedTrainees.push({
        id: `trainee-${tgId}`,
        name: 'Атлет',
        alias: undefined,
        username: '',
        telegramChatId: String(tgId),
        avatarColor: 'from-blue-500 to-indigo-600',
        gender: 'male',
        age: 28,
        currentMicrocycle: history[0]?.microcycle || 1,
        currentWorkoutNumber: Math.min(36, totalCount + 1),
        totalWorkouts: totalCount,
        weightKg: currentWeight,
        weightDeltaKg: weightDelta,
        lastWorkoutDate: history[0]?.date || new Date().toISOString(),
        athleticScore: latestScore,
        tierKey: getTierKey(latestScore),
        tierLabel: getTierLabel(latestScore),
        status: 'active',
        transferNotified: true,
        coachNotes: `Атлет СМТ-1. Загальний тоннаж: ${totalTonnage.toLocaleString()} кг. Тренувань: ${totalCount}.`,
        workoutHistory: history,
        measurementHistory: mHistory,
        recommendations: recsByTrainee.get(tgId) || [],
      });
    }
  }

  return { ok: true, trainees: formattedTrainees, result: formattedTrainees };
});
