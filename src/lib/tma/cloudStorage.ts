// Telegram CloudStorage + tgcloud SQLite Cross-Device Sync Manager
// Uses compact sync payloads for TG CloudStorage (<4096 bytes) + unlimited user_states SQLite row.

import { useWorkoutStore } from "@/lib/store/useWorkoutStore";
import { useBodyStore } from "@/lib/store/useBodyStore";
import { useSettingsStore } from "@/lib/store/useSettingsStore";
import { usePrepStore, PrepSession } from "@/lib/store/usePrepStore";
import { getTelegramUser, isTelegramWebApp } from "@/lib/tma/telegram";
import { callTelegramServerless } from "@/lib/tma/sync";
import { generateFullProgram, DEFAULT_EXERCISES } from "@/lib/smt/generator";
import { ExerciseDefinition } from "@/types/smt";
import { AppSettings, BodyMeasurement } from "@/types/body";

const TIMEOUT_MS = 1200;

export interface CompactSyncPayload {
  v: number;
  updatedAt: number;
  telegramId: string;
  oneRepMaxes: Record<string, number>;
  weightStep: number;
  completed: Array<{
    n: number;
    cAt?: string;
    sAt?: string;
    dur?: number;
    ton?: number;
    pow?: number;
    notes?: string;
    sets: Array<{
      sId: string;
      eId: string;
      num: number;
      w?: number;
      r?: number;
    }>;
  }>;
  measurements?: BodyMeasurement[];
  settings?: Partial<AppSettings>;
  prep?: PrepSession[];
}

export interface CloudSyncResult {
  success: boolean;
  message: string;
  updatedStores: string[];
  workoutsCount?: number;
}

type TelegramCloudStorageApi = NonNullable<
  NonNullable<NonNullable<Window["Telegram"]>["WebApp"]>["CloudStorage"]
>;

export function isCloudStorageAvailable(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean(window.Telegram?.WebApp?.CloudStorage);
}

function getCloudInstance(): TelegramCloudStorageApi | null {
  if (typeof window === "undefined") return null;
  return window.Telegram?.WebApp?.CloudStorage ?? null;
}

export function getActiveTelegramId(): string | null {
  if (typeof window === "undefined") return null;
  const tgUser = getTelegramUser();
  if (tgUser?.id) return String(tgUser.id);
  const linked = useSettingsStore.getState().linkedTelegramUser?.id;
  if (linked) return String(linked);
  try {
    const cached = localStorage.getItem("smt_tg_user_id");
    if (cached) return cached;
  } catch {}
  return null;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs = TIMEOUT_MS, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallback);
      }
    }, timeoutMs);

    promise.then(
      (val) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(val);
        }
      },
      () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(fallback);
        }
      }
    );
  });
}

