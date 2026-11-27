import { db, EndpointError } from 'sdk';
import { eq } from 'sdk/db';
import { workoutRecommendations } from '../schema.js';
import { requireCoach } from '../lib/auth.js';
import { withErrorGuard } from '../lib/errorService.js';

export default withErrorGuard(
  'deleteWorkoutRecommendation',
  async function deleteWorkoutRecommendation(input, ctx) {
    requireCoach(ctx);
    const recId = Number(input?.id || input?.recommendationId);
    if (!Number.isFinite(recId) || recId <= 0) {
      throw new EndpointError('Recommendation ID required', { code: 'INVALID_ID' });
    }

    await db
      .delete(workoutRecommendations)
      .where(eq(workoutRecommendations.id, recId))
      .run();

    return { ok: true, deletedId: recId };
  }
);
