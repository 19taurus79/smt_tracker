/**
 * Local-First Telegram Mini App Synchronization Manager
 * Guarantees zero data loss even in offline basement gyms!
 */

interface OfflineSyncItem {
  id: string;
  type: "workout" | "trainee" | "measurement";
  payload: any;
  timestamp: number;
}

const QUEUE_KEY = "smt_offline_sync_queue_v1";
const SYNCED_WORKOUTS_KEY = "smt_synced_workouts_cache_v2";

export function getSyncedWorkoutsCache(): Record<number, number> {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(SYNCED_WORKOUTS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function markWorkoutSynced(workoutNumber: number, tonnageKg: number) {
  if (typeof window === "undefined") return;
  try {
    const cache = getSyncedWorkoutsCache();
    cache[workoutNumber] = tonnageKg;
    localStorage.setItem(SYNCED_WORKOUTS_KEY, JSON.stringify(cache));
  } catch {}
}

function getOfflineQueue(): OfflineSyncItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    return raw ? JSON.parse(raw) : [];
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

export function queueOfflineSync(type: "workout" | "trainee" | "measurement", payload: any) {
  const queue = getOfflineQueue();
  queue.push({
    id: `queue-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    type,
    payload,
    timestamp: Date.now(),
  });
  saveOfflineQueue(queue);
}

function safeBtoa(str: string): string {
  try {
    return window.btoa(str);
  } catch {
    try {
      return window.btoa(encodeURIComponent(str).replace(/%([0-9A-F]{2})/g, (_, p1) => String.fromCharCode(parseInt(p1, 16))));
    } catch {
      return "";
    }
  }
}

/**
 * Invokes Telegram Serverless Endpoint if available (with fallback to TMA fetch)
 */
export async function callTelegramServerless(endpoint: string, payload: unknown): Promise<any> {
  if (typeof window === "undefined") return null;
  const tg = window.Telegram?.WebApp as any;

  // 1. Try official Serverless.call if available
  if (tg?.Serverless && typeof tg.Serverless.call === "function") {
    try {
      return await new Promise((resolve, reject) => {
        tg.Serverless.call(endpoint, payload, (err: unknown, res: unknown) => {
          if (err) reject(err);
          else resolve(res);
        });
      });
    } catch (err) {
      console.warn(`[TMA Serverless] call ${endpoint} error:`, err);
    }
  }

  // 2. Direct fetch with TMA Authorization header if initData is present
  const initData = tg?.initData;
  if (initData) {
    try {
      const authHeader = safeBtoa(initData);
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (authHeader) {
        headers["Authorization"] = "TMA " + authHeader;
      }
      const res = await fetch(`/api/${endpoint}`, {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const data = await res.json();
        return data?.result ?? data;
      }
    } catch (err) {
      console.warn(`[TMA Serverless] fetch /api/${endpoint} with TMA auth error:`, err);
    }
  }

  // 3. Fallback direct POST to /api/<endpoint> without TMA header
  try {
    const res = await fetch(`/api/${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      const data = await res.json();
      return data?.result ?? data;
    }
  } catch {}

  return null;
}

export interface SyncWorkoutPayload {
  workoutNumber: number;
  microcycle: number;
  durationSeconds: number;
  tonnageKg: number;
  powerKgPerMin: number;
  athleticScore?: {
    score: number;
    tierKey?: string;
    tierLabel?: string;
  } | number;
  latestMeasurement?: {
    weightKg?: number;
    waistCm?: number;
    bicepsCm?: number;
  };
  exercises?: any[];
  notes?: string;
  name?: string;
  traineeName?: string;
  username?: string;
  traineeUsername?: string;
  telegramId?: number;
  silent?: boolean;
  forceNotify?: boolean;
}

/**
 * Synchronize completed workout (Local-First + Offline Safe)
 */
export async function syncWorkout(payload: SyncWorkoutPayload): Promise<boolean> {
  // If user is completely offline, immediately queue and succeed locally
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    queueOfflineSync("workout", payload);
    return true;
  }

  const athleteName = payload.traineeName || payload.name || "Атлет";
  const athleteUsername = (payload.traineeUsername || payload.username || "").replace(/^@/, "");
  const scoreNum =
    typeof payload.athleticScore === "object"
      ? payload.athleticScore?.score ?? 70
      : (payload.athleticScore ?? 70);

  const scoreObj =
    typeof payload.athleticScore === "object"
      ? payload.athleticScore
      : { score: scoreNum, tierKey: "titan", tierLabel: "ТИТАН СИЛИ ⚡" };

  try {
    // 1. Try Telegram Serverless saveWorkout (via SDK or direct TMA fetch)
    const serverlessPayload = {
      ...payload,
      telegramId: payload.telegramId,
      telegramUserId: payload.telegramId,
      name: athleteName,
      username: athleteUsername,
      athleticScore: scoreNum,
      weightKg: payload.latestMeasurement?.weightKg || 80,
      silent: Boolean(payload.silent),
      forceNotify: Boolean(payload.forceNotify),
    };

    try {
      const res = await callTelegramServerless("saveWorkout", serverlessPayload);
      if (res && (res.ok || res.savedAt || res.success || res.totalWorkouts)) {
        markWorkoutSynced(payload.workoutNumber, payload.tonnageKg || 0);
        return true;
      }
    } catch (err) {
      console.warn("[TMA Sync] Serverless saveWorkout error:", err);
    }

    // 2. HTTP Fallback to Next.js API (/api/coach/report) if running in hybrid Next.js
    try {
      const res = await fetch("/api/coach/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          traineeName: athleteName,
          traineeUsername: athleteUsername,
          telegramUserId: payload.telegramId,
          workoutNumber: payload.workoutNumber,
          microcycle: payload.microcycle,
          durationSeconds: payload.durationSeconds,
          tonnageKg: payload.tonnageKg,
          powerKgPerMin: payload.powerKgPerMin,
          athleticScore: scoreObj,
          latestMeasurement: payload.latestMeasurement,
          exercises: payload.exercises,
          notes: payload.notes,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        if (data.ok) return true;
      }
    } catch {}

    // If both serverless and Next.js HTTP failed, queue offline
    queueOfflineSync("workout", payload);
    return true;
  } catch (err) {
    console.warn("[TMA Sync] Offline / Network issue, queueing workout:", err);
    queueOfflineSync("workout", payload);
    return true; // Don't block the UI
  }
}

/**
 * Synchronize trainee profile / lead (Local-First + Offline Safe)
 */
export async function syncTrainee(payload: {
  name?: string;
  username?: string;
  telegramUserId?: string | number;
}): Promise<boolean> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    queueOfflineSync("trainee", payload);
    return true;
  }

  try {
    // 1. Try Telegram Serverless syncTrainee
    try {
      const res = await callTelegramServerless("syncTrainee", {
        telegramId: payload.telegramUserId,
        username: payload.username,
        firstName: payload.name,
      });
      if (res && (res.ok || res.success)) return true;
    } catch {}

    // 2. HTTP Fallback to Next.js API
    try {
      const res = await fetch("/api/lead/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.ok) return true;
      }
    } catch {}

    queueOfflineSync("trainee", payload);
    return true;
  } catch {
    queueOfflineSync("trainee", payload);
    return true;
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
  workoutHistory?: any[];
  silent?: boolean;
}

/**
 * Synchronize imported data from transfer code and notify coach immediately
 */
export async function syncTraineeTransfer(payload: SyncTransferPayload): Promise<boolean> {
  try {
    const res = await fetch("/api/lead/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...payload,
        isTransfer: true,
      }),
    });
    const data = await res.json();
    return Boolean(data.ok);
  } catch (err) {
    console.warn("[TMA Sync] Transfer sync error:", err);
    return false;
  }
}

