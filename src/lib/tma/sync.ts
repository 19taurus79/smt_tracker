/**
 * Honest Local-First Telegram Mini App Synchronization Manager
 */

import {
  rawServerlessCall,
  ServerlessTransportError,
  getTelegramUser,
} from "@/lib/tma/telegram";
import { reportError, safeJsonParse } from "@/lib/errors/errorService";

export interface SyncWorkoutExerciseItem {
  exerciseId?: string;
  name: string;
  weight: number;
  reps: number;
  setsCount: number;
  supersetLabel?: string;
  sets?: Array<{
    setNumber: number;
    targetWeight: number;
    targetReps: number;
    actualWeight?: number;
    actualReps?: number;
    completed?: boolean;
  }>;
}

export interface SyncMeasurementPayload {
  id?: string;
  clientId?: string;
  weightKg: number;
  waistCm?: number;
  bicepsCm?: number;
  chestCm?: number;
  thighCm?: number;
  hipsCm?: number;
  notes?: string;
  date?: string;
  telegramId?: number;
  name?: string;
  username?: string;
}

export interface SyncTraineePayload {
  name?: string;
  username?: string;
  telegramUserId?: string | number;
  telegramId?: number | string;
}

export interface SyncWorkoutPayload {
  workoutNumber: number;
  microcycle: number;
  durationSeconds: number;
  tonnageKg: number;
  powerKgPerMin: number;
  athleticScore?:
    | {
        score: number;
        tierKey?: string;
        tierLabel?: string;
      }
    | number;
  latestMeasurement?: {
    weightKg?: number;
    waistCm?: number;
    bicepsCm?: number;
  };
  exercises?: SyncWorkoutExerciseItem[];
  notes?: string;
  completedAt?: string;
  completedSets?: number;
  name?: string;
  traineeName?: string;
  username?: string;
  traineeUsername?: string;
  telegramId?: number;
  silent?: boolean;
  forceNotify?: boolean;
  source?: string;
}

export interface SyncWorkoutResult {
  ok: boolean;
  saved: boolean;
  queued: boolean;
  coachNotified: boolean;
  notifyError?: string | null;
  error?: string;
  savedAt?: number;
  totalWorkouts?: number;
}

export interface SyncGenericResult {
  ok: boolean;
  saved: boolean;
  queued: boolean;
  error?: string;
}

type OfflineSyncItem =
  | { id: string; dedupKey: string; type: "workout"; payload: SyncWorkoutPayload; timestamp: number; attempts?: number }
  | { id: string; dedupKey: string; type: "measurement"; payload: SyncMeasurementPayload; timestamp: number; attempts?: number }
  | { id: string; dedupKey: string; type: "trainee"; payload: SyncTraineePayload; timestamp: number; attempts?: number };

const QUEUE_KEY = "smt_offline_sync_queue_v1";
const SYNCED_WORKOUTS_KEY = "smt_synced_workouts_cache_v3";

export function getSyncedWorkoutsCache(): Record<string, string> {
  if (typeof window === "undefined") return {};
  try {
    return safeJsonParse<Record<string, string>>(localStorage.getItem(SYNCED_WORKOUTS_KEY), {});
  } catch {
    return {};
  }
}

export function buildWorkoutSyncCacheKey(
  telegramId: number | string | undefined,
  microcycle: number,
  workoutNumber: number
): string {
  const uid = telegramId ? String(telegramId) : String(getTelegramUser()?.id || "anon");
  return `${uid}:${microcycle || 1}:${workoutNumber || 1}`;
}

export function buildWorkoutSyncSignature(w: {
  tonnageKg?: number;
  durationSeconds?: number;
  notes?: string;
  completedSets?: number;
}): string {
  return `${Math.round(w.tonnageKg || 0)}|${Math.round(w.durationSeconds || 0)}|${w.completedSets || 0}|${(w.notes || "").trim().length}`;
}

export function markWorkoutSynced(cacheKey: string, signature: string): void {
  if (typeof window === "undefined") return;
  try {
    const cache = getSyncedWorkoutsCache();
    cache[cacheKey] = signature;
    localStorage.setItem(SYNCED_WORKOUTS_KEY, JSON.stringify(cache));
  } catch {}
}

export function getOfflineQueue(): OfflineSyncItem[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed = safeJsonParse<unknown>(localStorage.getItem(QUEUE_KEY), []);
    return Array.isArray(parsed) ? (parsed as OfflineSyncItem[]) : [];
  } catch {
    return [];
  }
}

function saveOfflineQueue(queue: OfflineSyncItem[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  } catch {}
}

