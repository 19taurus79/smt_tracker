import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import {
  ExerciseDefinition,
  WorkoutSession,
  WarmupItem,
  WorkoutRecommendation,
  CoachRecommendedExercise,
  SetRecord,
} from "@/types/smt";
import {
  generateFullProgram,
  DEFAULT_EXERCISES,
  DEFAULT_WARMUP_LIST,
} from "../smt/generator";
import {
  calculateWorkoutTonnage,
  calculateWorkoutPower,
  roundToWeightStep,
  getMicrocycleParams,
  resolveCanonicalExerciseKey,
  computeCarryForwardWeight,
} from "../smt/calculator";
import { getDemoProgram } from "../mock/demoData";
import { soundPlayer } from "../audio/sound";
import { triggerHaptic, setWorkoutActiveMode } from "../tma/telegram";

interface WorkoutState {
  exercises: ExerciseDefinition[];
  workouts: WorkoutSession[];
  activeWorkoutId: string | null;
  viewingWorkoutId: string | null;
  workoutElapsedSeconds: number;
  workoutStartedAtTimestamp: number | null;
  workoutLastResumeTimestamp: number | null;
  workoutAccumulatedSeconds: number;
  isStopwatchRunning: boolean;
  
  // Разминка
  isWarmupModalOpen: boolean;
  warmupItems: WarmupItem[];
  
  // Таймер отдыха
  isRestTimerActive: boolean;
  restTimerSeconds: number;
  restTimerMaxSeconds: number;
  restTimerTargetTimestamp: number | null;

  // Флаг гидратации для SSR Next.js
  hasHydrated: boolean;
  setHasHydrated: (val: boolean) => void;

  // Actions
  getRealElapsedSeconds: () => number;
  initializeProgram: (exercises: ExerciseDefinition[], weightStep?: number) => void;
  updateExercise1RM: (exerciseId: string, oneRepMax: number) => void;
  setViewingWorkoutId: (workoutId: string | null) => void;
  startWorkout: (workoutId: string) => void;
  restartWorkout: (workoutId: string) => void;
  resetWorkout: (workoutId: string) => void;
  pauseStopwatch: () => void;
  resumeStopwatch: () => void;
  tickStopwatch: () => void;
  
  openWarmupModal: () => void;
  closeWarmupModal: () => void;
  toggleWarmupItem: (itemId: string) => void;
  completeWarmupAndStart: () => void;

  startRestTimer: (durationSeconds?: number) => void;
  adjustRestTimer: (deltaSeconds: number) => void;
  stopRestTimer: () => void;
  tickRestTimer: () => void;

  updateSet: (
    workoutId: string,
    supersetId: string,
    exerciseId: string,
    setNumber: number,
    data: { actualWeight?: number; actualReps?: number; completed?: boolean }
  ) => void;

  batchUpdateSets: (
    workoutId: string,
    supersetId: string,
    updates: Array<{
      exerciseId: string;
      setNumber: number;
      data: { actualWeight?: number; actualReps?: number; completed?: boolean };
    }>
  ) => void;

  copyFirstSetWeightToAll: (
    workoutId: string,
    supersetId: string,
    exerciseId: string
  ) => void;

  toggleSetCompletion: (
    workoutId: string,
    supersetId: string,
    exerciseId: string,
    setNumber: number,
    restDuration?: number,
    soundEnabled?: boolean,
    hapticsEnabled?: boolean
  ) => void;

  completeSupersetRound: (
    workoutId: string,
    supersetId: string,
    roundNumber: number,
    restDuration?: number,
    soundEnabled?: boolean,
    hapticsEnabled?: boolean
  ) => void;

  finishWorkout: (
    notes?: string,
    exerciseIncrements?: Record<string, number>,
    weightStep?: number,
    soundEnabled?: boolean,
    hapticsEnabled?: boolean,
    overrideDurationSeconds?: number,
    targetWorkoutId?: string
  ) => { tonnage: number; power: number; progressed: boolean };

  cancelWorkout: () => void;
  loadDemoData: () => void;
  resetAllWorkouts: () => void;
  setWorkouts: (workouts: WorkoutSession[]) => void;
  applyCoachRecommendations: (recs: WorkoutRecommendation[]) => number[];
  hydrateFromServerLogs: (
    logs: Array<{
      workoutNumber: number;
      microcycle: number;
      completedAt?: string;
      durationSeconds?: number;
      tonnageKg?: number;
      powerKgPerMin?: number;
      notes?: string;
      exercises?: Array<{
        exerciseId?: string;
        name: string;
        weight?: number;
        reps?: number;
        setsCount?: number;
        sets?: Array<{
          setNumber: number;
          actualWeight?: number;
          actualReps?: number;
          completed?: boolean;
        }>;
      }>;
    }>
  ) => void;
}

/**
 * Переносит фактические веса завершенной тренировки на последующие предстоящие тренировки:
 * - внутри того же микроцикла сохраняются фактические веса подходов;
 * - при переходе в следующий микроцикл добавляется +2.5 кг за каждый микроцикл;
 * - тренировки с уже назначенным планом тренера (coachRecommendationId) не перезаписываются.
 */