export function buildCompactPayload(): CompactSyncPayload {
  const telegramId = getActiveTelegramId() || "anonymous";
  const workoutState = useWorkoutStore.getState();
  const settingsState = useSettingsStore.getState();
  const bodyState = useBodyStore.getState();
  const prepState = usePrepStore.getState();

  const oneRepMaxes: Record<string, number> = {};
  const exercises =
    workoutState.exercises && workoutState.exercises.length > 0
      ? workoutState.exercises
      : DEFAULT_EXERCISES;

  for (const ex of exercises) {
    if (ex.id && ex.oneRepMax) {
      oneRepMaxes[ex.id] = ex.oneRepMax;
    }
  }

  const completedList: CompactSyncPayload["completed"] = [];
  const workouts = workoutState.workouts || [];

  for (const w of workouts) {
    if (w.status === "completed" || Boolean(w.completedAt)) {
      const sets: CompactSyncPayload["completed"][0]["sets"] = [];
      if (Array.isArray(w.supersets)) {
        for (const ss of w.supersets) {
          if (Array.isArray(ss.exercises)) {
            for (const ex of ss.exercises) {
              if (Array.isArray(ex.sets)) {
                for (const s of ex.sets) {
                  if (
                    s.completed ||
                    s.actualWeight !== undefined ||
                    s.actualReps !== undefined
                  ) {
                    sets.push({
                      sId: ss.id,
                      eId: ex.exerciseId,
                      num: s.setNumber,
                      w: s.actualWeight,
                      r: s.actualReps,
                    });
                  }
                }
              }
            }
          }
        }
      }

      completedList.push({
        n: w.workoutNumber,
        cAt: w.completedAt,
        sAt: w.startedAt,
        dur: w.durationSeconds,
        ton: w.tonnageKg,
        pow: w.powerKgPerMin,
        notes: w.notes,
        sets,
      });
    }
  }

  return {
    v: 2,
    updatedAt: Date.now(),
    telegramId,
    oneRepMaxes,
    weightStep: settingsState.weightIncrementKg || 2.5,
    completed: completedList,
    measurements: bodyState.measurements || [],
    settings: {
      soundEnabled: settingsState.soundEnabled,
      hapticsEnabled: settingsState.hapticsEnabled,
      keepScreenAwake: settingsState.keepScreenAwake,
      weightIncrementKg: settingsState.weightIncrementKg,
      language: settingsState.language,
      linkedTelegramUser: settingsState.linkedTelegramUser,
      coachTelegramUsername: settingsState.coachTelegramUsername,
    },
    prep: prepState.sessions || [],
  };
}

/**
 * Inflates a compact payload into Zustand stores & persists to real localStorage keys
 */
export function applyCompactPayload(payload: CompactSyncPayload): void {
  if (!payload || !payload.oneRepMaxes) return;

  const currentExercises = useWorkoutStore.getState().exercises;
  const baseExercises: ExerciseDefinition[] =
    currentExercises && currentExercises.length > 0 ? currentExercises : DEFAULT_EXERCISES;

  const updatedExercises = baseExercises.map((ex) => {
    if (payload.oneRepMaxes[ex.id]) {
      return { ...ex, oneRepMax: payload.oneRepMaxes[ex.id] };
    }
    return ex;
  });

  const fullWorkouts = generateFullProgram(updatedExercises, payload.weightStep || 2.5);

  if (Array.isArray(payload.completed)) {
    for (const comp of payload.completed) {
      const targetWorkout = fullWorkouts.find((w) => w.workoutNumber === comp.n);
      if (targetWorkout) {
        targetWorkout.status = "completed";
        targetWorkout.completedAt = comp.cAt;
        targetWorkout.startedAt = comp.sAt;
        targetWorkout.durationSeconds = comp.dur;
        targetWorkout.tonnageKg = comp.ton;
        targetWorkout.powerKgPerMin = comp.pow;
        targetWorkout.notes = comp.notes;

        if (Array.isArray(comp.sets)) {
          for (const s of comp.sets) {
            const ss = targetWorkout.supersets.find((item) => item.id === s.sId);
            if (ss && Array.isArray(ss.exercises)) {
              const ex = ss.exercises.find((item) => item.exerciseId === s.eId);
              if (ex && Array.isArray(ex.sets)) {
                const targetSet = ex.sets.find((item) => item.setNumber === s.num);
                if (targetSet) {
                  targetSet.completed = true;
                  if (s.w !== undefined) targetSet.actualWeight = s.w;
                  if (s.r !== undefined) targetSet.actualReps = s.r;
                }
              }
            }
          }
        }
      }
    }
  }

  useWorkoutStore.setState({
    exercises: updatedExercises,
    workouts: fullWorkouts,
    hasHydrated: true,
  });

  if (Array.isArray(payload.measurements) && payload.measurements.length > 0) {
    useBodyStore.getState().setMeasurements(payload.measurements);
  }

  if (payload.settings) {
    const curSettings = useSettingsStore.getState();
    useSettingsStore.setState({
      ...curSettings,
      ...payload.settings,
    });
  }

  if (Array.isArray(payload.prep) && payload.prep.length > 0) {
    usePrepStore.setState({ sessions: payload.prep });
  }
}

