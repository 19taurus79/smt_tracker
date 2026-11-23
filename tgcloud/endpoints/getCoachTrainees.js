import { db } from 'sdk';
import { trainees, workoutLogs, bodyMeasurements } from '../schema.js';
import { desc, eq } from 'sdk/db';

function getTierKey(score) {
  if (score >= 90) return 'titan';
  if (score >= 80) return 'power_master';
  if (score >= 70) return 'iron_pro';
  return 'active';
}

function getTierLabel(score) {
  if (score >= 90) return 'ТИТАН СИЛИ ⚡';
  if (score >= 80) return 'Майстер Потужності 💥';
  if (score >= 70) return 'Залізний Профі 🦾';
  return 'Активний Атлет 🏋️‍♂️';
}

export default async function (input, context) {
  // 1. Fetch all trainees and workout logs from SQLite
  const traineeRows = await db.select()
    .from(trainees)
    .orderBy(desc(trainees.updatedAt))
    .all();

  const allLogs = await db.select()
    .from(workoutLogs)
    .orderBy(desc(workoutLogs.createdAt))
    .all();

  let allMeasurements = [];
  try {
    allMeasurements = await db.select()
      .from(bodyMeasurements)
      .orderBy(desc(bodyMeasurements.createdAt))
      .all();
  } catch (err) {
    allMeasurements = [];
  }

  // 2. Group measurements by traineeTelegramId
  const measurementsByTrainee = new Map();
  for (const m of (allMeasurements || [])) {
    const key = Number(m.traineeTelegramId);
    if (!measurementsByTrainee.has(key)) {
      measurementsByTrainee.set(key, []);
    }
    measurementsByTrainee.get(key).push({
      id: `m-${m.id}`,
      date: m.date || new Date(m.createdAt).toISOString(),
      weightKg: m.weightKg,
      waistCm: m.waistCm || undefined,
      bicepsCm: m.bicepsCm || undefined,
      chestCm: m.chestCm || undefined,
      thighCm: m.thighCm || undefined,
      hipsCm: m.hipsCm || undefined,
      notes: m.notes || undefined,
    });
  }

  // 3. Group workout logs by traineeTelegramId
  const logsByTrainee = new Map();
  for (const log of (allLogs || [])) {
    const key = Number(log.traineeTelegramId);
    if (!logsByTrainee.has(key)) {
      logsByTrainee.set(key, []);
    }

    let parsedExercises = [];
    if (log.exercisesJson) {
      try {
        parsedExercises = typeof log.exercisesJson === 'string'
          ? JSON.parse(log.exercisesJson)
          : log.exercisesJson;
      } catch (e) {
        parsedExercises = [];
      }
    }

    const tierKey = getTierKey(log.athleticScore);
    logsByTrainee.get(key).push({
      id: `w-${log.workoutNumber}-${log.traineeTelegramId}`,
      workoutNumber: log.workoutNumber,
      microcycle: log.microcycle,
      date: new Date(log.createdAt).toISOString(),
      durationSeconds: log.durationSeconds,
      tonnageKg: log.tonnageKg,
      powerKgPerMin: log.powerKgPerMin,
      athleticScore: log.athleticScore,
      tierKey,
      tierLabel: getTierLabel(log.athleticScore),
      notes: log.notes || '',
      exercises: parsedExercises,
    });
  }

  // 3. Format trainee profiles with actual workout history
  const handledTgIds = new Set();
  const formattedTrainees = (traineeRows || []).map((t) => {
    const tgId = Number(t.telegramId);
    handledTgIds.add(tgId);
    const history = logsByTrainee.get(tgId) || [];
    // Sort descending by workout number so latest is first
    history.sort((a, b) => (b.workoutNumber || 0) - (a.workoutNumber || 0));

    const latestScore = history.length > 0 ? history[0].athleticScore : (t.athleticScore || 70);
    const tierKey = getTierKey(latestScore);
    const tierLabel = getTierLabel(latestScore);
    const totalCount = Math.max(t.totalWorkouts || 0, history.length);
    const totalTonnage = history.reduce((sum, h) => sum + (h.tonnageKg || 0), 0);
    const currentMc = history.length > 0 ? history[0].microcycle : (t.currentMicrocycle || 1);

    const mHistory = measurementsByTrainee.get(tgId) || [];
    const currentWeight = mHistory.length > 0 ? mHistory[0].weightKg : (t.weightKg || 76);
    let weightDelta = 0;
    if (mHistory.length > 1) {
      const oldestWeight = mHistory[mHistory.length - 1].weightKg;
      weightDelta = Math.round((currentWeight - oldestWeight) * 10) / 10;
    }

    const effectiveMeasurements = mHistory.length > 0 ? mHistory : [
      {
        id: `m-init-${t.telegramId}`,
        date: history.length > 0 ? history[0].date : new Date(t.updatedAt || Date.now()).toISOString(),
        weightKg: t.weightKg || 76,
      },
    ];

    return {
      id: `trainee-${t.telegramId}`,
      name: t.firstName || 'Атлет',
      alias: t.username ? `@${t.username.replace(/^@/, '')}` : (t.firstName || 'Атлет'),
      username: (t.username || '').replace(/^@/, ''),
      telegramChatId: String(t.telegramId),
      avatarColor: 'from-blue-500 to-indigo-600',
      gender: 'male',
      age: 28,
      currentMicrocycle: currentMc,
      currentWorkoutNumber: Math.min(36, totalCount + 1),
      totalWorkouts: totalCount,
      weightKg: currentWeight,
      weightDeltaKg: weightDelta,
      lastWorkoutDate: history.length > 0
        ? history[0].date
        : new Date(t.updatedAt || Date.now()).toISOString(),
      athleticScore: latestScore,
      tierKey,
      tierLabel,
      status: t.status || 'active',
      transferNotified: true,
      coachNotes: `Атлет СМТ-1. Загальний тоннаж: ${totalTonnage.toLocaleString()} кг. Тренувань: ${totalCount}.`,
      workoutHistory: history,
      measurementHistory: effectiveMeasurements,
    };
  });

  // 4. Include any trainees found in logs but missing from trainees table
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
        alias: 'Атлет',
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
      });
    }
  }

  return { ok: true, trainees: formattedTrainees, result: formattedTrainees };
}
