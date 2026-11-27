import { EndpointError } from 'sdk';
import { requireAuth } from '../lib/auth.js';
import { withErrorGuard } from '../lib/errorService.js';
import { upsertWorkoutLog } from '../lib/workouts.js';

export default withErrorGuard('saveWorkout', async function saveWorkout(input, ctx) {
  const user = requireAuth(ctx);

  const wNum = Number(input?.workoutNumber);
  if (!Number.isFinite(wNum) || wNum < 1 || wNum > 36) {
    throw new EndpointError('Invalid workoutNumber (must be 1..36)', {
      code: 'INVALID_WORKOUT_NUMBER',
    });
  }

  return upsertWorkoutLog({
    user,
    payload: input,
    sourceOverride: input?.source || 'finish',
  });
});