export async function saveToTelegramCloud(payload: CompactSyncPayload): Promise<boolean> {
  const cloud = getCloudInstance();
  if (!cloud) return false;

  const json = JSON.stringify(payload);
  if (json.length > 4096) {
    // Store minimal summary without detailed sets inside TG CloudStorage if >4KB
    // Full lossless state lives in tgcloud SQLite `user_states`!
    const trimmed = JSON.stringify({
      ...payload,
      measurements: (payload.measurements || []).slice(0, 5),
      completed: payload.completed.map((c) => ({ ...c, sets: [] })),
    });
    if (trimmed.length > 4096) return false;
    return withTimeout(
      new Promise<boolean>((resolve) => {
        try {
          cloud.setItem("smt_compact_v3", trimmed, (error, success) => {
            resolve(!error && Boolean(success));
          });
        } catch {
          resolve(false);
        }
      }),
      TIMEOUT_MS,
      false
    );
  }

  const p = new Promise<boolean>((resolve) => {
    try {
      cloud.setItem("smt_compact_v3", json, (error, success) => {
        resolve(!error && Boolean(success));
      });
    } catch {
      resolve(false);
    }
  });

  return withTimeout(p, TIMEOUT_MS, false);
}

export async function getFromTelegramCloud(): Promise<CompactSyncPayload | null> {
  const cloud = getCloudInstance();
  if (!cloud) return null;

  const keysPromise = new Promise<string[]>((resolve) => {
    try {
      cloud.getKeys((error, keys) => {
        if (error || !Array.isArray(keys)) resolve([]);
        else resolve(keys);
      });
    } catch {
      resolve([]);
    }
  });

  const availableKeys = await withTimeout(keysPromise, 800, []);
  if (!availableKeys.includes("smt_compact_v3")) {
    return null;
  }

  const getPromise = new Promise<string | null>((resolve) => {
    try {
      cloud.getItem("smt_compact_v3", (error, value) => {
        if (error || !value) resolve(null);
        else resolve(value);
      });
    } catch {
      resolve(null);
    }
  });

  const rawJson = await withTimeout(getPromise, TIMEOUT_MS, null);
  if (!rawJson) return null;

  try {
    return JSON.parse(rawJson);
  } catch {
    return null;
  }
}

export async function saveToCloudStorage(key: string, value: string): Promise<boolean> {
  try {
    localStorage.setItem(key, value);
  } catch {}
  return saveToTelegramCloud(buildCompactPayload());
}