function buildDedupKey(type: OfflineSyncItem["type"], payload: Record<string, unknown>): string {
  if (type === "workout") {
    return `w:${String(payload.microcycle || 1)}:${String(payload.workoutNumber || 1)}`;
  }
  if (type === "measurement") {
    return `m:${String(payload.clientId || payload.id || payload.date || "latest")}`;
  }
  return `t:${String(payload.telegramUserId || payload.telegramId || "me")}`;
}

export function queueOfflineSync(
  type: OfflineSyncItem["type"],
  payload: SyncWorkoutPayload | SyncMeasurementPayload | SyncTraineePayload
) {
  const queue = getOfflineQueue();
  const dedupKey = buildDedupKey(type, payload as unknown as Record<string, unknown>);
  const filtered = queue.filter((q) => q.dedupKey !== dedupKey);

  filtered.push({
    id: `queue-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    dedupKey,
    type,
    payload,
    timestamp: Date.now(),
    attempts: 0,
  } as OfflineSyncItem);
  saveOfflineQueue(filtered);
}

export interface CallServerlessOptions {
  timeoutMs?: number;
  silentErrorReport?: boolean;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function callTelegramServerless<T = Record<string, any>>(
  endpoint: string,
  payload: unknown = {},
  options?: CallServerlessOptions
): Promise<T> {
  try {
    return await rawServerlessCall<T>(endpoint, payload, {
      timeoutMs: options?.timeoutMs,
    });
  } catch (err) {
    const transportErr =
      err instanceof ServerlessTransportError
        ? err
        : new ServerlessTransportError(
            err instanceof Error ? err.message : String(err),
            { code: "SERVER_ERROR", endpoint }
          );

    if (
      !options?.silentErrorReport &&
      transportErr.code !== "OFFLINE" &&
      transportErr.code !== "AUTH_REQUIRED"
    ) {
      const payloadKeys =
        payload && typeof payload === "object" ? Object.keys(payload as Record<string, unknown>) : [];
      void reportError({
        source: "client_sync",
        severity: transportErr.code === "SERVER_ERROR" ? "error" : "warn",
        code: transportErr.code,
        message: transportErr.message,
        error: transportErr,
        endpoint,
        context: {
          status: transportErr.status,
          parameters: transportErr.parameters,
          payloadKeys,
        },
      });
    }

    throw transportErr;
  }
}

export async function syncWorkout(
  payload: SyncWorkoutPayload,
  options?: { skipRequeue?: boolean }
): Promise<SyncWorkoutResult> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    if (!options?.skipRequeue) {
      queueOfflineSync("workout", payload);
    }
    return {
      ok: false,
      saved: false,
      queued: true,
      coachNotified: false,
      error: "Немає з'єднання з інтернетом — збережено в чергу",
    };
  }

  const athleteName = payload.traineeName || payload.name || "Атлет";
  const athleteUsername = (payload.traineeUsername || payload.username || "").replace(/^@/, "");
  const scoreNum =
    typeof payload.athleticScore === "object"
      ? payload.athleticScore?.score ?? 70
      : payload.athleticScore ?? 70;

  const serverlessPayload = {
    ...payload,
    telegramId: payload.telegramId,
    name: athleteName,
    username: athleteUsername,
    athleticScore: scoreNum,
    weightKg: payload.latestMeasurement?.weightKg || 80,
    silent: Boolean(payload.silent),
    forceNotify: Boolean(payload.forceNotify),
  };

  try {
    const res = await callTelegramServerless<{
      ok?: boolean;
      savedAt?: number;
      totalWorkouts?: number;
      coachNotified?: boolean;
      notifyError?: string | null;
      error?: string;
    }>("saveWorkout", serverlessPayload);

    if (res && (res.ok || res.savedAt || res.totalWorkouts)) {
      const cacheKey = buildWorkoutSyncCacheKey(
        payload.telegramId,
        payload.microcycle,
        payload.workoutNumber
      );
      const sig = buildWorkoutSyncSignature(payload);
      markWorkoutSynced(cacheKey, sig);

      return {
        ok: true,
        saved: true,
        queued: false,
        coachNotified: Boolean(res.coachNotified),
        notifyError: res.notifyError || null,
        savedAt: res.savedAt,
        totalWorkouts: res.totalWorkouts,
      };
    }

    if (!options?.skipRequeue) {
      queueOfflineSync("workout", payload);
    }
    return {
      ok: false,
      saved: false,
      queued: true,
      coachNotified: false,
      error: res?.error || "Неочікувана відповідь сервера",
    };
  } catch (err: unknown) {
    if (!options?.skipRequeue) {
      queueOfflineSync("workout", payload);
    }
    return {
      ok: false,
      saved: false,
      queued: true,
      coachNotified: false,
      error: err instanceof Error ? err.message : "Помилка синхронізації з сервером",
    };
  }
}

export async function syncTrainee(
  payload: SyncTraineePayload,
  options?: { skipRequeue?: boolean }
): Promise<SyncGenericResult> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    if (!options?.skipRequeue) queueOfflineSync("trainee", payload);
    return { ok: false, saved: false, queued: true, error: "Offline" };
  }

  try {
    const res = await callTelegramServerless<{ ok?: boolean }>("syncTrainee", {
      telegramId: payload.telegramUserId || payload.telegramId,
      username: payload.username,
      firstName: payload.name,
    });
    if (res && res.ok) {
      return { ok: true, saved: true, queued: false };
    }
    if (!options?.skipRequeue) queueOfflineSync("trainee", payload);
    return { ok: false, saved: false, queued: true, error: "Server rejected syncTrainee" };
  } catch (err: unknown) {
    if (!options?.skipRequeue) queueOfflineSync("trainee", payload);
    return {
      ok: false,
      saved: false,
      queued: true,
      error: err instanceof Error ? err.message : "Sync failed",
    };
  }
}

export interface SyncTransferPayload {
  name?: string;
  username?: string;
  telegramUserId?: string | number;
  totalWorkouts: number;
  currentMicrocycle: number;
  weightKg?: number;
  totalTonnageKg?: number;
  workoutHistory?: unknown[];
  silent?: boolean;
}

export async function syncTraineeTransfer(payload: SyncTransferPayload): Promise<boolean> {
  try {
    const { reconcileAthleteData } = await import("@/lib/tma/reconcile");
    const res = await reconcileAthleteData({ force: true, trigger: "transfer" });
    return res.ok;
  } catch (err) {
    void reportError({
      source: "client_sync",
      severity: "error",
      code: "TRANSFER_SYNC_FAILED",
      message: "Transfer reconcile failed",
      error: err,
      context: { totalWorkouts: payload.totalWorkouts },
    });
    return false;
  }
}

export async function syncMeasurement(
  payload: SyncMeasurementPayload,
  options?: { skipRequeue?: boolean }
): Promise<SyncGenericResult> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    if (!options?.skipRequeue) queueOfflineSync("measurement", payload);
    return { ok: false, saved: false, queued: true, error: "Offline" };
  }

  try {
    const res = await callTelegramServerless<{ ok?: boolean; success?: boolean; error?: string }>(
      "saveMeasurement",
      {
        ...payload,
        clientId: payload.clientId || payload.id,
      }
    );
    if (res && (res.ok || res.success)) {
      return { ok: true, saved: true, queued: false };
    }
    if (!options?.skipRequeue) queueOfflineSync("measurement", payload);
    return {
      ok: false,
      saved: false,
      queued: true,
      error: res?.error || "Failed saving measurement",
    };
  } catch (err: unknown) {
    if (!options?.skipRequeue) queueOfflineSync("measurement", payload);
    return {
      ok: false,
      saved: false,
      queued: true,
      error: err instanceof Error ? err.message : "Sync error",
    };
  }
}

export async function flushOfflineQueue(): Promise<{ flushed: number; remaining: number }> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return { flushed: 0, remaining: getOfflineQueue().length };
  }

  const queue = getOfflineQueue();
  if (queue.length === 0) return { flushed: 0, remaining: 0 };

  const remaining: OfflineSyncItem[] = [];
  let flushed = 0;

  for (const item of queue) {
    let saved = false;
    try {
      if (item.type === "workout") {
        const res = await syncWorkout(item.payload, { skipRequeue: true });
        saved = res.saved;
      } else if (item.type === "trainee") {
        const res = await syncTrainee(item.payload, { skipRequeue: true });
        saved = res.saved;
      } else if (item.type === "measurement") {
        const res = await syncMeasurement(item.payload, { skipRequeue: true });
        saved = res.saved;
      }
    } catch {
      saved = false;
    }

    if (saved) {
      flushed++;
    } else {
      remaining.push({
        ...item,
        attempts: (item.attempts || 0) + 1,
      });
    }
  }

  saveOfflineQueue(remaining);
  return { flushed, remaining: remaining.length };
}

export async function syncCompletedWorkoutsFromStore(): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    const { reconcileAthleteData } = await import("@/lib/tma/reconcile");
    await reconcileAthleteData({ trigger: "boot" });
  } catch (err) {
    console.warn("[TMA Sync] syncCompletedWorkoutsFromStore warning:", err);
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("online", () => {
    void flushOfflineQueue().then(async () => {
      try {
        const { reconcileAthleteData } = await import("@/lib/tma/reconcile");
        await reconcileAthleteData({ trigger: "online" });
      } catch {}
    });
  });
}
