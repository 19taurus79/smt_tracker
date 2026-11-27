import { db, EndpointError } from 'sdk';
import { eq } from 'sdk/db';
import { trainees, workoutLogs, bodyMeasurements, workoutRecommendations, errorLogs } from '../schema.js';
import { requireCoach } from '../lib/auth.js';
import { COACH_CHAT_ID_STR } from '../lib/constants.js';
import { withErrorGuard } from '../lib/errorService.js';

export default withErrorGuard('adminUpdateTrainee', async function adminUpdateTrainee(input, ctx) {
  requireCoach(ctx);

  const { action, id, traineeId, telegramId, updates, newStatus, workoutId } = input || {};
  const rawIdCandidate = telegramId ?? id ?? traineeId ?? '';
  const parsedTgId = Number(
    typeof rawIdCandidate === 'number'
      ? rawIdCandidate
      : String(rawIdCandidate).replace(/^trainee-/, '')
  );
  const targetTgId = Number.isFinite(parsedTgId) && parsedTgId !== 0 ? parsedTgId : 0;

  if (action === 'create_trainee') {
    const now = Date.now();
    const cleanName = String(updates?.name || updates?.firstName || '').trim();
    if (!cleanName) {
      throw new EndpointError('Trainee name is required', { code: 'INVALID_NAME' });
    }
    const cleanUsername = String(updates?.username || '').replace(/^@/, '').trim();
    const providedTgId = Number(updates?.telegramId || updates?.telegramChatId);
    // Negative deterministic synthetic ID when real TG ID isn't known yet; automatically upgraded on first user login
    const assignedTgId =
      Number.isFinite(providedTgId) && providedTgId > 0
        ? providedTgId
        : -Math.floor(now / 10);

    const workoutNum = Math.max(1, Math.min(36, Number(updates?.currentWorkoutNumber || updates?.currentWorkout) || 1));
    const microcycle = Math.max(1, Math.min(4, Number(updates?.currentMicrocycle) || Math.ceil(workoutNum / 9)));

    const [created] = await db
      .insert(trainees)
      .values({
        telegramId: assignedTgId,
        username: cleanUsername,
        firstName: cleanName,
        alias: updates?.alias ? String(updates.alias).trim() : null,
        coachNotes: updates?.coachNotes ? String(updates.coachNotes) : 'Додано вручну тренером.',
        gender: updates?.gender === 'female' ? 'female' : 'male',
        age: Number(updates?.age) || 28,
        coachId: COACH_CHAT_ID_STR,
        currentMicrocycle: microcycle,
        currentWorkout: workoutNum,
        totalWorkouts: Number(updates?.totalWorkouts) || Math.max(0, workoutNum - 1),
        weightKg: Number(updates?.weightKg) || 80,
        athleticScore: Number(updates?.athleticScore) || 75,
        status: updates?.status || 'active',
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .run();

    return {
      ok: true,
      trainee: created,
      telegramId: assignedTgId,
      id: `trainee-${assignedTgId}`,
    };
  }

  if ((action === 'update' || action === 'update_trainee') && targetTgId !== 0) {
    const fieldsToSet = { updatedAt: Date.now() };
    if (updates?.name || updates?.firstName) {
      fieldsToSet.firstName = String(updates.name || updates.firstName).trim();
    }
    if ('alias' in (updates || {})) {
      fieldsToSet.alias = updates.alias ? String(updates.alias).trim() : null;
    }
    if ('coachNotes' in (updates || {})) {
      fieldsToSet.coachNotes = String(updates.coachNotes || '');
    }
    if ('username' in (updates || {})) {
      fieldsToSet.username = String(updates.username || '').replace(/^@/, '').trim();
    }
    if (updates?.status) fieldsToSet.status = String(updates.status);
    if (updates?.weightKg !== undefined) fieldsToSet.weightKg = Number(updates.weightKg);
    if (updates?.currentMicrocycle !== undefined) {
      fieldsToSet.currentMicrocycle = Number(updates.currentMicrocycle);
    }
    if (updates?.currentWorkout !== undefined || updates?.currentWorkoutNumber !== undefined) {
      fieldsToSet.currentWorkout = Number(updates.currentWorkout ?? updates.currentWorkoutNumber);
    }

    await db
      .update(trainees)
      .set(fieldsToSet)
      .where(eq(trainees.telegramId, targetTgId))
      .run();

    return { ok: true, message: `Дані атлета ${targetTgId} оновлено` };
  }

  if (action === 'update_status' && targetTgId !== 0 && newStatus) {
    await db
      .update(trainees)
      .set({
        status: String(newStatus),
        updatedAt: Date.now(),
      })
      .where(eq(trainees.telegramId, targetTgId))
      .run();

    return { ok: true, message: `Статус атлета ${targetTgId} оновлено на ${newStatus}` };
  }

  if ((action === 'delete' || action === 'delete_trainee') && targetTgId !== 0) {
    // Manual cascading cleanup (SQLite foreign keys disabled in tgcloud)
    await db.delete(workoutLogs).where(eq(workoutLogs.traineeTelegramId, targetTgId)).run();
    await db.delete(bodyMeasurements).where(eq(bodyMeasurements.traineeTelegramId, targetTgId)).run();
    await db.delete(workoutRecommendations).where(eq(workoutRecommendations.traineeTelegramId, targetTgId)).run();
    await db.delete(trainees).where(eq(trainees.telegramId, targetTgId)).run();

    return { ok: true, message: `Атлета ${targetTgId} та його записи видалено` };
  }

  if (action === 'delete_workout' && workoutId) {
    await db
      .delete(workoutLogs)
      .where(eq(workoutLogs.id, Number(workoutId)))
      .run();

    return { ok: true, message: `Тренування #${workoutId} видалено з бази` };
  }

  if (action === 'clear_error_logs') {
    await db.delete(errorLogs).run();
    return { ok: true, message: 'Логи помилок очищено' };
  }

  throw new EndpointError('Invalid action or target identifier', { code: 'INVALID_ACTION' });
});