export async function getFromCloudStorage(key?: string): Promise<string | null> {
  const payload = await getFromTelegramCloud();
  if (payload) return JSON.stringify(payload);
  if (key && typeof window !== "undefined") {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Full Cloud Sync backed by `tgcloud` SQLite + Telegram CloudStorage fallback.
 * Strictly honors "Athlete's local data is primary":
 * Only hydrates empty local storage from server; whenever local has data, athlete overwrites server.
 */
export async function syncAllStoresWithCloud(options?: {
  forceUpload?: boolean;
}): Promise<CloudSyncResult> {
  if (typeof window === "undefined") {
    return { success: false, message: "SSR", updatedStores: [] };
  }

  try {
    const localPayload = buildCompactPayload();
    const localCount = localPayload.completed.length;
    const updatedStores: string[] = [];

    if (isCloudStorageAvailable()) {
      if (localCount === 0) {
        const tgCloudPayload = await getFromTelegramCloud();
        if (tgCloudPayload && tgCloudPayload.completed?.length > 0 && !useSettingsStore.getState().localResetAt) {
          applyCompactPayload(tgCloudPayload);
          updatedStores.push("smt_workouts_v2", "smt_body_v2", "smt_settings_v1");
        }
      } else {
        void saveToTelegramCloud(localPayload);
      }
    }

    if (!isTelegramWebApp()) {
      return {
        success: true,
        message: "Локальні дані збережені (відкрийте у Telegram для хмарної синхронізації)",
        updatedStores,
        workoutsCount: localCount,
      };
    }

    const { reconcileAthleteData } = await import("@/lib/tma/reconcile");
    const reconcileRes = await reconcileAthleteData({
      force: Boolean(options?.forceUpload),
      trigger: options?.forceUpload ? "manual" : "cloud_sync",
    });

    const finalCount = useWorkoutStore
      .getState()
      .workouts.filter((w) => w.status === "completed").length;

    if (reconcileRes.hydratedFromServer) {
      updatedStores.push("smt_workouts_v2", "smt_body_v2");
    }

    return {
      success: reconcileRes.ok,
      message: reconcileRes.summaryMessage,
      updatedStores,
      workoutsCount: finalCount,
    };
  } catch (err: unknown) {
    return {
      success: false,
      message: err instanceof Error ? err.message : "Помилка синхронізації",
      updatedStores: [],
    };
  }
}

let isInitialized = false;
let autoSyncTimer: ReturnType<typeof setTimeout> | null = null;

export function initCloudSync(): void {
  if (typeof window === "undefined" || isInitialized) return;
  isInitialized = true;

  const triggerAutoPush = () => {
    if (autoSyncTimer) clearTimeout(autoSyncTimer);
    autoSyncTimer = setTimeout(() => {
      const telegramId = getActiveTelegramId();
      if (!telegramId || telegramId === "anonymous") return;

      const payload = buildCompactPayload();
      if (isCloudStorageAvailable()) {
        void saveToTelegramCloud(payload);
      }

      if (isTelegramWebApp()) {
        void callTelegramServerless(
          "reconcileAthleteState",
          {
            action: "push_reconcile",
            userState: payload,
          },
          { silentErrorReport: true }
        ).catch(() => {});
      }
    }, 1800);
  };

  useWorkoutStore.subscribe(triggerAutoPush);
  useBodyStore.subscribe(triggerAutoPush);
  useSettingsStore.subscribe(triggerAutoPush);
  usePrepStore.subscribe(triggerAutoPush);
}

const TRANSFER_META_KEY = "smt_tr_meta";
const TRANSFER_CHUNK_PREFIX = "smt_tr_";
const CHUNK_BYTE_LIMIT = 3500;

interface CompactTransferV3 {
  v: 3;
  updatedAt: number;
  telegramId: string;
  oneRepMaxes: Record<string, number>;
  weightStep: number;
  dict: Array<[string, string]>;
  completed: Array<{
    n: number;
    cAt?: string;
    sAt?: string;
    dur?: number;
    ton?: number;
    pow?: number;
    notes?: string;
    s: Array<[number, number, number | null, number | null]>;
  }>;
  measurements?: BodyMeasurement[];
  settings?: Partial<AppSettings>;
}

function splitIntoUtf8Chunks(input: string, maxBytes = CHUNK_BYTE_LIMIT): string[] {
  const encoder = typeof TextEncoder !== "undefined" ? new TextEncoder() : null;
  if (!encoder) {
    const chunks: string[] = [];
    for (let i = 0; i < input.length; i += 2000) {
      chunks.push(input.slice(i, i + 2000));
    }
    return chunks;
  }

  const chunks: string[] = [];
  let current = "";
  let currentBytes = 0;

  for (const ch of input) {
    const chBytes = encoder.encode(ch).length;
    if (currentBytes + chBytes > maxBytes && current.length > 0) {
      chunks.push(current);
      current = ch;
      currentBytes = chBytes;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }
  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks;
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function cloudSet(
  cloud: TelegramCloudStorageApi,
  key: string,
  value: string,
  timeoutMs = 4500
): Promise<boolean> {
  return withTimeout(
    new Promise<boolean>((resolve) => {
      try {
        cloud.setItem(key, value, (error, success) => {
          resolve(!error && Boolean(success));
        });
      } catch {
        resolve(false);
      }
    }),
    timeoutMs,
    false
  );
}

async function cloudSetWithRetry(
  cloud: TelegramCloudStorageApi,
  key: string,
  value: string
): Promise<boolean> {
  const first = await cloudSet(cloud, key, value, 4500);
  if (first) return true;
  await sleepMs(600);
  return cloudSet(cloud, key, value, 4500);
}

function cloudGetItems(
  cloud: TelegramCloudStorageApi,
  keys: string[]
): Promise<Record<string, string>> {
  return withTimeout(
    new Promise<Record<string, string>>((resolve) => {
      try {
        cloud.getItems(keys, (error, values) => {
          resolve(!error && values ? values : {});
        });
      } catch {
        resolve({});
      }
    }),
    2500,
    {}
  );
}

function cloudRemove(cloud: TelegramCloudStorageApi, key: string): Promise<boolean> {
  return withTimeout(
    new Promise<boolean>((resolve) => {
      try {
        cloud.removeItem(key, (error, success) => {
          resolve(!error && Boolean(success));
        });
      } catch {
        resolve(false);
      }
    }),
    1500,
    false
  );
}

export async function saveChunkedTransferToTelegramCloud(
  trigger = "auto"
): Promise<{
  ok: boolean;
  workoutsCount: number;
  chunks: number;
  reason?: string;
  host?: string;
}> {
  const host = typeof window !== "undefined" ? window.location.host : "";
  const cloud = getCloudInstance();
  const payload = buildCompactPayload();
  const workoutsCount = payload.completed.length;
  if (!cloud) {
    return { ok: false, workoutsCount, chunks: 0, reason: "cloud_storage_unavailable", host };
  }
  if (workoutsCount === 0) {
    return { ok: false, workoutsCount, chunks: 0, reason: "no_completed_workouts", host };
  }

  // Dictionary-encode (sId, eId) pairs so 17+ workouts fit into 2-3 chunks (<10 KB)
  const dict: Array<[string, string]> = [];
  const dictIndex = new Map<string, number>();
  const compactCompleted: CompactTransferV3["completed"] = payload.completed.map((w) => ({
    n: w.n,
    cAt: w.cAt,
    sAt: w.sAt,
    dur: w.dur,
    ton: w.ton,
    pow: w.pow,
    notes: w.notes,
    s: w.sets.map((st) => {
      const k = `${st.sId}|${st.eId}`;
      let idx = dictIndex.get(k);
      if (idx === undefined) {
        idx = dict.length;
        dictIndex.set(k, idx);
        dict.push([st.sId, st.eId]);
      }
      return [idx, st.num, st.w ?? null, st.r ?? null];
    }),
  }));

  const v3Payload: CompactTransferV3 = {
    v: 3,
    updatedAt: payload.updatedAt,
    telegramId: payload.telegramId,
    oneRepMaxes: payload.oneRepMaxes,
    weightStep: payload.weightStep,
    dict,
    completed: compactCompleted,
    measurements: payload.measurements,
    settings: payload.settings,
  };

  const raw = JSON.stringify(v3Payload);
  const chunks = splitIntoUtf8Chunks(raw, CHUNK_BYTE_LIMIT);

  for (let i = 0; i < chunks.length; i++) {
    const saved = await cloudSetWithRetry(cloud, `${TRANSFER_CHUNK_PREFIX}${i}`, chunks[i]);
    if (!saved) {
      return { ok: false, workoutsCount, chunks: i, reason: `chunk_${i}_write_failed`, host };
    }
    if (i < chunks.length - 1) {
      await sleepMs(180);
    }
  }

  await sleepMs(180);
  const metaSaved = await cloudSetWithRetry(
    cloud,
    TRANSFER_META_KEY,
    JSON.stringify({
      count: chunks.length,
      workoutsCount,
      ts: Date.now(),
      host,
      trigger,
    })
  );

  return {
    ok: metaSaved,
    workoutsCount,
    chunks: chunks.length,
    reason: metaSaved ? undefined : "meta_write_failed",
    host,
  };
}

export async function restoreChunkedTransferFromTelegramCloud(): Promise<{
  restored: boolean;
  workoutsCount: number;
  localCount: number;
  sourceHost?: string;
  trigger?: string;
  reason?: string;
}> {
  const localCount = useWorkoutStore
    .getState()
    .workouts.filter((w) => w.status === "completed").length;
  const cloud = getCloudInstance();
  if (!cloud) {
    return { restored: false, workoutsCount: 0, localCount, reason: "cloud_storage_unavailable" };
  }

  const metaWrap = await cloudGetItems(cloud, [TRANSFER_META_KEY]);
  const metaRaw = metaWrap[TRANSFER_META_KEY];
  if (!metaRaw) {
    return { restored: false, workoutsCount: 0, localCount, reason: "no_meta" };
  }

  let meta: { count?: number; workoutsCount?: number; host?: string; trigger?: string } | null = null;
  try {
    meta = JSON.parse(metaRaw) as {
      count?: number;
      workoutsCount?: number;
      host?: string;
      trigger?: string;
    };
  } catch {
    return { restored: false, workoutsCount: 0, localCount, reason: "meta_parse_error" };
  }

  const count = Number(meta?.count || 0);
  if (!Number.isFinite(count) || count <= 0 || count > 100) {
    return {
      restored: false,
      workoutsCount: 0,
      localCount,
      sourceHost: meta?.host,
      trigger: meta?.trigger,
      reason: "invalid_chunk_count",
    };
  }

  const chunkKeys = Array.from({ length: count }, (_, i) => `${TRANSFER_CHUNK_PREFIX}${i}`);
  const items = await cloudGetItems(cloud, chunkKeys);
  const joined = chunkKeys.map((k) => items[k] || "").join("");
  if (!joined) {
    return {
      restored: false,
      workoutsCount: Number(meta?.workoutsCount || 0),
      localCount,
      sourceHost: meta?.host,
      trigger: meta?.trigger,
      reason: "missing_chunks",
    };
  }

  try {
    const rawParsed = JSON.parse(joined) as CompactSyncPayload | CompactTransferV3;
    let expanded: CompactSyncPayload;
    if (rawParsed.v === 3 && "dict" in rawParsed && Array.isArray(rawParsed.dict)) {
      const dict = rawParsed.dict;
      expanded = {
        v: 2,
        updatedAt: rawParsed.updatedAt,
        telegramId: rawParsed.telegramId,
        oneRepMaxes: rawParsed.oneRepMaxes,
        weightStep: rawParsed.weightStep,
        completed: (rawParsed.completed || []).map((w) => ({
          n: w.n,
          cAt: w.cAt,
          sAt: w.sAt,
          dur: w.dur,
          ton: w.ton,
          pow: w.pow,
          notes: w.notes,
          sets: (w.s || []).map((tuple) => {
            const pair = dict[tuple[0]] || ["", ""];
            return {
              sId: pair[0],
              eId: pair[1],
              num: tuple[1],
              w: tuple[2] ?? undefined,
              r: tuple[3] ?? undefined,
            };
          }),
        })),
        measurements: rawParsed.measurements,
        settings: rawParsed.settings,
      };
    } else {
      expanded = rawParsed as CompactSyncPayload;
    }

    const cloudCount = Array.isArray(expanded?.completed) ? expanded.completed.length : 0;

    if (cloudCount >= localCount && cloudCount > 0) {
      applyCompactPayload(expanded);
      await Promise.all([
        cloudRemove(cloud, TRANSFER_META_KEY),
        ...chunkKeys.map((k) => cloudRemove(cloud, k)),
      ]);
      return {
        restored: true,
        workoutsCount: cloudCount,
        localCount,
        sourceHost: meta?.host,
        trigger: meta?.trigger,
      };
    }

    return {
      restored: false,
      workoutsCount: cloudCount,
      localCount,
      sourceHost: meta?.host,
      trigger: meta?.trigger,
      reason: "local_has_more_workouts",
    };
  } catch {
    return {
      restored: false,
      workoutsCount: Number(meta?.workoutsCount || 0),
      localCount,
      sourceHost: meta?.host,
      trigger: meta?.trigger,
      reason: "payload_parse_error",
    };
  }
}
