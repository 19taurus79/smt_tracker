import { api, db, EndpointError } from 'sdk';
import { and, eq } from 'sdk/db';
import { trainees, workoutRecommendations } from '../schema.js';
import { requireCoach } from '../lib/auth.js';
import { APP_URL, COACH_CHAT_ID_STR } from '../lib/constants.js';
import { escapeHtml } from '../lib/html.js';
import { reportAppError, withErrorGuard } from '../lib/errorService.js';

export default withErrorGuard(
  'saveWorkoutRecommendation',
  async function saveWorkoutRecommendation(input, ctx) {
    requireCoach(ctx);
    const now = Date.now();

    const {
      traineeTelegramId,
      traineeId,
      traineeUsername = '',
      microcycle,
      workoutNumber,
      workoutInMicrocycle,
      title = '',
      coachNote = '',
      restSeconds = null,
      plan = [],
      notifyAthlete = true,
    } = input || {};

    const rawTarget = traineeTelegramId ?? traineeId ?? '';
    const parsedTgId = Number(
      typeof rawTarget === 'number'
        ? rawTarget
        : String(rawTarget).replace(/^trainee-/, '')
    );

    if (!Number.isFinite(parsedTgId) || parsedTgId === 0) {
      throw new EndpointError('Target traineeTelegramId is required', {
        code: 'INVALID_TRAINEE_ID',
      });
    }

    // Resolve microcycle (1..4), workoutInMicrocycle (1..9), and global workoutNumber (1..36)
    let resolvedMkc = Number(microcycle);
    let resolvedInMkc = Number(workoutInMicrocycle);
    let resolvedWorkoutNum = Number(workoutNumber);

    if (Number.isFinite(resolvedMkc) && resolvedMkc >= 1 && resolvedMkc <= 4 && Number.isFinite(resolvedInMkc) && resolvedInMkc >= 1 && resolvedInMkc <= 9) {
      resolvedWorkoutNum = (resolvedMkc - 1) * 9 + resolvedInMkc;
    } else if (Number.isFinite(resolvedWorkoutNum) && resolvedWorkoutNum >= 1 && resolvedWorkoutNum <= 36) {
      resolvedMkc = Math.ceil(resolvedWorkoutNum / 9);
      resolvedInMkc = ((resolvedWorkoutNum - 1) % 9) + 1;
    } else {
      throw new EndpointError('Valid microcycle (1..4) and workout number required', {
        code: 'INVALID_TARGET_WORKOUT',
      });
    }

    if (!Array.isArray(plan) || plan.length === 0) {
      throw new EndpointError('Plan must contain at least one exercise recommendation', {
        code: 'EMPTY_PLAN',
      });
    }

    const sanitizedPlan = plan.map((ex, idx) => {
      const setsCount = Math.max(1, Math.min(10, Number(ex.setsCount || ex.sets?.length) || 4));
      const baseWeight = Math.max(0, Number(ex.targetWeight) || 0);
      const baseReps = Math.max(1, Math.min(100, Number(ex.targetReps) || 10));
      const normalizedSets = Array.isArray(ex.sets) && ex.sets.length > 0
        ? ex.sets.map((s, sIdx) => ({
            setNumber: Number(s.setNumber) || sIdx + 1,
            targetWeight: Math.max(0, Number(s.targetWeight ?? baseWeight) || 0),
            targetReps: Math.max(1, Math.min(100, Number(s.targetReps ?? baseReps) || baseReps)),
          }))
        : Array.from({ length: setsCount }, (_, sIdx) => ({
            setNumber: sIdx + 1,
            targetWeight: baseWeight,
            targetReps: baseReps,
          }));

      return {
        exerciseId: String(ex.exerciseId || ex.id || `ex-${idx + 1}`),
        name: String(ex.name || `Вправа #${idx + 1}`),
        category: ex.category === 'accessory' ? 'accessory' : 'main',
        supersetId: ex.supersetId ? String(ex.supersetId) : undefined,
        supersetLabel: ex.supersetLabel ? String(ex.supersetLabel) : undefined,
        setsCount: normalizedSets.length,
        targetWeight: normalizedSets[0]?.targetWeight ?? baseWeight,
        targetReps: normalizedSets[0]?.targetReps ?? baseReps,
        note: ex.note ? String(ex.note).trim() : '',
        sets: normalizedSets,
      };
    });

    const cleanUsername = String(traineeUsername || '').replace(/^@/, '').trim();
    const planJsonStr = JSON.stringify(sanitizedPlan);
    const cleanRest = restSeconds && Number(restSeconds) >= 10 ? Math.round(Number(restSeconds)) : null;

    // Resolve authoritative username from trainees row if missing
    let resolvedUsername = cleanUsername;
    if (!resolvedUsername) {
      const tRow = await db
        .select({ username: trainees.username })
        .from(trainees)
        .where(eq(trainees.telegramId, parsedTgId))
        .get();
      if (tRow?.username) resolvedUsername = tRow.username;
    }

    const existingRec = await db
      .select()
      .from(workoutRecommendations)
      .where(
        and(
          eq(workoutRecommendations.traineeTelegramId, parsedTgId),
          eq(workoutRecommendations.microcycle, resolvedMkc),
          eq(workoutRecommendations.workoutNumber, resolvedWorkoutNum)
        )
      )
      .get();

    let savedRecord;
    if (existingRec) {
      await db
        .update(workoutRecommendations)
        .set({
          traineeUsername: resolvedUsername || existingRec.traineeUsername,
          title: String(title || '').trim(),
          coachNote: String(coachNote || '').trim(),
          restSeconds: cleanRest,
          planJson: planJsonStr,
          status: 'active',
          updatedAt: now,
        })
        .where(eq(workoutRecommendations.id, existingRec.id))
        .run();

      savedRecord = await db
        .select()
        .from(workoutRecommendations)
        .where(eq(workoutRecommendations.id, existingRec.id))
        .get();
    } else {
      const inserted = await db
        .insert(workoutRecommendations)
        .values({
          traineeTelegramId: parsedTgId,
          traineeUsername: resolvedUsername || null,
          coachId: COACH_CHAT_ID_STR,
          microcycle: resolvedMkc,
          workoutNumber: resolvedWorkoutNum,
          workoutInMicrocycle: resolvedInMkc,
          title: String(title || '').trim(),
          coachNote: String(coachNote || '').trim(),
          restSeconds: cleanRest,
          planJson: planJsonStr,
          status: 'active',
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .run();
      savedRecord = inserted?.[0];
    }

    // Optional push notification directly to athlete in Telegram Bot PM
    let athleteNotified = false;
    if (notifyAthlete && parsedTgId > 0) {
      try {
        const previewLines = sanitizedPlan.slice(0, 6).map((ex) => {
          return `• <b>${escapeHtml(ex.name)}:</b> ${ex.targetWeight} кг × ${ex.targetReps} (${ex.setsCount} підх)`;
        });
        const msgLines = [
          `📋 <b>НОВИЙ ПЛАН ТРЕНУВАННЯ ВІД ТРЕНЕРА!</b>`,
          ``,
          `🎯 <b>Призначено на:</b> Тренування #${resolvedWorkoutNum} (МКЦ-${resolvedMkc}, заняття #${resolvedInMkc} в циклі)`,
          cleanRest ? `⏱ <b>Рекомендований відпочинок:</b> ${cleanRest}с` : '',
          ``,
          ...previewLines,
          coachNote ? `\n💬 <b>Коментар тренера:</b> <i>"${escapeHtml(coachNote)}"</i>` : '',
          ``,
          `⚡ <i>Ваги та підходи автоматично підтягнуться при відкритті цього тренування!</i>`,
        ].filter(Boolean);

        await api.sendMessage({
          chat_id: parsedTgId,
          text: msgLines.join('\n'),
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [
                {
                  text: `⚡️ Відкрити Тренування #${resolvedWorkoutNum}`,
                  web_app: {
                    url: `${APP_URL}/workout?id=smt-workout-${resolvedWorkoutNum}`,
                  },
                },
              ],
            ],
          },
        });
        athleteNotified = true;
      } catch (notifyErr) {
        // User may not have started the bot yet or blocked bot — non-fatal
        if (notifyErr?.code !== 403 && notifyErr?.code !== 400) {
          await reportAppError({
            source: 'bot_api',
            severity: 'warn',
            code: 'PLAN_NOTIFY_FAILED',
            message: `Не вдалося надіслати план атлету ${parsedTgId}: ${notifyErr?.message || notifyErr}`,
            endpoint: 'saveWorkoutRecommendation',
            context: { parsedTgId, resolvedWorkoutNum, resolvedMkc },
          });
        }
      }
    }

    return {
      ok: true,
      athleteNotified,
      recommendation: {
        id: savedRecord?.id,
        traineeTelegramId: parsedTgId,
        microcycle: resolvedMkc,
        workoutNumber: resolvedWorkoutNum,
        workoutInMicrocycle: resolvedInMkc,
        title: savedRecord?.title || '',
        coachNote: savedRecord?.coachNote || '',
        restSeconds: savedRecord?.restSeconds || undefined,
        plan: sanitizedPlan,
        status: savedRecord?.status || 'active',
        updatedAt: now,
        createdAt: savedRecord?.createdAt || now,
      },
    };
  }
);
