import { db } from 'sdk';
import { and, eq } from 'sdk/db';
import { bodyMeasurements, trainees } from '../schema.js';
import { COACH_CHAT_ID_STR } from './constants.js';
import { resolveOrMigrateTraineeByUser } from './trainees.js';

function numOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export async function upsertBodyMeasurement({ user, payload }) {
  const userId = Number(user.id);
  const now = Date.now();

  const {
    id = '',
    clientId = '',
    weightKg,
    waistCm = null,
    bicepsCm = null,
    chestCm = null,
    thighCm = null,
    hipsCm = null,
    notes = '',
    date = new Date().toISOString().split('T')[0],
  } = payload || {};

  const cleanWeight = Number(weightKg) || 0;
  if (cleanWeight <= 0) {
    return { ok: false, error: 'Invalid weight' };
  }

  const effectiveClientId = String(clientId || id || '').trim() || `m-${date}-${cleanWeight}`;
  const cleanDate = String(date || new Date().toISOString().split('T')[0]).slice(0, 25);

  const existingTrainee = await resolveOrMigrateTraineeByUser({
    telegramId: userId,
    username: user.username || payload?.username || '',
    firstName: user.first_name || payload?.name || '',
    weightKg: cleanWeight,
  });

  // Look up existing measurement by clientId first, then by (traineeTelegramId + date + clientId)
  let existingRow = null;
  if (effectiveClientId) {
    existingRow = await db
      .select()
      .from(bodyMeasurements)
      .where(
        and(
          eq(bodyMeasurements.traineeTelegramId, userId),
          eq(bodyMeasurements.clientId, effectiveClientId)
        )
      )
      .get();
  }
  if (!existingRow && cleanDate) {
    // Prevent duplicate rows for same date when migrating pre-clientId measurements
    const sameDateRow = await db
      .select()
      .from(bodyMeasurements)
      .where(
        and(
          eq(bodyMeasurements.traineeTelegramId, userId),
          eq(bodyMeasurements.date, cleanDate)
        )
      )
      .get();
    if (sameDateRow && !sameDateRow.clientId) {
      existingRow = sameDateRow;
    }
  }

  let savedId = existingRow?.id || null;
  let action = 'created';

  const rowValues = {
    clientId: effectiveClientId,
    weightKg: cleanWeight,
    waistCm: numOrNull(waistCm),
    bicepsCm: numOrNull(bicepsCm),
    chestCm: numOrNull(chestCm),
    thighCm: numOrNull(thighCm),
    hipsCm: numOrNull(hipsCm),
    notes: String(notes || ''),
    date: cleanDate,
    updatedAt: now,
  };

  if (existingRow) {
    action = 'updated';
    await db
      .update(bodyMeasurements)
      .set(rowValues)
      .where(eq(bodyMeasurements.id, existingRow.id))
      .run();
  } else {
    const inserted = await db
      .insert(bodyMeasurements)
      .values({
        traineeTelegramId: userId,
        ...rowValues,
        createdAt: now,
      })
      .returning({ id: bodyMeasurements.id })
      .run();
    savedId = inserted?.[0]?.id || null;
  }

  // Update trainee weightKg if needed
  const effectiveName = user.first_name || payload?.name || existingTrainee?.firstName || 'Атлет';
  const effectiveUsername = String(user.username || payload?.username || existingTrainee?.username || '')
    .replace(/^@/, '')
    .trim();

  if (existingTrainee) {
    await db
      .update(trainees)
      .set({
        weightKg: cleanWeight,
        username: effectiveUsername,
        firstName: effectiveName,
        updatedAt: now,
      })
      .where(eq(trainees.telegramId, userId))
      .run();
  } else {
    await db
      .insert(trainees)
      .values({
        telegramId: userId,
        username: effectiveUsername,
        firstName: effectiveName,
        coachId: COACH_CHAT_ID_STR,
        weightKg: cleanWeight,
        status: 'active',
        createdAt: now,
        updatedAt: now,
      })
      .run();
  }

  return {
    ok: true,
    success: true,
    action,
    measurementId: savedId,
    clientId: effectiveClientId,
    weightKg: cleanWeight,
    savedAt: now,
  };
}