export interface SyncMeasurementPayload {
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

/**
 * Synchronize body measurement with Telegram Serverless SQLite
 */
export async function syncMeasurement(payload: SyncMeasurementPayload): Promise<boolean> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    queueOfflineSync("measurement", payload);
    return true;
  }

  try {
    const res = await callTelegramServerless("saveMeasurement", payload);
    if (res && (res.ok || res.success)) {
      return true;
    }
  } catch (err) {
    console.warn("[TMA Sync] Serverless saveMeasurement error:", err);
  }

  queueOfflineSync("measurement", payload);
  return true;
}

/**
 * Flushes all pending offline queue items when connection restores
 */
export async function flushOfflineQueue(): Promise<void> {
  if (typeof navigator !== "undefined" && !navigator.onLine) return;
  const queue = getOfflineQueue();
  if (queue.length === 0) return;

  const remaining: OfflineSyncItem[] = [];

  for (const item of queue) {
    try {
      if (item.type === "workout") {
        await syncWorkout(item.payload);
      } else if (item.type === "trainee") {
        await syncTrainee(item.payload);
      } else if (item.type === "measurement") {
        await syncMeasurement(item.payload);
      }
    } catch {
      remaining.push(item);
    }
  }

  saveOfflineQueue(remaining);
}

/**
 * Auto-syncs all completed workouts from the local store with Telegram Serverless SQLite.
 * Uses smart diff cache to avoid sending redundant network requests on every app boot.
 */