export function propagateWeightsFromCompletedWorkout(
  workouts: WorkoutSession[],
  completedWorkout: WorkoutSession,
  microcycleStep: number = 2.5
): WorkoutSession[] {
  const sourceByEx = new Map<
    string,
    { perSetWeights: number[]; fallbackWeight: number }
  >();

  for (const ss of completedWorkout.supersets) {
    for (const ex of ss.exercises) {
      const doneSets = ex.sets.filter((s) => s.completed);
      const perSetWeights = ex.sets.map(
        (s) => Number(s.actualWeight ?? s.targetWeight) || 0
      );
      const fallbackWeight =
        Number(
          doneSets[0]?.actualWeight ??
            doneSets[0]?.targetWeight ??
            ex.sets[0]?.actualWeight ??
            ex.sets[0]?.targetWeight
        ) || 0;

      const entry = { perSetWeights, fallbackWeight };
      sourceByEx.set(ex.exerciseId, entry);
      sourceByEx.set(resolveCanonicalExerciseKey(ex.exerciseId || ex.name), entry);
    }
  }

  if (sourceByEx.size === 0) return workouts;

  return workouts.map((w) => {
    if (
      w.workoutNumber <= completedWorkout.workoutNumber ||
      w.status !== "upcoming" ||
      w.coachRecommendationId
    ) {
      return w;
    }

    let workoutChanged = false;
    const nextSupersets = w.supersets.map((ss) => ({
      ...ss,
      exercises: ss.exercises.map((ex) => {
        const source =
          sourceByEx.get(ex.exerciseId) ??
          sourceByEx.get(resolveCanonicalExerciseKey(ex.exerciseId || ex.name));

        if (!source || source.fallbackWeight <= 0) return ex;

        let exChanged = false;
        const nextSets = ex.sets.map((s, idx) => {
          const baseWeight = source.perSetWeights[idx] || source.fallbackWeight;
          if (baseWeight <= 0) return s;

          const nextTargetWeight = computeCarryForwardWeight(
            baseWeight,
            completedWorkout.microcycle,
            w.microcycle,
            microcycleStep
          );

          if (nextTargetWeight !== s.targetWeight) {
            exChanged = true;
            return { ...s, targetWeight: nextTargetWeight };
          }
          return s;
        });

        if (!exChanged) return ex;
        workoutChanged = true;
        return { ...ex, sets: nextSets };
      }),
    }));

    return workoutChanged ? { ...w, supersets: nextSupersets } : w;
  });
}

