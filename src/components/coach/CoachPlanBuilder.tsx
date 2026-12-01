"use client";

import React, { useState, useMemo } from "react";
import {
  Target,
  Plus,
  Minus,
  Save,
  Trash2,
  CheckCircle2,
  Sparkles,
  Copy,
  Sliders,
  Send,
  Timer,
  AlertCircle,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { TraineeProfile, useCoachStore } from "@/lib/store/useCoachStore";
import {
  CoachRecommendedExercise,
  WorkoutRecommendation,
} from "@/types/smt";
import { DEFAULT_EXERCISES } from "@/lib/smt/generator";
import {
  getMicrocycleParams,
  roundToWeightStep,
  resolveCanonicalExerciseKey,
  computeCarryForwardWeight,
} from "@/lib/smt/calculator";
import { callTelegramServerless } from "@/lib/tma/sync";

interface CoachPlanBuilderProps {
  trainee: TraineeProfile;
}

function getBlockBadge(blockGroup?: string): string {
  switch (blockGroup) {
    case "block-bench":
      return "Блок 1";
    case "block-close-grip":
      return "Блок 2";
    case "ss-back-biceps":
      return "Суперсет 1";
    case "ss-legs-shoulders":
      return "Суперсет 2";
    default:
      return "Блок";
  }
}

export function CoachPlanBuilder({ trainee }: CoachPlanBuilderProps) {
  const { fetchServerTrainees } = useCoachStore();

  const nextWorkoutNum = Math.max(1, Math.min(36, trainee.currentWorkoutNumber || 1));
  const initialMkc = Math.ceil(nextWorkoutNum / 9) as 1 | 2 | 3 | 4;
  const initialInMkc = ((nextWorkoutNum - 1) % 9) + 1;

  const recommendations: WorkoutRecommendation[] = useMemo(
    () => trainee.recommendations || [],
    [trainee.recommendations]
  );

  const latestWorkout = trainee.workoutHistory?.[0];
  const latestMicrocycle = latestWorkout
    ? Math.max(
        1,
        Math.min(
          4,
          Number(latestWorkout.microcycle) ||
            Math.ceil((Number(latestWorkout.workoutNumber) || 1) / 9)
        )
      )
    : 1;

  const latestFactsByEx = useMemo(() => {
    const map = new Map<
      string,
      {
        weight: number;
        reps: number;
        setsCount: number;
        sets?: Array<{ actualWeight?: number; targetWeight?: number }>;
      }
    >();
    if (!latestWorkout?.exercises) return map;
    for (const ex of latestWorkout.exercises) {
      const maybeWithId = ex as {
        exerciseId?: string;
        name: string;
        weight: number;
        reps: number;
        setsCount: number;
        sets?: Array<{ actualWeight?: number; targetWeight?: number }>;
      };
      const key = resolveCanonicalExerciseKey(maybeWithId.exerciseId || maybeWithId.name);
      map.set(key, {
        weight: Number(maybeWithId.weight) || 0,
        reps: Number(maybeWithId.reps) || 10,
        setsCount: Number(maybeWithId.setsCount) || 4,
        sets: Array.isArray(maybeWithId.sets) ? maybeWithId.sets : undefined,
      });
    }
    return map;
  }, [latestWorkout]);

  const buildDefaultPlan = (
    mkc: 1 | 2 | 3 | 4,
    inMkcIdx: number,
    useLatestHistory: boolean
  ): CoachRecommendedExercise[] => {
    const params = getMicrocycleParams(mkc);
    const progression = Math.floor((inMkcIdx - 1) / 3) * 2.5;

    return DEFAULT_EXERCISES.map((def) => {
      const isMain = def.category === "main";
      const defaultReps = isMain ? params.main.reps : params.accessory.reps;
      const defaultSets = isMain ? params.main.sets : params.accessory.sets;
      const formulaWeight = roundToWeightStep(
        def.oneRepMax * (isMain ? params.main.percent : params.accessory.percent) + progression,
        2.5
      );
      const fact = useLatestHistory ? latestFactsByEx.get(def.id) : undefined;
      const startWeight =
        fact && fact.weight > 0
          ? computeCarryForwardWeight(fact.weight, latestMicrocycle, mkc, 2.5)
          : formulaWeight;

      const sets = Array.from({ length: defaultSets }, (_, i) => {
        const rawSetWeight =
          fact && fact.sets?.[i]
            ? Number(fact.sets[i].actualWeight ?? fact.sets[i].targetWeight ?? fact.weight) ||
              fact.weight
            : 0;
        const setWeight =
          rawSetWeight > 0
            ? computeCarryForwardWeight(rawSetWeight, latestMicrocycle, mkc, 2.5)
            : startWeight;
        return {
          setNumber: i + 1,
          targetWeight: setWeight,
          targetReps: defaultReps,
        };
      });

      return {
        exerciseId: def.id,
        name: def.name,
        category: def.category,
        supersetId: def.blockGroup,
        supersetLabel: getBlockBadge(def.blockGroup),
        setsCount: defaultSets,
        targetWeight: sets[0]?.targetWeight ?? startWeight,
        targetReps: defaultReps,
        note: "",
        sets,
      };
    });
  };

  const resolveDraftForTarget = (mkc: 1 | 2 | 3 | 4, inMkc: number) => {
    const targetNum = (mkc - 1) * 9 + inMkc;
    const existing = recommendations.find(
      (r) =>
        Number(r.workoutNumber) === targetNum ||
        (Number(r.microcycle) === mkc && Number(r.workoutInMicrocycle) === inMkc)
    );

    if (existing && Array.isArray(existing.plan) && existing.plan.length > 0) {
      return {
        exercises: existing.plan.map((item) => {
          const count = Math.max(1, item.setsCount || item.sets?.length || 4);
          const sets =
            Array.isArray(item.sets) && item.sets.length > 0
              ? item.sets
              : Array.from({ length: count }, (_, i) => ({
                  setNumber: i + 1,
                  targetWeight: item.targetWeight,
                  targetReps: item.targetReps,
                }));
          return {
            ...item,
            setsCount: sets.length,
            sets,
          };
        }),
        coachNote: existing.coachNote || "",
        restSeconds: existing.restSeconds ?? null,
      };
    }

    return {
      exercises: buildDefaultPlan(mkc, inMkc, true),
      coachNote: "",
      restSeconds: null as number | null,
    };
  };

  const initialDraft = resolveDraftForTarget(initialMkc, initialInMkc);

  const [selectedMkc, setSelectedMkc] = useState<1 | 2 | 3 | 4>(initialMkc);
  const [selectedInMkc, setSelectedInMkc] = useState<number>(initialInMkc);
  const [exercises, setExercises] = useState<CoachRecommendedExercise[]>(initialDraft.exercises);
  const [expandedPerSet, setExpandedPerSet] = useState<Record<string, boolean>>({});
  const [coachNote, setCoachNote] = useState<string>(initialDraft.coachNote);
  const [restSeconds, setRestSeconds] = useState<number | null>(initialDraft.restSeconds);
  const [notifyAthlete, setNotifyAthlete] = useState<boolean>(
    Number(trainee.telegramChatId) > 0
  );
  const [isSaving, setIsSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<{ type: "ok" | "err"; text: string } | null>(
    null
  );

  const targetWorkoutNumber = (selectedMkc - 1) * 9 + selectedInMkc;
  const targetWeek = Math.ceil(targetWorkoutNumber / 3);

  const selectTarget = (nextMkc: 1 | 2 | 3 | 4, nextInMkc: number) => {
    const draft = resolveDraftForTarget(nextMkc, nextInMkc);
    setSelectedMkc(nextMkc);
    setSelectedInMkc(nextInMkc);
    setExercises(draft.exercises);
    setCoachNote(draft.coachNote);
    setRestSeconds(draft.restSeconds);
    setSaveMessage(null);
  };

  const handleJumpTarget = (wNum: number) => {
    const clamped = Math.max(1, Math.min(36, wNum));
    const mkc = Math.ceil(clamped / 9) as 1 | 2 | 3 | 4;
    const inMkc = ((clamped - 1) % 9) + 1;
    selectTarget(mkc, inMkc);
  };

  const updateExerciseField = (
    exIdx: number,
    patch: Partial<CoachRecommendedExercise>
  ) => {
    setExercises((prev) =>
      prev.map((ex, i) => {
        if (i !== exIdx) return ex;
        const nextCount =
          patch.setsCount !== undefined
            ? Math.max(1, Math.min(10, patch.setsCount))
            : ex.setsCount;
        const nextWeight =
          patch.targetWeight !== undefined
            ? Math.max(0, Math.round(patch.targetWeight * 10) / 10)
            : ex.targetWeight;
        const nextReps =
          patch.targetReps !== undefined
            ? Math.max(1, Math.min(100, patch.targetReps))
            : ex.targetReps;

        const nextSets = Array.from({ length: nextCount }, (_, sIdx) => {
          const existingSet = ex.sets?.[sIdx];
          return {
            setNumber: sIdx + 1,
            targetWeight:
              patch.targetWeight !== undefined
                ? nextWeight
                : existingSet?.targetWeight ?? nextWeight,
            targetReps:
              patch.targetReps !== undefined
                ? nextReps
                : existingSet?.targetReps ?? nextReps,
          };
        });

        return {
          ...ex,
          ...patch,
          setsCount: nextCount,
          targetWeight: nextWeight,
          targetReps: nextReps,
          sets: nextSets,
        };
      })
    );
  };

  const updateSingleSet = (
    exIdx: number,
    setIdx: number,
    patch: { targetWeight?: number; targetReps?: number }
  ) => {
    setExercises((prev) =>
      prev.map((ex, i) => {
        if (i !== exIdx) return ex;
        const sets = (ex.sets || []).map((s, si) =>
          si === setIdx
            ? {
                ...s,
                targetWeight:
                  patch.targetWeight !== undefined
                    ? Math.max(0, Math.round(patch.targetWeight * 10) / 10)
                    : s.targetWeight,
                targetReps:
                  patch.targetReps !== undefined
                    ? Math.max(1, Math.min(100, patch.targetReps))
                    : s.targetReps,
              }
            : s
        );
        return {
          ...ex,
          targetWeight: sets[0]?.targetWeight ?? ex.targetWeight,
          targetReps: sets[0]?.targetReps ?? ex.targetReps,
          sets,
        };
      })
    );
  };

  const handleCopyFromLatest = () => {
    setExercises(buildDefaultPlan(selectedMkc, selectedInMkc, true));
    setSaveMessage({
      type: "ok",
      text: "Ваги заповнено за фактом останнього тренування атлета",
    });
  };

  const handleProgressMainLifts = (delta: number) => {
    setExercises((prev) =>
      prev.map((ex) => {
        if (ex.category !== "main") return ex;
        const nextW = Math.max(0, Math.round((ex.targetWeight + delta) * 10) / 10);
        return {
          ...ex,
          targetWeight: nextW,
          sets: (ex.sets || []).map((s) => ({
            ...s,
            targetWeight: Math.max(0, Math.round((s.targetWeight + delta) * 10) / 10),
          })),
        };
      })
    );
  };

  const handleSavePlan = async () => {
    if (isSaving || exercises.length === 0) return;
    setIsSaving(true);
    setSaveMessage(null);
    try {
      const targetTgId =
        Number(trainee.telegramChatId) ||
        Number(String(trainee.id).replace(/^trainee-/, ""));
      const res = await callTelegramServerless<{ ok?: boolean; athleteNotified?: boolean }>(
        "saveWorkoutRecommendation",
        {
          traineeTelegramId: targetTgId,
          traineeUsername: trainee.username,
          microcycle: selectedMkc,
          workoutInMicrocycle: selectedInMkc,
          workoutNumber: targetWorkoutNumber,
          coachNote: coachNote.trim(),
          restSeconds,
          plan: exercises,
          notifyAthlete: Boolean(notifyAthlete && targetTgId > 0),
        }
      );

      if (res?.ok) {
        const tgNotice =
          notifyAthlete && targetTgId > 0
            ? res.athleteNotified
              ? " і сповіщення надіслано атлету в бот"
              : " (бот не зміг написати атлету, але план підтягнеться в додатку)"
            : "";
        setSaveMessage({
          type: "ok",
          text: `✅ План на МКЦ-${selectedMkc} Трен #${selectedInMkc} (#${targetWorkoutNumber}/36) збережено${tgNotice}!`,
        });
        await fetchServerTrainees();
      }
    } catch (err: unknown) {
      setSaveMessage({
        type: "err",
        text: err instanceof Error ? err.message : "Не вдалося зберегти рекомендацію",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteRecommendation = async (recId: number) => {
    try {
      await callTelegramServerless("deleteWorkoutRecommendation", { id: recId });
      setSaveMessage({ type: "ok", text: "Шаблон рекомендації видалено." });
      await fetchServerTrainees();
    } catch (err: unknown) {
      setSaveMessage({
        type: "err",
        text: err instanceof Error ? err.message : "Не вдалося видалити шаблон",
      });
    }
  };

  const existingRecForTarget = recommendations.find(
    (r) =>
      Number(r.workoutNumber) === targetWorkoutNumber ||
      (Number(r.microcycle) === selectedMkc &&
        Number(r.workoutInMicrocycle) === selectedInMkc)
  );

  return (
    <div className="space-y-3.5">
      <div className="p-3 rounded-2xl bg-gradient-to-br from-emerald-950/40 via-slate-900 to-slate-950 border border-emerald-500/30 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <Target className="h-4 w-4 text-emerald-400 shrink-0" />
            <div>
              <h4 className="text-xs sm:text-sm font-black text-white">
                Конструктор плану тренування
              </h4>
              <p className="text-[11px] text-slate-400">
                Прив&apos;язка до конкретного номера тренування в мікроциклі — ваги автоматично підтягнуться при старті.
              </p>
            </div>
          </div>
          {existingRecForTarget && (
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-300 shrink-0">
              🎯 План вже є
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <span className="text-[10px] text-slate-400 font-semibold mr-1">Швидкий вибір:</span>
          {[
            { label: `Наступне (#${nextWorkoutNum})`, num: nextWorkoutNum },
            { label: `Через одне (#${Math.min(36, nextWorkoutNum + 1)})`, num: nextWorkoutNum + 1 },
            { label: `Через два (#${Math.min(36, nextWorkoutNum + 2)})`, num: nextWorkoutNum + 2 },
          ].map((btn) => {
            const clamped = Math.min(36, btn.num);
            const active = targetWorkoutNumber === clamped;
            return (
              <button
                key={btn.label}
                type="button"
                onClick={() => handleJumpTarget(clamped)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all ${
                  active
                    ? "bg-emerald-500 text-slate-950 border-emerald-400"
                    : "bg-slate-950/70 border-white/10 text-slate-300 hover:border-emerald-500/40"
                }`}
              >
                {btn.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="p-3 rounded-2xl bg-slate-900/70 border border-white/10 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <span className="text-xs font-bold text-white">1. Мікроцикл (МКЦ):</span>
          <div className="grid grid-cols-4 gap-1.5">
            {([1, 2, 3, 4] as const).map((mc) => (
              <button
                key={mc}
                type="button"
                onClick={() => selectTarget(mc, selectedInMkc)}
                className={`px-3 py-1.5 rounded-xl text-xs font-black border transition-all ${
                  selectedMkc === mc
                    ? "bg-cyan-500 text-slate-950 border-cyan-400 shadow-sm shadow-cyan-500/20"
                    : "bg-slate-950/80 border-white/10 text-slate-400 hover:text-white"
                }`}
              >
                МКЦ-{mc}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-white">
              2. Номер тренування в МКЦ-{selectedMkc} (1–9):
            </span>
            <span className="text-[11px] font-mono text-emerald-400 font-bold">
              Ціль: #{targetWorkoutNumber}/36 (Тиждень {targetWeek})
            </span>
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-9 gap-1.5">
            {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((inMkc) => {
              const globalNum = (selectedMkc - 1) * 9 + inMkc;
              const isSelected = selectedInMkc === inMkc;
              const isNext = globalNum === nextWorkoutNum;
              const isDone = (trainee.workoutHistory || []).some(
                (w) => Number(w.workoutNumber) === globalNum
              );
              const hasPlan = recommendations.some(
                (r) =>
                  Number(r.workoutNumber) === globalNum ||
                  (Number(r.microcycle) === selectedMkc &&
                    Number(r.workoutInMicrocycle) === inMkc)
              );

              return (
                <button
                  key={inMkc}
                  type="button"
                  onClick={() => selectTarget(selectedMkc, inMkc)}
                  className={`relative p-1.5 rounded-xl border text-center transition-all ${
                    isSelected
                      ? "bg-emerald-500 text-slate-950 border-emerald-400 shadow-md shadow-emerald-500/25"
                      : hasPlan
                      ? "bg-amber-500/15 border-amber-500/40 text-amber-200 hover:border-amber-400"
                      : isDone
                      ? "bg-slate-950/50 border-emerald-500/25 text-slate-400"
                      : "bg-slate-950/80 border-white/10 text-slate-300 hover:border-white/25"
                  }`}
                >
                  <div className="text-xs font-black leading-none">#{inMkc}</div>
                  <div
                    className={`text-[9px] font-mono mt-0.5 ${
                      isSelected ? "text-slate-900 font-bold" : "text-slate-500"
                    }`}
                  >
                    ({globalNum}/36)
                  </div>
                  {(hasPlan || isNext || isDone) && (
                    <span className="absolute -top-1 -right-1 text-[9px] leading-none">
                      {hasPlan ? "🎯" : isNext ? "⚡" : "✅"}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex flex-wrap gap-1.5">
          {latestWorkout && (
            <button
              type="button"
              onClick={handleCopyFromLatest}
              className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-semibold text-cyan-300 flex items-center gap-1"
            >
              <Copy className="h-3 w-3" />
              <span>З останньої (#{latestWorkout.workoutNumber})</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => handleProgressMainLifts(2.5)}
            className="px-2.5 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-[11px] font-bold text-emerald-300 flex items-center gap-1"
          >
            <Sparkles className="h-3 w-3" />
            <span>+2.5 кг (Базові)</span>
          </button>
          <button
            type="button"
            onClick={() => setExercises(buildDefaultPlan(selectedMkc, selectedInMkc, false))}
            className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-medium text-slate-300"
          >
            Скинути до формули МКЦ-{selectedMkc}
          </button>
        </div>
      </div>

      <div className="space-y-2.5">
        {exercises.map((ex, idx) => {
          const exKey = resolveCanonicalExerciseKey(ex.exerciseId || ex.name);
          const lastFact = latestFactsByEx.get(exKey);
          const isSetExpanded = Boolean(expandedPerSet[ex.exerciseId]);
          const isMain = ex.category === "main";

          return (
            <div
              key={ex.exerciseId}
              className="p-3 rounded-2xl border border-white/10 bg-slate-900/75 space-y-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span
                      className={`text-[9px] font-bold px-1.5 py-0.5 rounded uppercase ${
                        isMain
                          ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                          : "bg-cyan-500/15 text-cyan-300 border border-cyan-500/30"
                      }`}
                    >
                      {ex.supersetLabel || "Блок"} • {isMain ? "База" : "Підсобка"}
                    </span>
                    {lastFact && (
                      <span className="text-[10px] font-mono text-slate-400">
                        Ост. факт:{" "}
                        <strong className="text-slate-200">
                          {lastFact.weight} кг × {lastFact.reps}
                        </strong>
                      </span>
                    )}
                  </div>
                  <h5 className="text-xs sm:text-sm font-bold text-white mt-1">{ex.name}</h5>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setExpandedPerSet((p) => ({
                      ...p,
                      [ex.exerciseId]: !p[ex.exerciseId],
                    }))
                  }
                  className="text-[10px] font-semibold text-cyan-400 hover:text-cyan-300 flex items-center gap-0.5 shrink-0 px-2 py-1 rounded-lg bg-white/5 border border-white/10"
                >
                  <Sliders className="h-3 w-3 mr-0.5" />
                  <span>По сетах</span>
                  {isSetExpanded ? (
                    <ChevronUp className="h-3 w-3" />
                  ) : (
                    <ChevronDown className="h-3 w-3" />
                  )}
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="p-2 rounded-xl bg-slate-950/70 border border-white/5 space-y-1">
                  <span className="text-[10px] text-slate-400 font-bold block text-center">
                    Вага (кг)
                  </span>
                  <div className="flex items-center justify-between gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        updateExerciseField(idx, {
                          targetWeight: Math.max(0, ex.targetWeight - 2.5),
                        })
                      }
                      className="h-7 w-6 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 flex items-center justify-center"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={ex.targetWeight}
                      onChange={(e) =>
                        updateExerciseField(idx, {
                          targetWeight: parseFloat(e.target.value) || 0,
                        })
                      }
                      className="w-12 bg-transparent text-center font-mono text-xs sm:text-sm font-black text-emerald-300 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        updateExerciseField(idx, {
                          targetWeight: ex.targetWeight + 2.5,
                        })
                      }
                      className="h-7 w-6 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 flex items-center justify-center"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                <div className="p-2 rounded-xl bg-slate-950/70 border border-white/5 space-y-1">
                  <span className="text-[10px] text-slate-400 font-bold block text-center">
                    Підходів
                  </span>
                  <div className="flex items-center justify-between gap-1">
                    <button
                      type="button"
                      onClick={() => updateExerciseField(idx, { setsCount: ex.setsCount - 1 })}
                      className="h-7 w-6 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 flex items-center justify-center"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <input
                      type="number"
                      min="1"
                      max="10"
                      value={ex.setsCount}
                      onChange={(e) =>
                        updateExerciseField(idx, {
                          setsCount: parseInt(e.target.value, 10) || 1,
                        })
                      }
                      className="w-8 bg-transparent text-center font-mono text-xs sm:text-sm font-black text-white focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => updateExerciseField(idx, { setsCount: ex.setsCount + 1 })}
                      className="h-7 w-6 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 flex items-center justify-center"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                <div className="p-2 rounded-xl bg-slate-950/70 border border-white/5 space-y-1">
                  <span className="text-[10px] text-slate-400 font-bold block text-center">
                    Повторів
                  </span>
                  <div className="flex items-center justify-between gap-1">
                    <button
                      type="button"
                      onClick={() => updateExerciseField(idx, { targetReps: ex.targetReps - 1 })}
                      className="h-7 w-6 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 flex items-center justify-center"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <input
                      type="number"
                      min="1"
                      max="100"
                      value={ex.targetReps}
                      onChange={(e) =>
                        updateExerciseField(idx, {
                          targetReps: parseInt(e.target.value, 10) || 1,
                        })
                      }
                      className="w-8 bg-transparent text-center font-mono text-xs sm:text-sm font-black text-cyan-300 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => updateExerciseField(idx, { targetReps: ex.targetReps + 1 })}
                      className="h-7 w-6 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 flex items-center justify-center"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              </div>

              {isSetExpanded && ex.sets && (
                <div className="pt-2 border-t border-white/5 grid grid-cols-1 sm:grid-cols-2 gap-1.5 animate-in fade-in">
                  {ex.sets.map((s, sIdx) => (
                    <div
                      key={s.setNumber}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-slate-950/80 border border-white/10 text-[11px]"
                    >
                      <span className="font-mono font-bold text-slate-400">
                        Сет #{s.setNumber}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          step="0.5"
                          value={s.targetWeight}
                          onChange={(e) =>
                            updateSingleSet(idx, sIdx, {
                              targetWeight: parseFloat(e.target.value) || 0,
                            })
                          }
                          className="w-12 rounded bg-slate-900 border border-white/10 px-1 py-0.5 text-center font-mono text-emerald-300 font-bold"
                        />
                        <span className="text-slate-500">кг ×</span>
                        <input
                          type="number"
                          value={s.targetReps}
                          onChange={(e) =>
                            updateSingleSet(idx, sIdx, {
                              targetReps: parseInt(e.target.value, 10) || 1,
                            })
                          }
                          className="w-10 rounded bg-slate-900 border border-white/10 px-1 py-0.5 text-center font-mono text-cyan-300 font-bold"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <input
                type="text"
                value={ex.note || ""}
                onChange={(e) => updateExerciseField(idx, { note: e.target.value })}
                placeholder="Підказка до вправи (напр. пауза 1с у нижній точці, чиста техніка)"
                className="w-full rounded-xl bg-slate-950/60 border border-white/5 px-2.5 py-1.5 text-[11px] text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500/40"
              />
            </div>
          );
        })}
      </div>

      <div className="p-3 rounded-2xl bg-slate-900/70 border border-white/10 space-y-3">
        <div className="space-y-1.5">
          <span className="text-xs font-bold text-white flex items-center gap-1.5">
            <Timer className="h-3.5 w-3.5 text-cyan-400" />
            <span>Рекомендований відпочинок між підходами:</span>
          </span>
          <div className="flex flex-wrap gap-1.5">
            {[
              { label: "Стандарт СМТ (30с)", val: null },
              { label: "25с", val: 25 },
              { label: "30с", val: 30 },
              { label: "45с", val: 45 },
              { label: "60с", val: 60 },
            ].map((opt) => (
              <button
                key={String(opt.val)}
                type="button"
                onClick={() => setRestSeconds(opt.val)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all ${
                  restSeconds === opt.val
                    ? "bg-cyan-500 text-slate-950 border-cyan-400"
                    : "bg-slate-950/70 border-white/10 text-slate-300 hover:border-white/25"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1">
          <label className="text-xs font-bold text-white block">
            Загальна рекомендація тренера для цієї сесії:
          </label>
          <textarea
            rows={2}
            value={coachNote}
            onChange={(e) => setCoachNote(e.target.value)}
            placeholder="Наприклад: Робимо фокус на контролі ексцентрики, додай +2.5 кг якщо 1-й підхід зайшов із запасом."
            className="w-full rounded-xl bg-slate-950 border border-white/10 p-2.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500 resize-none"
          />
        </div>

        {Number(trainee.telegramChatId) > 0 && (
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={notifyAthlete}
              onChange={(e) => setNotifyAthlete(e.target.checked)}
              className="h-4 w-4 rounded border-white/20 bg-slate-950 text-emerald-500 focus:ring-0"
            />
            <Send className="h-3.5 w-3.5 text-cyan-400" />
            <span>Надіслати атлету сповіщення в Telegram про новий план</span>
          </label>
        )}

        {saveMessage && (
          <div
            className={`p-2.5 rounded-xl text-xs border flex items-center gap-2 ${
              saveMessage.type === "ok"
                ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
                : "bg-rose-500/15 border-rose-500/30 text-rose-300"
            }`}
          >
            {saveMessage.type === "ok" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{saveMessage.text}</span>
          </div>
        )}

        <Button
          type="button"
          variant="accent"
          size="lg"
          disabled={isSaving}
          onClick={handleSavePlan}
          className="w-full h-10 font-black text-xs bg-gradient-to-r from-emerald-500 to-cyan-500 text-slate-950 flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20"
        >
          <Save className="h-4 w-4" />
          <span>
            {isSaving
              ? "Збереження плану..."
              : `Зберегти план на МКЦ-${selectedMkc} Трен #${selectedInMkc} (#${targetWorkoutNumber}/36)`}
          </span>
        </Button>
      </div>

      {recommendations.length > 0 && (
        <div className="space-y-2 pt-2 border-t border-white/10">
          <h5 className="text-xs font-bold text-slate-300 uppercase tracking-wider px-1">
            Призначені плани для {trainee.alias || trainee.name} ({recommendations.length})
          </h5>
          <div className="space-y-2">
            {recommendations.map((rec) => {
              const summaryText = (rec.plan || [])
                .slice(0, 3)
                .map((p) => `${p.name.split(" ")[0]}: ${p.targetWeight}×${p.targetReps}`)
                .join(" · ");

              return (
                <div
                  key={rec.id}
                  className="p-2.5 rounded-xl border border-white/10 bg-slate-950/60 flex items-center justify-between gap-2"
                >
                  <button
                    type="button"
                    onClick={() => handleJumpTarget(rec.workoutNumber)}
                    className="text-left min-w-0 flex-1 hover:opacity-90"
                  >
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-black text-white">
                        МКЦ-{rec.microcycle} • Трен #{rec.workoutInMicrocycle} (#{rec.workoutNumber}/36)
                      </span>
                      <span
                        className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full border ${
                          rec.status === "completed"
                            ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
                            : rec.status === "applied"
                            ? "bg-cyan-500/15 border-cyan-500/30 text-cyan-300"
                            : "bg-amber-500/15 border-amber-500/30 text-amber-300"
                        }`}
                      >
                        {rec.status === "completed"
                          ? "Виконано"
                          : rec.status === "applied"
                          ? "Підтягнуто"
                          : "Активний 🎯"}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 truncate mt-0.5">{summaryText}</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteRecommendation(rec.id)}
                    className="h-8 w-8 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 flex items-center justify-center shrink-0"
                    title="Видалити план"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