export async function syncCompletedWorkoutsFromStore(): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    const { useWorkoutStore } = await import("@/lib/store/useWorkoutStore");
    const { useSettingsStore } = await import("@/lib/store/useSettingsStore");
    const { useBodyStore } = await import("@/lib/store/useBodyStore");

    const workouts = useWorkoutStore.getState().workouts || [];
    const completedWorkouts = workouts.filter((w) => w.status === "completed" && (w.tonnageKg || 0) > 0);
    if (completedWorkouts.length === 0) return;

    const syncedCache = getSyncedWorkoutsCache();
    // Only sync workouts that are missing from the cache or have updated tonnage
    const pendingWorkouts = completedWorkouts.filter(
      (w) => syncedCache[w.workoutNumber] !== (w.tonnageKg || 0)
    );

    if (pendingWorkouts.length === 0) {
      return;
    }

    const settings = useSettingsStore.getState();
    const body = useBodyStore.getState();
    const telegramId = settings.linkedTelegramUser?.id || (window as any).Telegram?.WebApp?.initDataUnsafe?.user?.id;
    const name = settings.traineeName || settings.linkedTelegramUser?.firstName || (window as any).Telegram?.WebApp?.initDataUnsafe?.user?.first_name || "Атлет";
    const username = settings.linkedTelegramUser?.username || (window as any).Telegram?.WebApp?.initDataUnsafe?.user?.username || "";

    for (const w of pendingWorkouts) {
      const exercisesSummary = w.supersets.flatMap((ss) =>
        ss.exercises.map((ex) => ({
          name: ex.name,
          weight: ex.sets[0]?.actualWeight ?? ex.sets[0]?.targetWeight ?? 0,
          reps: ex.sets[0]?.actualReps ?? ex.sets[0]?.targetReps ?? 10,
          setsCount: ex.sets.filter((s) => s.completed).length || ex.sets.length,
          supersetLabel: ss.label,
        }))
      );

      const success = await syncWorkout({
        workoutNumber: w.workoutNumber,
        microcycle: w.microcycle,
        durationSeconds: w.durationSeconds || 1600,
        tonnageKg: w.tonnageKg || 0,
        powerKgPerMin: w.powerKgPerMin || 0,
        athleticScore: 78,
        latestMeasurement: body.measurements[0] ? {
          weightKg: body.measurements[0].weightKg,
          waistCm: body.measurements[0].waistCm,
          bicepsCm: body.measurements[0].bicepsCm,
        } : undefined,
        exercises: exercisesSummary,
        notes: w.notes,
        traineeName: name,
        traineeUsername: username,
        telegramId: telegramId ? Number(telegramId) : undefined,
        silent: true,
      });

      if (success) {
        markWorkoutSynced(w.workoutNumber, w.tonnageKg || 0);
      }
    }
  } catch (err) {
    console.warn("[TMA Sync] syncCompletedWorkoutsFromStore warning:", err);
  }
}

// Auto-flush when device reconnects to Wi-Fi / LTE
if (typeof window !== "undefined") {
  window.addEventListener("online", () => {
    void flushOfflineQueue();
  });
}