export const useWorkoutStore = create<WorkoutState>()(
  persist(
    (set, get) => ({
      exercises: DEFAULT_EXERCISES,
      workouts: generateFullProgram(DEFAULT_EXERCISES, 2.5),
      activeWorkoutId: null,
      viewingWorkoutId: null,
      workoutElapsedSeconds: 0,
      workoutStartedAtTimestamp: null,
      workoutLastResumeTimestamp: null,
      workoutAccumulatedSeconds: 0,
      isStopwatchRunning: false,

      isWarmupModalOpen: false,
      warmupItems: DEFAULT_WARMUP_LIST,

      isRestTimerActive: false,
      restTimerSeconds: 30,
      restTimerMaxSeconds: 30,
      restTimerTargetTimestamp: null,

      hasHydrated: false,
      setHasHydrated: (val) => set({ hasHydrated: val }),

      initializeProgram: (exercises, weightStep = 2.5) => {
        const workouts = generateFullProgram(exercises, weightStep);
        set({
          exercises,
          workouts,
          activeWorkoutId: null,
          viewingWorkoutId: null,
          workoutElapsedSeconds: 0,
          workoutStartedAtTimestamp: null,
          workoutLastResumeTimestamp: null,
          workoutAccumulatedSeconds: 0,
          isStopwatchRunning: false,
        });
        import("./useRecommendationStore")
          .then(({ useRecommendationStore }) => {
            const recs = useRecommendationStore.getState().recommendations;
            if (recs.length > 0) {
              get().applyCoachRecommendations(recs);
            }
          })
          .catch(() => {});
      },

      updateExercise1RM: (exerciseId, oneRepMax) => {
        set((state) => ({
          exercises: state.exercises.map((ex) =>
            ex.id === exerciseId ? { ...ex, oneRepMax } : ex
          ),
        }));
      },

      setViewingWorkoutId: (workoutId) => set({ viewingWorkoutId: workoutId }),

      startWorkout: (workoutId) => {
        const { workouts, activeWorkoutId, workoutElapsedSeconds, workoutAccumulatedSeconds } = get();
        const workout = workouts.find((w) => w.id === workoutId);
        if (!workout) return;

        // Если тренировка уже завершена, НЕ перезапускаем её в in_progress и не включаем таймер!
        if (workout.status === "completed") {
          set({
            viewingWorkoutId: workoutId,
            isStopwatchRunning: false,
          });
          return;
        }

        const now = Date.now();
        const isSameActiveWorkout = activeWorkoutId === workoutId;
        const baseSeconds =
          workout.durationSeconds && workout.durationSeconds > 0
            ? workout.durationSeconds
            : isSameActiveWorkout && workoutElapsedSeconds > 0
            ? workoutElapsedSeconds
            : isSameActiveWorkout && workoutAccumulatedSeconds > 0
            ? workoutAccumulatedSeconds
            : 0;

        set({
          activeWorkoutId: workoutId,
          viewingWorkoutId: workoutId,
          workoutStartedAtTimestamp: now,
          workoutLastResumeTimestamp: now,
          workoutAccumulatedSeconds: baseSeconds,
          workoutElapsedSeconds: baseSeconds,
          isStopwatchRunning: true,
        });
        setWorkoutActiveMode(true);
        set({
          workouts: workouts.map((w) => {
            if (w.id === workoutId) {
              return {
                ...w,
                status: "in_progress",
                startedAt: w.startedAt || new Date().toISOString(),
              };
            }
            // Если была другая тренировка in_progress, переводим её в upcoming во избежание конфликтов
            if (w.status === "in_progress") {
              return {
                ...w,
                status: "upcoming" as const,
              };
            }
            return w;
          }),
        });

        // Pull latest coach recommendations so any recently updated weights apply immediately
        import("./useRecommendationStore")
          .then(({ useRecommendationStore }) => {
            const store = useRecommendationStore.getState();
            if (store.recommendations.length > 0) {
              get().applyCoachRecommendations(store.recommendations);
            }
            return store.fetchRecommendations();
          })
          .catch(() => {});
      },

      resetWorkout: (workoutId) => {
        const { workouts, activeWorkoutId } = get();
        const workout = workouts.find((w) => w.id === workoutId);
        if (!workout) return;

        const isActive = activeWorkoutId === workoutId;
        if (isActive) setWorkoutActiveMode(false);

        set({
          activeWorkoutId: isActive ? null : activeWorkoutId,
          workoutElapsedSeconds: isActive ? 0 : get().workoutElapsedSeconds,
          workoutAccumulatedSeconds: isActive ? 0 : get().workoutAccumulatedSeconds,
          workoutLastResumeTimestamp: isActive ? null : get().workoutLastResumeTimestamp,
          workoutStartedAtTimestamp: isActive ? null : get().workoutStartedAtTimestamp,
          isStopwatchRunning: isActive ? false : get().isStopwatchRunning,
          isRestTimerActive: isActive ? false : get().isRestTimerActive,
          workouts: workouts.map((w) => {
            if (w.id !== workoutId) return w;
            return {
              ...w,
              status: "upcoming" as const,
              startedAt: undefined,
              completedAt: undefined,
              durationSeconds: 0,
              tonnageKg: undefined,
              powerKgPerMin: undefined,
              notes: undefined,
              supersets: w.supersets.map((ss) => ({
                ...ss,
                exercises: ss.exercises.map((ex) => ({
                  ...ex,
                  sets: ex.sets.map((s) => ({
                    ...s,
                    completed: false,
                    actualWeight: undefined,
                    actualReps: undefined,
                    completedAt: undefined,
                  })),
                })),
              })),
            };
          }),
        });
        import("./useRecommendationStore")
          .then(({ useRecommendationStore }) => {
            const recs = useRecommendationStore.getState().recommendations;
            if (recs.length > 0) {
              get().applyCoachRecommendations(recs);
            }
          })
          .catch(() => {});
      },

      restartWorkout: (workoutId) => {
        get().resetWorkout(workoutId);
        get().startWorkout(workoutId);
      },

      getRealElapsedSeconds: () => {
        const { isStopwatchRunning, workoutLastResumeTimestamp, workoutAccumulatedSeconds, workoutElapsedSeconds } = get();
        if (isStopwatchRunning && workoutLastResumeTimestamp) {
          const delta = Math.max(0, Math.floor((Date.now() - workoutLastResumeTimestamp) / 1000));
          return (workoutAccumulatedSeconds || 0) + delta;
        }
        return workoutElapsedSeconds || workoutAccumulatedSeconds || 0;
      },

      pauseStopwatch: () => {
        const { isStopwatchRunning, workoutLastResumeTimestamp, workoutAccumulatedSeconds } = get();
        if (isStopwatchRunning && workoutLastResumeTimestamp) {
          const delta = Math.max(0, Math.floor((Date.now() - workoutLastResumeTimestamp) / 1000));
          const total = (workoutAccumulatedSeconds || 0) + delta;
          set({
            isStopwatchRunning: false,
            workoutLastResumeTimestamp: null,
            workoutAccumulatedSeconds: total,
            workoutElapsedSeconds: total,
          });
        } else {
          set({ isStopwatchRunning: false, workoutLastResumeTimestamp: null });
        }
      },

      resumeStopwatch: () => {
        const now = Date.now();
        set({
          isStopwatchRunning: true,
          workoutLastResumeTimestamp: now,
          workoutStartedAtTimestamp: get().workoutStartedAtTimestamp || now,
        });
      },

      tickStopwatch: () => {
        const { isStopwatchRunning, workoutLastResumeTimestamp, workoutAccumulatedSeconds } = get();
        if (isStopwatchRunning && workoutLastResumeTimestamp) {
          const delta = Math.max(0, Math.floor((Date.now() - workoutLastResumeTimestamp) / 1000));
          set({ workoutElapsedSeconds: (workoutAccumulatedSeconds || 0) + delta });
        }
      },

      openWarmupModal: () => set({ isWarmupModalOpen: true }),
      closeWarmupModal: () => set({ isWarmupModalOpen: false }),
      toggleWarmupItem: (itemId) =>
        set((state) => ({
          warmupItems: state.warmupItems.map((item) =>
            item.id === itemId ? { ...item, completed: !item.completed } : item
          ),
        })),
      completeWarmupAndStart: () => {
        const { activeWorkoutId, viewingWorkoutId, startWorkout, workouts } = get();
        set({ isWarmupModalOpen: false });
        const targetId = viewingWorkoutId || activeWorkoutId;
        const targetWorkout = workouts.find((w) => w.id === targetId);
        if (targetWorkout && targetWorkout.status !== "completed") {
          startWorkout(targetWorkout.id);
        } else if (activeWorkoutId) {
          set({ isStopwatchRunning: true });
        } else {
          const nextUpcoming =
            workouts.find((w) => w.status === "in_progress") ||
            workouts.find((w) => w.status === "upcoming") ||
            workouts[0];
          if (nextUpcoming) {
            startWorkout(nextUpcoming.id);
          }
        }
      },

      startRestTimer: (duration = 30) => {
        const now = Date.now();
        set({
          isRestTimerActive: true,
          restTimerSeconds: duration,
          restTimerMaxSeconds: duration,
          restTimerTargetTimestamp: now + duration * 1000,
        });
      },

      adjustRestTimer: (delta) => {
        set((state) => {
          const now = Date.now();
          const currentRemaining = state.restTimerTargetTimestamp
            ? Math.max(0, Math.ceil((state.restTimerTargetTimestamp - now) / 1000))
            : state.restTimerSeconds;
          const newSeconds = Math.max(0, currentRemaining + delta);
          return {
            restTimerSeconds: newSeconds,
            restTimerMaxSeconds: Math.max(state.restTimerMaxSeconds, newSeconds),
            isRestTimerActive: newSeconds > 0,
            restTimerTargetTimestamp: newSeconds > 0 ? now + newSeconds * 1000 : null,
          };
        });
      },

      stopRestTimer: () =>
        set({
          isRestTimerActive: false,
          restTimerSeconds: 0,
          restTimerTargetTimestamp: null,
        }),

      tickRestTimer: () => {
        const { isRestTimerActive, restTimerTargetTimestamp, restTimerSeconds } = get();
        if (!isRestTimerActive) return;

        const now = Date.now();
        const calculatedRemaining = restTimerTargetTimestamp
          ? Math.max(0, Math.ceil((restTimerTargetTimestamp - now) / 1000))
          : restTimerSeconds - 1;

        if (calculatedRemaining <= 0) {
          // Таймер окончен!
          set({
            isRestTimerActive: false,
            restTimerSeconds: 0,
            restTimerTargetTimestamp: null,
          });
          soundPlayer.playRestComplete();
          triggerHaptic("heavy");
        } else {
          // Звук тика на последних 3 секундах (срабатывает один раз на каждую секунду)
          if (calculatedRemaining <= 3 && calculatedRemaining !== restTimerSeconds) {
            soundPlayer.playTick();
            triggerHaptic("light");
          }
          if (calculatedRemaining !== restTimerSeconds) {
            set({ restTimerSeconds: calculatedRemaining });
          }
        }
      },

      updateSet: (workoutId, supersetId, exerciseId, setNumber, data) => {
        set((state) => ({
          workouts: state.workouts.map((w) => {
            if (w.id !== workoutId) return w;
            return {
              ...w,
              supersets: w.supersets.map((ss) => {
                if (ss.id !== supersetId) return ss;
                return {
                  ...ss,
                  exercises: ss.exercises.map((ex) => {
                    if (ex.exerciseId !== exerciseId && ex.id !== exerciseId) return ex;
                    return {
                      ...ex,
                      sets: ex.sets.map((s) => {
                        if (s.setNumber !== setNumber) return s;
                        return { ...s, ...data };
                      }),
                    };
                  }),
                };
              }),
            };
          }),
        }));
      },

      batchUpdateSets: (workoutId, supersetId, updates) => {
        if (!updates || updates.length === 0) return;
        const updateMap = new Map<string, { actualWeight?: number; actualReps?: number; completed?: boolean }>();
        for (const u of updates) {
          updateMap.set(`${u.exerciseId}:${u.setNumber}`, u.data);
        }

        set((state) => ({
          workouts: state.workouts.map((w) => {
            if (w.id !== workoutId) return w;
            return {
              ...w,
              supersets: w.supersets.map((ss) => {
                if (ss.id !== supersetId) return ss;
                return {
                  ...ss,
                  exercises: ss.exercises.map((ex) => ({
                    ...ex,
                    sets: ex.sets.map((s) => {
                      const match =
                        updateMap.get(`${ex.exerciseId}:${s.setNumber}`) ||
                        updateMap.get(`${ex.id}:${s.setNumber}`);
                      if (!match) return s;
                      return {
                        ...s,
                        ...match,
                        completedAt:
                          match.completed === true
                            ? s.completedAt || new Date().toISOString()
                            : match.completed === false
                            ? undefined
                            : s.completedAt,
                      };
                    }),
                  })),
                };
              }),
            };
          }),
        }));
      },

      copyFirstSetWeightToAll: (workoutId, supersetId, exerciseId) => {
        set((state) => {
          const workout = state.workouts.find((w) => w.id === workoutId);
          if (!workout) return state;
          const ss = workout.supersets.find((s) => s.id === supersetId);
          const ex = ss?.exercises.find((e) => e.exerciseId === exerciseId || e.id === exerciseId);
          if (!ex || ex.sets.length === 0) return state;

          const firstWeight = ex.sets[0].actualWeight ?? ex.sets[0].targetWeight;

          return {
            workouts: state.workouts.map((w) => {
              if (w.id !== workoutId) return w;
              return {
                ...w,
                supersets: w.supersets.map((s) => {
                  if (s.id !== supersetId) return s;
                  return {
                    ...s,
                    exercises: s.exercises.map((e) => {
                      if (e.exerciseId !== exerciseId && e.id !== exerciseId) return e;
                      return {
                        ...e,
                        sets: e.sets.map((set) => ({
                          ...set,
                          actualWeight: firstWeight,
                        })),
                      };
                    }),
                  };
                }),
              };
            }),
          };
        });
      },

      toggleSetCompletion: (
        workoutId,
        supersetId,
        exerciseId,
        setNumber,
        restDuration = 30,
        soundEnabled = true,
        hapticsEnabled = true
      ) => {
        const { workouts, startRestTimer } = get();
        const workout = workouts.find((w) => w.id === workoutId);
        if (!workout || workout.status !== "in_progress") return;

        const ss = workout.supersets.find((s) => s.id === supersetId);
        const ex = ss?.exercises.find((e) => e.exerciseId === exerciseId);
        const s = ex?.sets.find((set) => set.setNumber === setNumber);
        if (!s) return;

        const willBeCompleted = !s.completed;

        set((state) => ({
          workouts: state.workouts.map((w) => {
            if (w.id !== workoutId) return w;
            return {
              ...w,
              supersets: w.supersets.map((superSet) => {
                if (superSet.id !== supersetId) return superSet;
                return {
                  ...superSet,
                  exercises: superSet.exercises.map((exercise) => {
                    if (exercise.exerciseId !== exerciseId) return exercise;
                    return {
                      ...exercise,
                      sets: exercise.sets.map((item) => {
                        if (item.setNumber !== setNumber) return item;
                        return {
                          ...item,
                          completed: willBeCompleted,
                          actualWeight: item.actualWeight ?? item.targetWeight,
                          actualReps: item.actualReps ?? item.targetReps,
                          completedAt: willBeCompleted ? new Date().toISOString() : undefined,
                        };
                      }),
                    };
                  }),
                };
              }),
            };
          }),
        }));

        if (willBeCompleted) {
          if (hapticsEnabled) triggerHaptic("medium");
          if (soundEnabled) soundPlayer.playBeep(600, 0.1, "sine");
          // Автостарт таймера отдыха
          startRestTimer(restDuration);
        }
      },

      completeSupersetRound: (
        workoutId,
        supersetId,
        roundNumber,
        restDuration = 30,
        soundEnabled = true,
        hapticsEnabled = true
      ) => {
        let willBeCompleted = false;

        set((state) => {
          const workout = state.workouts.find((w) => w.id === workoutId);
          if (!workout || workout.status !== "in_progress") return state;

          const ss = workout.supersets.find((s) => s.id === supersetId);
          if (!ss) return state;

          const allRoundSetsCompleted = ss.exercises.every((ex) => {
            const s = ex.sets.find((set) => set.setNumber === roundNumber);
            return s ? s.completed : false;
          });

          willBeCompleted = !allRoundSetsCompleted;

          const updatedWorkouts = state.workouts.map((w) => {
            if (w.id !== workoutId) return w;
            return {
              ...w,
              supersets: w.supersets.map((s) => {
                if (s.id !== supersetId) return s;
                return {
                  ...s,
                  exercises: s.exercises.map((ex) => ({
                    ...ex,
                    sets: ex.sets.map((set) => {
                      if (set.setNumber !== roundNumber) return set;
                      return {
                        ...set,
                        completed: willBeCompleted,
                        actualWeight: set.actualWeight ?? set.targetWeight,
                        actualReps: set.actualReps ?? set.targetReps,
                      };
                    }),
                  })),
                };
              }),
            };
          });

          return { workouts: updatedWorkouts };
        });

        if (willBeCompleted) {
          if (hapticsEnabled) triggerHaptic("success");
          if (soundEnabled) soundPlayer.playBeep(600, 0.15, "sine");
          // Отдых 30 сек запускается ТОЛЬКО после завершения всего круга
          get().startRestTimer(restDuration);
        }
      },

      finishWorkout: (
        notes,
        exerciseIncrements,
        weightStep = 2.5,
        soundEnabled = true,
        hapticsEnabled = true,
        overrideDurationSeconds,
        targetWorkoutId
      ) => {
        const { activeWorkoutId, workouts, workoutElapsedSeconds } = get();
        const workoutIdToFinish =
          targetWorkoutId ||
          activeWorkoutId ||
          workouts.find((w) => w.status === "in_progress")?.id ||
          workouts.find((w) => w.status === "upcoming")?.id ||
          workouts[0]?.id;

        if (!workoutIdToFinish) return { tonnage: 0, power: 0, progressed: false };

        const currentWorkout = workouts.find((w) => w.id === workoutIdToFinish);
        if (!currentWorkout) return { tonnage: 0, power: 0, progressed: false };

        const realElapsed = get().getRealElapsedSeconds();
        const effectiveDuration =
          overrideDurationSeconds !== undefined && overrideDurationSeconds > 0
            ? overrideDurationSeconds
            : (realElapsed > 0 ? realElapsed : (currentWorkout.durationSeconds || 1));

        const tonnage = calculateWorkoutTonnage(currentWorkout.supersets);
        const power = calculateWorkoutPower(tonnage, effectiveDuration);

        // Проверяем, все ли подходы успешно закрыты
        let allSetsCompleted = true;
        for (const ss of currentWorkout.supersets) {
          for (const ex of ss.exercises) {
            for (const s of ex.sets) {
              if (!s.completed || (s.actualReps && s.actualReps < s.targetReps)) {
                allSetsCompleted = false;
              }
            }
          }
        }

        // Обновляем завершенную тренировку и переносим фактические веса на последующие
        let completedSnapshot: WorkoutSession = currentWorkout;
        const markedWorkouts = workouts.map((w) => {
          if (w.id === workoutIdToFinish) {
            completedSnapshot = {
              ...w,
              status: "completed" as const,
              completedAt: w.completedAt || new Date().toISOString(),
              durationSeconds: effectiveDuration,
              tonnageKg: tonnage,
              powerKgPerMin: power,
              notes: notes || w.notes,
            };
            return completedSnapshot;
          }
          return w;
        });

        const updatedWorkouts = propagateWeightsFromCompletedWorkout(
          markedWorkouts,
          completedSnapshot,
          2.5
        );

        set({
          workouts: updatedWorkouts,
          activeWorkoutId: null,
          workoutElapsedSeconds: 0,
          workoutAccumulatedSeconds: 0,
          workoutLastResumeTimestamp: null,
          workoutStartedAtTimestamp: null,
          isStopwatchRunning: false,
          isRestTimerActive: false,
        });

        setWorkoutActiveMode(false);

        if (soundEnabled) soundPlayer.playWorkoutComplete();
        if (hapticsEnabled) triggerHaptic("success");

        return { tonnage, power, progressed: allSetsCompleted };
      },

      cancelWorkout: () => {
        const { activeWorkoutId, workouts } = get();
        if (!activeWorkoutId) return;

        setWorkoutActiveMode(false);

        set({
          activeWorkoutId: null,
          workoutElapsedSeconds: 0,
          workoutAccumulatedSeconds: 0,
          workoutLastResumeTimestamp: null,
          workoutStartedAtTimestamp: null,
          isStopwatchRunning: false,
          isRestTimerActive: false,
          workouts: workouts.map((w) =>
            w.id === activeWorkoutId && w.status === "in_progress"
              ? { ...w, status: "upcoming" }
              : w
          ),
        });
      },

      loadDemoData: () => {
        set({
          workouts: getDemoProgram(),
          activeWorkoutId: null,
          workoutElapsedSeconds: 0,
          workoutAccumulatedSeconds: 0,
          workoutLastResumeTimestamp: null,
          workoutStartedAtTimestamp: null,
          isStopwatchRunning: false,
          isRestTimerActive: false,
        });
      },

      resetAllWorkouts: () => {
        const { exercises } = get();
        import("./useSettingsStore")
          .then(({ useSettingsStore }) => {
            useSettingsStore.getState().setLocalResetAt(Date.now());
          })
          .catch(() => {});
        set({
          workouts: generateFullProgram(exercises, 2.5),
          activeWorkoutId: null,
          workoutElapsedSeconds: 0,
          workoutAccumulatedSeconds: 0,
          workoutLastResumeTimestamp: null,
          workoutStartedAtTimestamp: null,
          isStopwatchRunning: false,
          isRestTimerActive: false,
        });
      },

      setWorkouts: (workouts) => set({ workouts }),

      applyCoachRecommendations: (recs) => {
        if (!Array.isArray(recs) || recs.length === 0) return [];
        const appliedIds: number[] = [];

        const findMatchingExercise = (
          ex: { exerciseId: string; name: string },
          plan: CoachRecommendedExercise[]
        ) => {
          const exact = plan.find((p) => p.exerciseId === ex.exerciseId);
          if (exact) return exact;
          const targetKey = resolveCanonicalExerciseKey(ex.exerciseId || ex.name);
          return plan.find((p) => resolveCanonicalExerciseKey(p.exerciseId || p.name) === targetKey);
        };

        set((state) => {
          let changed = false;
          const nextWorkouts = state.workouts.map((w) => {
            if (w.status === "completed") return w;

            const matchingRec = recs.find((r) => {
              if (r.status === "archived" || r.status === "completed") return false;
              if (Number(r.workoutNumber) === Number(w.workoutNumber)) return true;
              const inMkc = ((Number(w.workoutNumber) - 1) % 9) + 1;
              return (
                Number(r.microcycle) === Number(w.microcycle) &&
                Number(r.workoutInMicrocycle) === inMkc
              );
            });

            if (!matchingRec || !Array.isArray(matchingRec.plan) || matchingRec.plan.length === 0) {
              return w;
            }

            if (
              w.coachRecommendationId === matchingRec.id &&
              w.coachAssignedAt === matchingRec.updatedAt
            ) {
              return w;
            }

            changed = true;
            appliedIds.push(matchingRec.id);

            const isUpcoming = w.status === "upcoming";
            const nextSupersets = w.supersets.map((ss) => ({
              ...ss,
              exercises: ss.exercises.map((ex) => {
                const recEx = findMatchingExercise(ex, matchingRec.plan);
                if (!recEx) return ex;

                const plannedSets =
                  Array.isArray(recEx.sets) && recEx.sets.length > 0
                    ? recEx.sets
                    : Array.from({ length: Math.max(1, recEx.setsCount || 4) }, (_, idx) => ({
                        setNumber: idx + 1,
                        targetWeight: recEx.targetWeight,
                        targetReps: recEx.targetReps,
                      }));

                let updatedSets: SetRecord[];
                if (isUpcoming) {
                  updatedSets = plannedSets.map((ps, idx) => ({
                    id: `${ex.exerciseId}-set-${idx + 1}`,
                    setNumber: idx + 1,
                    targetWeight: Number(ps.targetWeight ?? recEx.targetWeight) || 0,
                    targetReps: Number(ps.targetReps ?? recEx.targetReps) || 10,
                    coachTargetWeight: Number(ps.targetWeight ?? recEx.targetWeight) || 0,
                    coachTargetReps: Number(ps.targetReps ?? recEx.targetReps) || 10,
                    completed: false,
                  }));
                } else {
                  // For active in_progress workouts: never clobber completed or manually entered sets
                  updatedSets = ex.sets.map((s, idx) => {
                    const ps = plannedSets[idx] || plannedSets[plannedSets.length - 1];
                    if (!ps) return s;
                    const coachW = Number(ps.targetWeight ?? recEx.targetWeight) || s.targetWeight;
                    const coachR = Number(ps.targetReps ?? recEx.targetReps) || s.targetReps;
                    if (s.completed || s.actualWeight !== undefined) {
                      return {
                        ...s,
                        coachTargetWeight: coachW,
                        coachTargetReps: coachR,
                      };
                    }
                    return {
                      ...s,
                      targetWeight: coachW,
                      targetReps: coachR,
                      coachTargetWeight: coachW,
                      coachTargetReps: coachR,
                    };
                  });
                }

                return {
                  ...ex,
                  coachRecommended: true,
                  coachNote: recEx.note || undefined,
                  sets: updatedSets,
                };
              }),
            }));

            return {
              ...w,
              supersets: nextSupersets,
              coachRecommendationId: matchingRec.id,
              coachNote: matchingRec.coachNote || undefined,
              coachRestSeconds: matchingRec.restSeconds || undefined,
              coachAssignedAt: matchingRec.updatedAt,
            };
          });

          return changed ? { workouts: nextWorkouts } : state;
        });

        return appliedIds;
      },

      hydrateFromServerLogs: (logs) => {
        if (!Array.isArray(logs) || logs.length === 0) return;
        set((state) => {
          const updated = state.workouts.map((w) => {
            const match = logs.find(
              (l) =>
                Number(l.workoutNumber) === Number(w.workoutNumber) &&
                Number(l.microcycle) === Number(w.microcycle)
            );
            if (!match) return w;

            const serverExList = Array.isArray(match.exercises) ? match.exercises : [];
            const nextSupersets = w.supersets.map((ss) => ({
              ...ss,
              exercises: ss.exercises.map((ex) => {
                const exMatch = serverExList.find(
                  (sx) =>
                    sx.exerciseId === ex.exerciseId ||
                    String(sx.name || "").toLowerCase().includes(ex.name.split(" ")[0].toLowerCase())
                );
                if (!exMatch) return ex;
                if (Array.isArray(exMatch.sets) && exMatch.sets.length > 0) {
                  return {
                    ...ex,
                    sets: ex.sets.map((s) => {
                      const sMatch = exMatch.sets!.find((item) => Number(item.setNumber) === s.setNumber);
                      if (!sMatch) return s;
                      return {
                        ...s,
                        actualWeight: Number(sMatch.actualWeight ?? exMatch.weight ?? s.targetWeight),
                        actualReps: Number(sMatch.actualReps ?? exMatch.reps ?? s.targetReps),
                        completed: sMatch.completed !== undefined ? Boolean(sMatch.completed) : true,
                      };
                    }),
                  };
                }
                return {
                  ...ex,
                  sets: ex.sets.map((s, idx) => ({
                    ...s,
                    actualWeight: Number(exMatch.weight ?? s.targetWeight),
                    actualReps: Number(exMatch.reps ?? s.targetReps),
                    completed: idx < (Number(exMatch.setsCount) || ex.sets.length),
                  })),
                };
              }),
            }));

            return {
              ...w,
              status: "completed" as const,
              completedAt: match.completedAt || new Date().toISOString(),
              durationSeconds: Number(match.durationSeconds) || 0,
              tonnageKg: Number(match.tonnageKg) || 0,
              powerKgPerMin: Number(match.powerKgPerMin) || 0,
              notes: match.notes || undefined,
              supersets: nextSupersets,
            };
          });
          const latestCompleted = updated
            .filter((w) => w.status === "completed")
            .sort((a, b) => b.workoutNumber - a.workoutNumber)[0];

          return {
            workouts: latestCompleted
              ? propagateWeightsFromCompletedWorkout(updated, latestCompleted, 2.5)
              : updated,
          };
        });
      },
    }),
    {
      name: "smt_workouts_v2",
      storage: createJSONStorage(() => localStorage),
      onRehydrateStorage: () => (state) => {
        if (!state) return;
        state.setHasHydrated(true);

        // Синхронизация времени секундомера, если приложение закрывалось или сворачивалось во время тренировки
        if (state.isStopwatchRunning && state.workoutLastResumeTimestamp) {
          const delta = Math.max(0, Math.floor((Date.now() - state.workoutLastResumeTimestamp) / 1000));
          state.workoutElapsedSeconds = (state.workoutAccumulatedSeconds || 0) + delta;
        }

        // Обновляем категорию жима узким хватом на accessory (15/12/9/6 повт) для сохранённых профилей
        if (Array.isArray(state.exercises)) {
          state.exercises = state.exercises.map((ex) =>
            ex.id === "close_grip_bench" && ex.category !== "accessory"
              ? { ...ex, category: "accessory", startingPercentage: 0.30 }
              : ex
          );
        }

        // Авто-восстановление старых завершенных тренировок при наличии точных меток startedAt и completedAt
        if (Array.isArray(state.workouts)) {
          let hasRepairs = false;
          const repaired = state.workouts.map((w) => {
            if (w.status !== "completed" && !w.coachRecommendationId) {
              const expectedAccessoryReps = getMicrocycleParams(w.microcycle).accessory.reps;
              let touchedWorkout = false;
              const nextSupersets = w.supersets.map((ss) => ({
                ...ss,
                exercises: ss.exercises.map((ex) => {
                  if (ex.exerciseId === "close_grip_bench") {
                    const needsRepsFix = ex.sets.some((s) => s.targetReps !== expectedAccessoryReps);
                    if (ex.category !== "accessory" || needsRepsFix) {
                      touchedWorkout = true;
                      return {
                        ...ex,
                        category: "accessory" as const,
                        sets: ex.sets.map((s) => ({
                          ...s,
                          targetReps: expectedAccessoryReps,
                        })),
                      };
                    }
                  }
                  return ex;
                }),
              }));
              if (touchedWorkout) {
                hasRepairs = true;
                return { ...w, supersets: nextSupersets };
              }
            }

            if (w.status === "completed" && w.startedAt && w.completedAt) {
              const wallClockSec = Math.round(
                (new Date(w.completedAt).getTime() - new Date(w.startedAt).getTime()) / 1000
              );
              // Если сохраненное время нулевое или неправдоподобно занижено (< 25% астрономического времени из-за сна экрана):
              if (wallClockSec > 60 && (!w.durationSeconds || w.durationSeconds < Math.min(300, wallClockSec * 0.25))) {
                hasRepairs = true;
                const tonnage = w.tonnageKg || 0;
                const power = tonnage > 0 ? Math.round(tonnage / (wallClockSec / 60)) : w.powerKgPerMin;
                return {
                  ...w,
                  durationSeconds: wallClockSec,
                  powerKgPerMin: power,
                };
              }
            }
            return w;
          });
          if (hasRepairs) {
            state.workouts = repaired;
          }
        }
      },
    }
  )
);
