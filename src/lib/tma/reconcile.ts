import { create } from "zustand";
import { WorkoutSession, WorkoutRecommendation } from "@/types/smt";
import { BodyMeasurement } from "@/types/body";
import { calculateAthleticScore } from "@/lib/scoring/athleticScore";
import { useWorkoutStore } from "@/lib/store/useWorkoutStore";
import { useBodyStore } from "@/lib/store/useBodyStore";
import { useSettingsStore } from "@/lib/store/useSettingsStore";
import {
  buildCompactPayload,
  applyCompactPayload,
  saveToTelegramCloud,
  CompactSyncPayload,
} from "@/lib/tma/cloudStorage";
import {
  callTelegramServerless,
  flushOfflineQueue,
  getOfflineQueue,
  markWorkoutSynced,
  buildWorkoutSyncCacheKey,
  buildWorkoutSyncSignature,
  SyncWorkoutExerciseItem,
} from "@/lib/tma/sync";
import {
  ensureTelegramSdkReady,
  getTelegramInitData,
  getTelegramUser,
  isTelegramWebApp,
  ServerlessTransportError,
} from "@/lib/tma/telegram";
import { flushPendingErrors, reportError } from "@/lib/errors/errorService";

export type SyncHealthStatus =
  | "idle"
  | "syncing"
  | "synced"
  | "offline"
  | "auth_required"
  | "error";

interface SyncStatusState {
  status: SyncHealthStatus;
  lastSyncedAt: number | null;
  reconciledWorkoutsCount: number;
  reconciledMeasurementsCount: number;
  pendingQueueCount: number;
  lastMessage: string | null;
  lastError: string | null;
  setSyncStatus: (patch: Partial<SyncStatusState>) => void;
}

export const useSyncStatusStore = create<SyncStatusState>((set) => ({
  status: "idle",
  lastSyncedAt: null,
  reconciledWorkoutsCount: 0,
  reconciledMeasurementsCount: 0,
  pendingQueueCount: 0,
  lastMessage: null,
  lastError: null,
  setSyncStatus: (patch) => set((state) => ({ ...state, ...patch })),
}));

export interface ReconcileResult {
  ok: boolean;
  reconciledWorkouts: number;
  reconciledMeasurements: number;
  hydratedFromServer: boolean;
  recommendationsCount: number;
  summaryMessage: string;
}

interface ServerWorkoutLogRecord {
  id?: number;
  workoutNumber: number;
  microcycle: number;
  durationSeconds: number;
  tonnageKg: number;
  powerKgPerMin: number;
  athleticScore: number;
  notes?: string;
  exercises?: SyncWorkoutExerciseItem[];
  completedAt?: string;
}

interface ServerMeasurementRecord extends BodyMeasurement {
  serverId?: number;
  updatedAtMs?: number;
}

interface ReconcilePullResponse {
  ok?: boolean;
  trainee?: {
    telegramId: number;
    username: string;
    firstName: string;
    currentMicrocycle: number;
    currentWorkout: number;
    totalWorkouts: number;
    weightKg: number;
    athleticScore: number;
    status: string;
  } | null;
  workouts?: ServerWorkoutLogRecord[];
  measurements?: ServerMeasurementRecord[];
  userState?: CompactSyncPayload | null;
  userStateUpdatedAtMs?: number;
  recommendations?: WorkoutRecommendation[];
  notificationSettings?: {
    enabled: boolean;
    timeMode: "auto" | "manual";
    preferredTime: string;
    averageWorkoutTime: string;
  };
  syncedWorkoutsCount?: number;
  syncedMeasurementsCount?: number;
}

