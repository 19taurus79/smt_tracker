import { db } from 'sdk';
import { bodyMeasurements, trainees } from '../schema.js';
import { eq } from 'sdk/db';

export default async function (input, context) {
  // 1. Resolve user ID
  const rawUserId = context?.initData?.user?.id || context?.userId || input?.telegramUserId || input?.telegramId || input?.userId;
  if (!rawUserId) {
    throw new Error('Unauthorized: missing userId');
  }
  const userId = Number(rawUserId);

  const {
    weightKg,
    waistCm = null,
    bicepsCm = null,
    chestCm = null,
    thighCm = null,
    hipsCm = null,
    notes = '',
    date = new Date().toISOString().split('T')[0],
  } = input || {};

  const cleanWeight = Number(weightKg) || 0;
  if (cleanWeight <= 0) {
    return { ok: false, error: 'Invalid weight' };
  }

  const now = Date.now();

  // 2. Insert into body_measurements
  const [createdRecord] = await db.insert(bodyMeasurements)
    .values({
      traineeTelegramId: userId,
      weightKg: cleanWeight,
      waistCm: waistCm ? Number(waistCm) : null,
      bicepsCm: bicepsCm ? Number(bicepsCm) : null,
      chestCm: chestCm ? Number(chestCm) : null,
      thighCm: thighCm ? Number(thighCm) : null,
      hipsCm: hipsCm ? Number(hipsCm) : null,
      notes: notes || '',
      date: date || new Date().toISOString().split('T')[0],
      createdAt: now,
    })
    .returning()
    .run();

  // 3. Update current weight in trainees table if exists
  const existingTrainee = await db.select().from(trainees).where(eq(trainees.telegramId, userId)).get();
  if (existingTrainee) {
    await db.update(trainees)
      .set({
        weightKg: cleanWeight,
        updatedAt: now,
      })
      .where(eq(trainees.telegramId, userId))
      .run();
  } else {
    // If trainee not in roster yet, initialize entry
    const name = context?.initData?.user?.first_name || input?.name || 'Атлет';
    const username = (context?.initData?.user?.username || input?.username || '').replace(/^@/, '');
    await db.insert(trainees)
      .values({
        telegramId: userId,
        username,
        firstName: name,
        coachId: '548019148',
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
    measurementId: createdRecord?.id || null,
    weightKg: cleanWeight,
    savedAt: now,
  };
}
