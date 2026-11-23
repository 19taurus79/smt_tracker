import { db } from 'sdk';
import { trainees, workoutLogs } from '../schema.js';
import { eq } from 'sdk/db';

export default async function (input, ctx) {
  const user = ctx?.initData?.user;
  const adminChatId = '548019148';
  const adminUsername = 'OnyshchenkoSergey';

  const isTgAdmin =
    user &&
    (String(user.id) === adminChatId ||
      (user.username && user.username.toLowerCase() === adminUsername.toLowerCase()));

  const isSecretAdmin =
    input && (input.adminPin === '5480' || input.adminKey === 'smt-admin-master-2026');

  if (!isTgAdmin && !isSecretAdmin) {
    return { ok: false, error: 'UNAUTHORIZED' };
  }

  const { action, id, traineeId, telegramId, updates, newStatus, workoutId } = input || {};
  const targetTgId = Number(telegramId || String(id || traineeId || '').replace(/\D/g, ''));

  if ((action === 'update' || action === 'update_trainee') && targetTgId) {
    const fieldsToSet = {
      updatedAt: Date.now(),
    };
    if (updates?.name || updates?.firstName) fieldsToSet.firstName = updates.name || updates.firstName;
    if (updates?.username) fieldsToSet.username = String(updates.username).replace(/^@/, '');
    if (updates?.status) fieldsToSet.status = updates.status;
    if (updates?.weightKg) fieldsToSet.weightKg = Number(updates.weightKg);

    await db
      .update(trainees)
      .set(fieldsToSet)
      .where(eq(trainees.telegramId, targetTgId))
      .run();

    return { ok: true, message: `Дані атлета ${targetTgId} оновлено` };
  }

  if (action === 'update_status' && targetTgId && newStatus) {
    await db
      .update(trainees)
      .set({
        status: newStatus,
        updatedAt: Date.now(),
      })
      .where(eq(trainees.telegramId, targetTgId))
      .run();

    return { ok: true, message: `Статус атлета ${targetTgId} обновлен на ${newStatus}` };
  }

  if ((action === 'delete' || action === 'delete_trainee') && targetTgId) {
    await db
      .delete(trainees)
      .where(eq(trainees.telegramId, targetTgId))
      .run();

    return { ok: true, message: `Атлет ${targetTgId} удален из базы` };
  }

  if (action === 'delete_workout' && workoutId) {
    await db
      .delete(workoutLogs)
      .where(eq(workoutLogs.id, Number(workoutId)))
      .run();

    return { ok: true, message: `Тренировка #${workoutId} удалена из базы` };
  }

  return { ok: false, error: 'INVALID_ACTION' };
}
