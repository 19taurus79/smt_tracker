import { EndpointError } from 'sdk';
import { requireAuth } from '../lib/auth.js';
import { withErrorGuard } from '../lib/errorService.js';
import { upsertBodyMeasurement } from '../lib/measurements.js';

export default withErrorGuard('saveMeasurement', async function saveMeasurement(input, ctx) {
  const user = requireAuth(ctx);
  const weight = Number(input?.weightKg);
  if (!Number.isFinite(weight) || weight <= 0) {
    throw new EndpointError('Invalid weightKg value', { code: 'INVALID_WEIGHT' });
  }
  return upsertBodyMeasurement({ user, payload: input });
});
