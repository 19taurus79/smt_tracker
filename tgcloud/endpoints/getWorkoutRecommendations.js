import { db } from 'sdk';
import { and, desc, eq, ne } from 'sdk/db';
import { workoutRecommendations } from '../schema.js';
import { isCoachUser, requireAuth } from '../lib/auth.js';
import { withErrorGuard } from '../lib/errorService.js';
import { toMs } from '../lib/time.js';

export default withErrorGuard(
  'getWorkoutRecommendations',
  async function getWorkoutRecommendations(input, ctx) {
    const user = requireAuth(ctx);
    const callerId = Number(user.id);
    const isCoach = isCoachUser(user);

    let targetId = callerId;
    if (isCoach && input?.traineeTelegramId) {
      const parsed = Number(
        typeof input.traineeTelegramId === 'number'
          ? input.traineeTelegramId
          : String(input.traineeTelegramId).replace(/^trainee-/, '')
      );
      if (Number.isFinite(parsed) && parsed !== 0) {
        targetId = parsed;
      }
    }

    const rows = await db
      .select()
      .from(workoutRecommendations)
      .where(
        and(
          eq(workoutRecommendations.traineeTelegramId, targetId),
          ne(workoutRecommendations.status, 'archived')
        )
      )
      .orderBy(desc(workoutRecommendations.updatedAt))
      .all();

    const formatted = (rows || []).map((r) => {
      let plan = [];
      try {
        plan = typeof r.planJson === 'string' ? JSON.parse(r.planJson) : r.planJson || [];
      } catch {
        plan = [];
      }
      return {
        id: r.id,
        traineeTelegramId: Number(r.traineeTelegramId),
        microcycle: Number(r.microcycle) || 1,
        workoutNumber: Number(r.workoutNumber) || 1,
        workoutInMicrocycle:
          Number(r.workoutInMicrocycle) || ((Number(r.workoutNumber) - 1) % 9) + 1,
        title: r.title || '',
        coachNote: r.coachNote || '',
        restSeconds: r.restSeconds ? Number(r.restSeconds) : undefined,
        plan: Array.isArray(plan) ? plan : [],
        status: r.status || 'active',
        appliedAt: r.appliedAt ? toMs(r.appliedAt) : undefined,
        createdAt: toMs(r.createdAt),
        updatedAt: toMs(r.updatedAt),
      };
    });

    return { ok: true, recommendations: formatted };
  }
);
