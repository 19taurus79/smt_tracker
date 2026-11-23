import { db } from 'sdk';
import { trainees, workoutLogs } from '../schema.js';
import { desc } from 'sdk/db';

export default async function (input, ctx) {
  // 1. Authorization check
  const user = ctx?.initData?.user;
  const adminChatId = '548019148';
  const adminUsername = 'OnyshchenkoSergey';

  // Allow access if caller is coach in Telegram or secret key passed
  const isTgAdmin =
    user &&
    (String(user.id) === adminChatId ||
      (user.username && user.username.toLowerCase() === adminUsername.toLowerCase()));

  const isSecretAdmin =
    input && (input.adminPin === '5480' || input.adminKey === 'smt-admin-master-2026');

  if (!isTgAdmin && !isSecretAdmin) {
    // Return unauthorized structure or limited demo info
    return {
      ok: false,
      error: 'UNAUTHORIZED',
      message: 'Доступ разрешен только администратору SMT-1',
    };
  }

  // 2. Fetch all raw rows from SQLite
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

  // 3. Compute database KPI stats
  const totalTrainees = traineeRows?.length || 0;
  const activeTrainees = traineeRows?.filter((t) => t.status === 'active').length || 0;
  const newLeads = traineeRows?.filter((t) => t.status === 'new_lead').length || 0;
  const pausedTrainees = traineeRows?.filter((t) => t.status === 'paused' || t.status === 'blocked').length || 0;

  const totalWorkouts = workoutRows?.length || 0;
  let totalTonnageKg = 0;
  let totalPower = 0;
  let totalScore = 0;

  const now = Math.floor(Date.now() / 1000);
  const oneDayAgo = now - 86400;
  const sevenDaysAgo = now - 7 * 86400;

  let workoutsLast24h = 0;
  let workoutsLast7d = 0;

  const sanitizedWorkouts = (workoutRows || []).map((w) => {
    totalTonnageKg += Number(w.tonnageKg || 0);
    totalPower += Number(w.powerKgPerMin || 0);
    totalScore += Number(w.athleticScore || 0);

    const ts = Number(w.createdAt || 0);
    if (ts >= oneDayAgo) workoutsLast24h++;
    if (ts >= sevenDaysAgo) workoutsLast7d++;

    let exercises = [];
    if (w.exercisesJson) {
      try {
        exercises =
          typeof w.exercisesJson === 'string'
            ? JSON.parse(w.exercisesJson)
            : w.exercisesJson;
      } catch (e) {
        exercises = [];
      }
    }

    return {
      ...w,
      exercises,
    };
  });

  const avgPower = totalWorkouts > 0 ? Math.round(totalPower / totalWorkouts) : 0;
  const avgScore = totalWorkouts > 0 ? Math.round(totalScore / totalWorkouts) : 0;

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
      avgPower,
      avgScore,
      lastUpdated: new Date().toISOString(),
    },
    trainees: traineeRows || [],
    workoutLogs: sanitizedWorkouts,
    schema: {
      traineesColumns: [
        'id',
        'telegramId',
        'username',
        'firstName',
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
        'createdAt',
      ],
    },
  };
}
