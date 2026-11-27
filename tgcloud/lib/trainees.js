import { db } from 'sdk';
import { eq, and, lt, sql } from 'sdk/db';
import { trainees, workoutRecommendations } from '../schema.js';
import { COACH_CHAT_ID_STR } from './constants.js';

/**
 * Ensures any manual coach-created trainee (stored temporarily with negative synthetic telegramId
 * and matching @username) gets seamlessly promoted to the athlete's real Telegram ID on first login/sync.
 */
export async function resolveOrMigrateTraineeByUser({
  telegramId,
  username = '',
  firstName = '',
  weightKg,
}) {
  const userId = Number(telegramId);
  const cleanUsername = String(username || '').replace(/^@/, '').trim();

  let existing = await db
    .select()
    .from(trainees)
    .where(eq(trainees.telegramId, userId))
    .get();

  if (!existing && cleanUsername) {
    // Check for manual/pending negative-ID row with matching username
    const syntheticMatch = await db
      .select()
      .from(trainees)
      .where(
        and(
          lt(trainees.telegramId, 0),
          sql`lower(${trainees.username}) = ${cleanUsername.toLowerCase()}`
        )
      )
      .get();

    if (syntheticMatch) {
      const oldSyntheticId = Number(syntheticMatch.telegramId);
      const now = Date.now();
      await db
        .update(trainees)
        .set({
          telegramId: userId,
          firstName: firstName && firstName !== 'Атлет' ? firstName : syntheticMatch.firstName,
          username: cleanUsername,
          coachId: syntheticMatch.coachId || COACH_CHAT_ID_STR,
          weightKg: weightKg || syntheticMatch.weightKg || 80,
          updatedAt: now,
        })
        .where(eq(trainees.id, syntheticMatch.id))
        .run();

      // Re-bind any workout recommendations created by the coach for the synthetic ID / username
      try {
        await db
          .update(workoutRecommendations)
          .set({
            traineeTelegramId: userId,
            traineeUsername: cleanUsername,
            updatedAt: now,
          })
          .where(eq(workoutRecommendations.traineeTelegramId, oldSyntheticId))
          .run();
      } catch (err) {
        console.warn('[trainees] Failed migrating synthetic recommendations:', err);
      }

      existing = await db
        .select()
        .from(trainees)
        .where(eq(trainees.telegramId, userId))
        .get();
    }
  }

  // Also link any orphaned recommendations created purely by @username before real ID was known
  if (cleanUsername) {
    try {
      await db
        .update(workoutRecommendations)
        .set({ traineeTelegramId: userId, updatedAt: Date.now() })
        .where(
          and(
            lt(workoutRecommendations.traineeTelegramId, 0),
            sql`lower(${workoutRecommendations.traineeUsername}) = ${cleanUsername.toLowerCase()}`
          )
        )
        .run();
    } catch {}
  }

  return existing;
}