function serializeExercisesForServer(w: WorkoutSession): SyncWorkoutExerciseItem[] {
  return w.supersets.flatMap((ss) =>
    ss.exercises.map((ex) => {
      const completedSets = ex.sets.filter((s) => s.completed);
      const refSet = completedSets[0] || ex.sets[0];
      return {
        exerciseId: ex.exerciseId,
        name: ex.name,
        weight: refSet?.actualWeight ?? refSet?.targetWeight ?? 0,
        reps: refSet?.actualReps ?? refSet?.targetReps ?? 10,
        setsCount: completedSets.length || ex.sets.length,
        supersetLabel: ss.label,
        sets: ex.sets.map((s) => ({
          setNumber: s.setNumber,
          targetWeight: s.targetWeight,
          targetReps: s.targetReps,
          actualWeight: s.actualWeight ?? s.targetWeight,
          actualReps: s.actualReps ?? s.targetReps,
          completed: Boolean(s.completed),
        })),
      };
    })
  );
}

function buildExercisesSignature(list: SyncWorkoutExerciseItem[]): string {
  if (!Array.isArray(list) || list.length === 0) return "[]";
  return list
    .map((ex) => {
      const setsSig = Array.isArray(ex.sets)
        ? ex.sets
            .map(
              (s) =>
                `${s.setNumber}:${s.actualWeight ?? ex.weight ?? 0}x${s.actualReps ?? ex.reps ?? 0}:${s.completed ? 1 : 0}`
            )
            .join(",")
        : "";
      return `${ex.exerciseId || ex.name || ""}:${Number(ex.weight || 0)}x${Number(ex.reps || 0)}:${Number(ex.setsCount || 0)}:${setsSig}`;
    })
    .join("|");
}

function workoutsDiffer(
  localW: WorkoutSession,
  localExercises: SyncWorkoutExerciseItem[],
  localScore: number,
  serverLog: ServerWorkoutLogRecord | undefined
): boolean {
  if (!serverLog) return true;
  if (Math.round(localW.tonnageKg || 0) !== Math.round(Number(serverLog.tonnageKg) || 0)) {
    return true;
  }
  const localDur = Math.round(localW.durationSeconds || 0);
  const serverDur = Math.round(Number(serverLog.durationSeconds) || 0);
  if (localDur > 0 && Math.abs(localDur - serverDur) > 5) {
    return true;
  }
  if (Math.round(localW.powerKgPerMin || 0) !== Math.round(Number(serverLog.powerKgPerMin) || 0)) {
    return true;
  }
  if (Math.round(localScore) !== Math.round(Number(serverLog.athleticScore) || 0)) {
    return true;
  }
  if (String(localW.notes || "").trim() !== String(serverLog.notes || "").trim()) {
    return true;
  }
  const serverExercises = Array.isArray(serverLog.exercises) ? serverLog.exercises : [];
  if (localExercises.length > 0 && serverExercises.length === 0) {
    return true;
  }
  if (localExercises.length > 0 && serverExercises.length > 0) {
    const localExSig = buildExercisesSignature(localExercises);
    const serverExSig = buildExercisesSignature(serverExercises);
    if (localExSig !== serverExSig) return true;
  }
  return false;
}

function measurementsDiffer(
  localM: BodyMeasurement,
  serverList: ServerMeasurementRecord[]
): boolean {
  const match = serverList.find(
    (s) =>
      (s.id && s.id === localM.id) ||
      (s.date &&
        localM.date &&
        s.date.slice(0, 10) === localM.date.slice(0, 10) &&
        Math.abs(Number(s.weightKg) - Number(localM.weightKg)) < 0.05)
  );
  if (!match) return true;

  if (Math.abs(Number(match.weightKg) - Number(localM.weightKg)) > 0.05) return true;
  if ((match.waistCm ?? undefined) !== (localM.waistCm ?? undefined)) return true;
  if ((match.chestCm ?? undefined) !== (localM.chestCm ?? undefined)) return true;
  if ((match.bicepsCm ?? undefined) !== (localM.bicepsCm ?? undefined)) return true;
  if ((match.thighCm ?? undefined) !== (localM.thighCm ?? undefined)) return true;
  if ((match.hipsCm ?? undefined) !== (localM.hipsCm ?? undefined)) return true;
  if (String(match.notes || "").trim() !== String(localM.notes || "").trim()) return true;
  return false;
}

let inFlightReconcile: Promise<ReconcileResult> | null = null;
let lastCompletedRunAt = 0;

export async function reconcileAthleteData(options?: {
  force?: boolean;
  trigger?: string;
  transferMeta?: {
    workoutsCount: number;
    sourceHost?: string;
    trigger?: string;
  };
}): Promise<ReconcileResult> {
  if (typeof window === "undefined") {
    return {
      ok: false,
      reconciledWorkouts: 0,
      reconciledMeasurements: 0,
      hydratedFromServer: false,
      recommendationsCount: 0,
      summaryMessage: "SSR",
    };
  }

  if (options?.force) {
    lastCompletedRunAt = 0;
  }
  if (!options?.force && inFlightReconcile) return inFlightReconcile;
  if (!options?.force && Date.now() - lastCompletedRunAt < 8000) {
    const queueCount = getOfflineQueue().length;
    return {
      ok: true,
      reconciledWorkouts: 0,
      reconciledMeasurements: 0,
      hydratedFromServer: false,
      recommendationsCount: 0,
      summaryMessage: queueCount > 0 ? `У черзі: ${queueCount}` : "Дані актуальні",
    };
  }

  const run = async (): Promise<ReconcileResult> => {
    const syncStore = useSyncStatusStore.getState();

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      syncStore.setSyncStatus({
        status: "offline",
        pendingQueueCount: getOfflineQueue().length,
        lastMessage: "Офлайн-режим",
      });
      return {
        ok: false,
        reconciledWorkouts: 0,
        reconciledMeasurements: 0,
        hydratedFromServer: false,
        recommendationsCount: 0,
        summaryMessage: "Офлайн — синхронізується при появі мережі",
      };
    }

    await ensureTelegramSdkReady();
    const hasTmaAuth = Boolean(
      window.Telegram?.WebApp?.Serverless?.call || getTelegramInitData() || isTelegramWebApp()
    );

    if (!hasTmaAuth) {
      const authMsg = "Відкрийте через Telegram-бот для синхронізації з тренером";
      syncStore.setSyncStatus({
        status: "auth_required",
        pendingQueueCount: getOfflineQueue().length,
        lastMessage: authMsg,
        lastError: null,
      });
      return {
        ok: false,
        reconciledWorkouts: 0,
        reconciledMeasurements: 0,
        hydratedFromServer: false,
        recommendationsCount: 0,
        summaryMessage: authMsg,
      };
    }

    syncStore.setSyncStatus({ status: "syncing", lastError: null });

    try {
      await flushOfflineQueue();
      void flushPendingErrors();

      let serverSnapshot: ReconcilePullResponse;
      try {
        serverSnapshot = await callTelegramServerless<ReconcilePullResponse>(
          "reconcileAthleteState",
          { action: "pull" },
          { timeoutMs: 15000, silentErrorReport: true }
        );
      } catch (pullErr: unknown) {
        const isTransient =
          pullErr instanceof ServerlessTransportError &&
          (pullErr.code === "TIMEOUT" || pullErr.code === "NETWORK_ERROR");
        if (!isTransient || (typeof navigator !== "undefined" && !navigator.onLine)) {
          throw pullErr;
        }
        await new Promise((r) => setTimeout(r, 800));
        serverSnapshot = await callTelegramServerless<ReconcilePullResponse>(
          "reconcileAthleteState",
          { action: "pull" },
          { timeoutMs: 18000, silentErrorReport: true }
        );
      }

      const serverWorkouts = Array.isArray(serverSnapshot?.workouts)
        ? serverSnapshot.workouts
        : [];
      const serverMeasurements = Array.isArray(serverSnapshot?.measurements)
        ? serverSnapshot.measurements
        : [];
      const serverRecs = Array.isArray(serverSnapshot?.recommendations)
        ? serverSnapshot.recommendations
        : [];

      try {
        const { useRecommendationStore } = await import("@/lib/store/useRecommendationStore");
        useRecommendationStore.getState().setRecommendations(serverRecs);
      } catch {}

      if (serverSnapshot?.notificationSettings) {
        const ns = serverSnapshot.notificationSettings;
        const currentSettings = useSettingsStore.getState();
        currentSettings.setNotificationsEnabled(Boolean(ns.enabled));
        currentSettings.setNotificationTimeMode(ns.timeMode === "manual" ? "manual" : "auto");
        if (ns.preferredTime) {
          currentSettings.setNotificationTime(ns.preferredTime);
        }
      }

      const workoutState = useWorkoutStore.getState();
      const bodyState = useBodyStore.getState();
      const settingsState = useSettingsStore.getState();

      const localCompleted = (workoutState.workouts || []).filter(
        (w) => w.status === "completed"
      );

      let hydratedFromServer = false;
      const localResetAt = settingsState.localResetAt || 0;
      const serverStateUpdatedAt = Number(serverSnapshot?.userStateUpdatedAtMs || 0);
      const serverCompletedCount =
        serverSnapshot?.userState?.completed?.length || serverWorkouts.length;

      if (
        localCompleted.length === 0 &&
        serverCompletedCount > 0 &&
        (!localResetAt || serverStateUpdatedAt > localResetAt)
      ) {
        if (serverSnapshot?.userState?.completed && serverSnapshot.userState.completed.length > 0) {
          applyCompactPayload(serverSnapshot.userState);
          hydratedFromServer = true;
        } else if (serverWorkouts.length > 0) {
          useWorkoutStore.getState().hydrateFromServerLogs(serverWorkouts);
          hydratedFromServer = true;
        }
        if (bodyState.measurements.length === 0 && serverMeasurements.length > 0) {
          useBodyStore.getState().setMeasurements(serverMeasurements);
          hydratedFromServer = true;
        }
      }

      try {
        const { useRecommendationStore } = await import("@/lib/store/useRecommendationStore");
        const activeRecs = useRecommendationStore.getState().recommendations;
        if (activeRecs.length > 0) {
          const appliedIds = useWorkoutStore.getState().applyCoachRecommendations(activeRecs);
          if (appliedIds.length > 0) {
            void callTelegramServerless(
              "reconcileAthleteState",
              {
                action: "push_reconcile",
                markRecommendationAppliedIds: appliedIds,
              },
              { silentErrorReport: true }
            ).catch(() => {});
          }
        }
      } catch {}

      const currentWorkouts = useWorkoutStore.getState().workouts || [];
      const currentCompleted = currentWorkouts.filter((w) => w.status === "completed");
      const currentMeasurements = useBodyStore.getState().measurements || [];
      const tgUser = getTelegramUser();
      const athleteWeight =
        currentMeasurements[0]?.weightKg || serverSnapshot?.trainee?.weightKg || 80;

      interface OutboundWorkoutDiff {
        workoutNumber: number;
        microcycle: number;
        durationSeconds: number;
        tonnageKg: number;
        powerKgPerMin: number;
        athleticScore: number;
        exercises: SyncWorkoutExerciseItem[];
        notes: string;
        completedAt: string;
        weightKg: number;
        name: string;
        username: string;
      }

      const workoutsToSync: OutboundWorkoutDiff[] = [];
      const cacheUpdates: Array<{ key: string; sig: string }> = [];

      for (const w of currentCompleted) {
        const matchingServerLog = serverWorkouts.find(
          (sw) =>
            Number(sw.workoutNumber) === Number(w.workoutNumber) &&
            Number(sw.microcycle) === Number(w.microcycle)
        );
        const exercisesPayload = serializeExercisesForServer(w);
        const scoreRes = calculateAthleticScore({
          tonnageKg: w.tonnageKg || 0,
          durationSeconds: w.durationSeconds || 0,
          bodyWeightKg: athleteWeight,
          gender: settingsState.gender || "male",
          age: settingsState.userAge || 28,
          workout: w,
        });

        const completedSetsCount = w.supersets.reduce(
          (sum, ss) =>
            sum +
            ss.exercises.reduce(
              (sSum, ex) => sSum + ex.sets.filter((s) => s.completed).length,
              0
            ),
          0
        );

        const diffFound = workoutsDiffer(
          w,
          exercisesPayload,
          scoreRes.score,
          matchingServerLog
        );
        const cacheKey = buildWorkoutSyncCacheKey(
          tgUser?.id || settingsState.linkedTelegramUser?.id,
          w.microcycle,
          w.workoutNumber
        );
        const sig = buildWorkoutSyncSignature({
          tonnageKg: w.tonnageKg,
          durationSeconds: w.durationSeconds,
          notes: w.notes,
          completedSets: completedSetsCount,
        });

        if (diffFound) {
          workoutsToSync.push({
            workoutNumber: w.workoutNumber,
            microcycle: w.microcycle,
            durationSeconds: w.durationSeconds || 0,
            tonnageKg: w.tonnageKg || 0,
            powerKgPerMin: w.powerKgPerMin || 0,
            athleticScore: scoreRes.score,
            exercises: exercisesPayload,
            notes: w.notes || "",
            completedAt: w.completedAt || w.startedAt || new Date().toISOString(),
            weightKg: athleteWeight,
            name: settingsState.traineeName || tgUser?.first_name || "Атлет",
            username:
              settingsState.linkedTelegramUser?.username || tgUser?.username || "",
          });
          cacheUpdates.push({ key: cacheKey, sig });
        } else {
          markWorkoutSynced(cacheKey, sig);
        }
      }

      const measurementsToSync = currentMeasurements.filter((m) =>
        measurementsDiffer(m, serverMeasurements)
      );

      const nextUpcoming =
        currentWorkouts.find((w) => w.status === "in_progress") ||
        currentWorkouts.find((w) => w.status === "upcoming") ||
        currentWorkouts[currentWorkouts.length - 1];

      const effectiveFirstName =
        settingsState.traineeName ||
        settingsState.linkedTelegramUser?.firstName ||
        tgUser?.first_name ||
        "Атлет";
      const effectiveUsername = (
        settingsState.linkedTelegramUser?.username ||
        tgUser?.username ||
        ""
      ).replace(/^@/, "");

      const profileDiff =
        !serverSnapshot?.trainee ||
        (effectiveFirstName &&
          effectiveFirstName !== "Атлет" &&
          serverSnapshot.trainee.firstName !== effectiveFirstName) ||
        (effectiveUsername && serverSnapshot.trainee.username !== effectiveUsername) ||
        Number(serverSnapshot.trainee.currentWorkout) !== Number(nextUpcoming?.workoutNumber || 1) ||
        Math.abs(Number(serverSnapshot.trainee.weightKg || 80) - Number(athleteWeight)) > 0.1;

      const compactState = buildCompactPayload();
      const shouldPushUserState =
        Boolean(options?.force) ||
        workoutsToSync.length > 0 ||
        measurementsToSync.length > 0 ||
        !serverSnapshot?.userState;

      let reconciledWorkouts = 0;
      let reconciledMeasurements = 0;

      if (
        workoutsToSync.length > 0 ||
        measurementsToSync.length > 0 ||
        profileDiff ||
        shouldPushUserState
      ) {
        const CHUNK_SIZE = 3;
        const workoutChunks: OutboundWorkoutDiff[][] = [];
        for (let i = 0; i < workoutsToSync.length; i += CHUNK_SIZE) {
          workoutChunks.push(workoutsToSync.slice(i, i + CHUNK_SIZE));
        }
        if (workoutChunks.length === 0) {
          workoutChunks.push([]);
        }

        const profilePayload = {
          firstName: effectiveFirstName,
          username: effectiveUsername,
          gender: settingsState.gender || "male",
          age: settingsState.userAge || 28,
          currentMicrocycle: nextUpcoming?.microcycle || 1,
          currentWorkout: nextUpcoming?.workoutNumber || 1,
          weightKg: athleteWeight,
        };

        for (let idx = 0; idx < workoutChunks.length; idx++) {
          const isLastChunk = idx === workoutChunks.length - 1;
          const chunkWorkouts = workoutChunks[idx];
          const pushRes = await callTelegramServerless<ReconcilePullResponse>(
            "reconcileAthleteState",
            {
              action: "push_reconcile",
              workoutsToSync: chunkWorkouts,
              measurementsToSync: idx === 0 ? measurementsToSync : [],
              profile: idx === 0 ? profilePayload : undefined,
              userState: isLastChunk && shouldPushUserState ? compactState : undefined,
              transferMeta: isLastChunk ? options?.transferMeta : undefined,
            },
            { silentErrorReport: true }
          );

          reconciledWorkouts += Number(pushRes?.syncedWorkoutsCount ?? chunkWorkouts.length);
          if (idx === 0) {
            reconciledMeasurements = Number(
              pushRes?.syncedMeasurementsCount ?? measurementsToSync.length
            );
          }

          for (const w of chunkWorkouts) {
            const matchedCache = cacheUpdates.find(
              (c) => c.key === buildWorkoutSyncCacheKey(tgUser?.id || settingsState.linkedTelegramUser?.id, w.microcycle, w.workoutNumber)
            );
            if (matchedCache) {
              markWorkoutSynced(matchedCache.key, matchedCache.sig);
            }
          }
        }

        void saveToTelegramCloud(compactState);
      }

      const pendingCount = getOfflineQueue().length;
      const summaryMessage =
        reconciledWorkouts > 0 || reconciledMeasurements > 0
          ? `✅ Синхронізовано з тренером: ${reconciledWorkouts} трен., ${reconciledMeasurements} зам.`
          : hydratedFromServer
          ? `✅ Прогрес відновлено з хмари (${serverWorkouts.length} трен.)`
          : `✅ Дані звірені й актуальні (тренувань: ${currentCompleted.length})`;

      lastCompletedRunAt = Date.now();
      syncStore.setSyncStatus({
        status: "synced",
        lastSyncedAt: lastCompletedRunAt,
        reconciledWorkoutsCount: reconciledWorkouts,
        reconciledMeasurementsCount: reconciledMeasurements,
        pendingQueueCount: pendingCount,
        lastMessage: summaryMessage,
        lastError: null,
      });

      return {
        ok: true,
        reconciledWorkouts,
        reconciledMeasurements,
        hydratedFromServer,
        recommendationsCount: serverRecs.length,
        summaryMessage,
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Помилка звірки даних";
      const trigger = options?.trigger || "unknown";
      const isTransientTransport =
        err instanceof ServerlessTransportError &&
        (err.code === "NETWORK_ERROR" || err.code === "TIMEOUT" || err.code === "OFFLINE");
      const isBackgroundResume = trigger === "visibility" || trigger === "focus";
      const isPageHidden =
        typeof document !== "undefined" && document.visibilityState !== "visible";

      syncStore.setSyncStatus({
        status: "error",
        lastError: msg,
        pendingQueueCount: getOfflineQueue().length,
      });

      if (!(isTransientTransport && (isBackgroundResume || isPageHidden))) {
        void reportError({
          source: "client_sync",
          severity: "error",
          code: "RECONCILE_FAILED",
          message: msg,
          error: err,
          endpoint: "reconcileAthleteState",
          context: { trigger },
        });
      }

      return {
        ok: false,
        reconciledWorkouts: 0,
        reconciledMeasurements: 0,
        hydratedFromServer: false,
        recommendationsCount: 0,
        summaryMessage: `⚠️ ${msg}`,
      };
    } finally {
      inFlightReconcile = null;
    }
  };

  inFlightReconcile = run();
  return inFlightReconcile;
}
