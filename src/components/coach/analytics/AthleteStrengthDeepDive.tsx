"use client";

import React, { useMemo, useState } from "react";
import {
  Dumbbell,
  ExternalLink,
  Ruler,
  Scale,
  Target,
  TrendingUp,
} from "lucide-react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { TraineeProfile } from "@/lib/store/useCoachStore";
import {
  CORE_EXERCISES,
  computeExerciseProgression,
  computeMuscleBalanceRadar,
  computeTraineeBodyMetrics,
  computeTraineePlanAdherence,
} from "@/lib/analytics/coachAnalytics";

interface AthleteStrengthDeepDiveProps {
  trainees: TraineeProfile[];
  selectedTrainee: TraineeProfile | null;
  onSelectTrainee: (traineeId: string) => void;
  onOpenDetail: (trainee: TraineeProfile) => void;
}

export function AthleteStrengthDeepDive({
  trainees,
  selectedTrainee,
  onSelectTrainee,
  onOpenDetail,
}: AthleteStrengthDeepDiveProps) {
  const [visibleExercises, setVisibleExercises] = useState<Record<string, boolean>>({
    bench_press: true,
    close_grip_bench: true,
    pull_ups: true,
    biceps_curl: false,
    squat: true,
    ohp: false,
  });

  const progressionData = useMemo(
    () => computeExerciseProgression(selectedTrainee),
    [selectedTrainee]
  );

  const radarData = useMemo(
    () => computeMuscleBalanceRadar(selectedTrainee, trainees),
    [selectedTrainee, trainees]
  );

  const bodyMetrics = useMemo(
    () => (selectedTrainee ? computeTraineeBodyMetrics(selectedTrainee) : null),
    [selectedTrainee]
  );

  const adherence = useMemo(
    () => (selectedTrainee ? computeTraineePlanAdherence(selectedTrainee) : null),
    [selectedTrainee]
  );

  const measurementSeries = useMemo(() => {
    if (!selectedTrainee?.measurementHistory?.length) return [];
    return [...selectedTrainee.measurementHistory]
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
      .map((m) => ({
        date: new Date(m.date).toLocaleDateString("uk-UA", {
          day: "2-digit",
          month: "2-digit",
        }),
        weightKg: m.weightKg,
        waistCm: m.waistCm ?? null,
        bicepsCm: m.bicepsCm ?? null,
        chestCm: m.chestCm ?? null,
      }));
  }, [selectedTrainee]);

  const toggleExercise = (key: string) => {
    setVisibleExercises((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  if (!selectedTrainee) {
    return (
      <div className="rounded-3xl border border-white/10 bg-slate-900/80 p-8 text-center text-sm text-slate-400">
        Выберите атлета для анализа силовых показателей и антропометрии.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Athlete Selector Strip */}
      <div className="rounded-2xl border border-white/10 bg-slate-900/80 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
          {trainees
            .filter((t) => t.status !== "blocked")
            .map((t) => {
              const active = t.id === selectedTrainee.id;
              const label = t.alias || t.name.split(" ")[0];
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onSelectTrainee(t.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all border ${
                    active
                      ? "bg-emerald-500/20 border-emerald-500/50 text-emerald-200 shadow-sm"
                      : "bg-white/5 border-white/5 text-slate-300 hover:bg-white/10"
                  }`}
                >
                  {label}
                </button>
              );
            })}
        </div>

        <button
          type="button"
          onClick={() => onOpenDetail(selectedTrainee)}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-xs font-bold shrink-0"
        >
          <span>Карточка и план</span>
          <ExternalLink className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Athlete Summary Strip (Adherence + Body Deltas) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="rounded-2xl border border-white/10 bg-slate-900/80 p-3">
          <div className="text-[10px] text-slate-400 font-semibold flex items-center gap-1">
            <Target className="h-3.5 w-3.5 text-purple-400" />
            Исполнение планов
          </div>
          <div className="mt-1 text-lg font-black text-purple-300 font-mono">
            {adherence?.adherencePct !== null && adherence?.adherencePct !== undefined
              ? `${adherence.adherencePct}%`
              : "—"}
          </div>
          <div className="text-[10px] text-slate-500">
            {adherence?.completed || 0} из {adherence?.assigned || 0} планов
          </div>
        </div>

        <div className="rounded-2xl border border-white/10 bg-slate-900/80 p-3">
          <div className="text-[10px] text-slate-400 font-semibold flex items-center gap-1">
            <Dumbbell className="h-3.5 w-3.5 text-emerald-400" />
            Точность веса (План/Факт)
          </div>
          <div className="mt-1 text-lg font-black text-emerald-300 font-mono">
            {adherence?.avgWeightMatchPct !== null && adherence?.avgWeightMatchPct !== undefined
              ? `${adherence.avgWeightMatchPct}%`
              : "—"}
          </div>
          <div className="text-[10px] text-slate-500">Соответствие весам тренера</div>
        </div>

        <div className="rounded-2xl border border-white/10 bg-slate-900/80 p-3">
          <div className="text-[10px] text-slate-400 font-semibold flex items-center gap-1">
            <Scale className="h-3.5 w-3.5 text-blue-400" />
            Вес тела
          </div>
          <div className="mt-1 text-lg font-black text-white font-mono">
            {bodyMetrics?.latestWeightKg ? `${bodyMetrics.latestWeightKg} кг` : "—"}
          </div>
          <div className="text-[10px] text-slate-400 font-mono">
            Дельта:{" "}
            <span
              className={
                (bodyMetrics?.weightDeltaKg || 0) < 0
                  ? "text-emerald-400"
                  : (bodyMetrics?.weightDeltaKg || 0) > 0
                  ? "text-amber-300"
                  : "text-slate-400"
              }
            >
              {(bodyMetrics?.weightDeltaKg || 0) > 0 ? "+" : ""}
              {bodyMetrics?.weightDeltaKg || 0} кг
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-white/10 bg-slate-900/80 p-3">
          <div className="text-[10px] text-slate-400 font-semibold flex items-center gap-1">
            <Ruler className="h-3.5 w-3.5 text-cyan-400" />
            Талия
          </div>
          <div className="mt-1 text-lg font-black text-cyan-300 font-mono">
            {bodyMetrics?.latestWaistCm ? `${bodyMetrics.latestWaistCm} см` : "—"}
          </div>
          <div className="text-[10px] text-slate-400 font-mono">
            {bodyMetrics?.waistDeltaCm !== null && bodyMetrics?.waistDeltaCm !== undefined
              ? `Дельта: ${bodyMetrics.waistDeltaCm > 0 ? "+" : ""}${bodyMetrics.waistDeltaCm} см`
              : "Нет замеров талии"}
          </div>
        </div>
      </div>

      {/* Strength Progression + Muscle Balance Radar */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Exercise Weight Progression */}
        <div className="lg:col-span-2 rounded-3xl border border-white/10 bg-slate-900/85 p-4 sm:p-5 shadow-xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
            <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-emerald-400" />
              <span>Прогрессия рабочих весов (кг)</span>
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {CORE_EXERCISES.map((ex) => {
                const active = Boolean(visibleExercises[ex.key]);
                return (
                  <button
                    key={ex.key}
                    type="button"
                    onClick={() => toggleExercise(ex.key)}
                    className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition-all flex items-center gap-1 ${
                      active
                        ? "bg-white/10 border-white/25 text-white"
                        : "bg-slate-950/60 border-white/5 text-slate-500"
                    }`}
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: ex.color, opacity: active ? 1 : 0.35 }}
                    />
                    {ex.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          {progressionData.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-xs text-slate-400">
              У атлета пока нет завершённых тренировок с историей упражнений.
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={progressionData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                  <XAxis
                    dataKey="workout"
                    tick={{ fill: "#94a3b8", fontSize: 11 }}
                    axisLine={{ stroke: "rgba(255,255,255,0.1)" }}
                  />
                  <YAxis
                    tick={{ fill: "#94a3b8", fontSize: 11 }}
                    axisLine={{ stroke: "rgba(255,255,255,0.1)" }}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "rgba(2, 6, 23, 0.95)",
                      borderColor: "rgba(255,255,255,0.12)",
                      borderRadius: "12px",
                      fontSize: "12px",
                    }}
                  />
                  {CORE_EXERCISES.filter((ex) => visibleExercises[ex.key]).map((ex) => (
                    <Line
                      key={ex.key}
                      type="monotone"
                      dataKey={ex.key}
                      name={ex.shortLabel}
                      stroke={ex.color}
                      strokeWidth={2.2}
                      dot={{ r: 3 }}
                      connectNulls
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Muscle Balance Radar */}
        <div className="rounded-3xl border border-white/10 bg-slate-900/85 p-4 sm:p-5 shadow-xl">
          <div className="mb-2">
            <h3 className="text-sm font-bold text-white">Баланс сил vs Команда</h3>
            <p className="text-[11px] text-slate-400">
              Нормированный профиль последних рабочих весов
            </p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart data={radarData} cx="50%" cy="50%" outerRadius="72%">
                <PolarGrid stroke="rgba(255,255,255,0.1)" />
                <PolarAngleAxis
                  dataKey="subject"
                  tick={{ fill: "#cbd5e1", fontSize: 10 }}
                />
                <PolarRadiusAxis domain={[0, 100]} tick={false} axisLine={false} />
                <Radar
                  name="Атлет"
                  dataKey="athleteNorm"
                  stroke="#10b981"
                  fill="#10b981"
                  fillOpacity={0.32}
                />
                <Radar
                  name="Среднее по команде"
                  dataKey="teamAvgNorm"
                  stroke="#38bdf8"
                  fill="#38bdf8"
                  fillOpacity={0.14}
                />
                <Legend wrapperStyle={{ fontSize: "11px" }} />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const row = payload[0].payload;
                    return (
                      <div className="rounded-xl border border-white/15 bg-slate-950/95 p-2 text-xs shadow-xl">
                        <div className="font-bold text-white">{row.subject}</div>
                        <div className="text-emerald-300 font-mono">
                          Атлет: {row.athleteWeight} кг
                        </div>
                        <div className="text-sky-300 font-mono">
                          Команда (ср.): {row.teamAvgWeight} кг
                        </div>
                      </div>
                    );
                  }}
                />
              </RadarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Body Weight & Measurements Analytics */}
      <div className="rounded-3xl border border-white/10 bg-slate-900/85 p-4 sm:p-5 shadow-xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
              <Scale className="h-4 w-4 text-blue-400" />
              <span>Аналитика веса тела и замеров</span>
            </h3>
            <p className="text-[11px] text-slate-400">
              Динамика веса (кг) и обхвата талии (см) + изменения по ключевым обхватам
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 h-56">
            {measurementSeries.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                Замеры тела ещё не внесены.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={measurementSeries} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                  <XAxis
                    dataKey="date"
                    tick={{ fill: "#94a3b8", fontSize: 11 }}
                    axisLine={{ stroke: "rgba(255,255,255,0.1)" }}
                  />
                  <YAxis
                    yAxisId="left"
                    domain={["dataMin - 2", "dataMax + 2"]}
                    tick={{ fill: "#60a5fa", fontSize: 11 }}
                    axisLine={{ stroke: "rgba(255,255,255,0.1)" }}
                  />
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    domain={["dataMin - 2", "dataMax + 2"]}
                    tick={{ fill: "#34d399", fontSize: 11 }}
                    axisLine={{ stroke: "rgba(255,255,255,0.1)" }}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "rgba(2, 6, 23, 0.95)",
                      borderColor: "rgba(255,255,255,0.12)",
                      borderRadius: "12px",
                      fontSize: "12px",
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: "11px" }} />
                  <Line
                    yAxisId="left"
                    type="monotone"
                    dataKey="weightKg"
                    name="Вес (кг)"
                    stroke="#60a5fa"
                    strokeWidth={2.5}
                    dot={{ r: 3.5 }}
                  />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="waistCm"
                    name="Талия (см)"
                    stroke="#34d399"
                    strokeWidth={2.2}
                    dot={{ r: 3 }}
                    connectNulls
                  />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>

          {/* Circumference Delta Cards */}
          <div className="grid grid-cols-2 gap-2.5 content-start">
            {[
              {
                label: "Талия",
                val: bodyMetrics?.latestWaistCm,
                delta: bodyMetrics?.waistDeltaCm,
                preferNegative: true,
              },
              {
                label: "Грудь",
                val: bodyMetrics?.latestChestCm,
                delta: bodyMetrics?.chestDeltaCm,
                preferNegative: false,
              },
              {
                label: "Бицепс",
                val: bodyMetrics?.latestBicepsCm,
                delta: bodyMetrics?.bicepsDeltaCm,
                preferNegative: false,
              },
              {
                label: "Бедро",
                val: bodyMetrics?.latestThighCm,
                delta: bodyMetrics?.thighDeltaCm,
                preferNegative: false,
              },
            ].map((item) => {
              const hasDelta = item.delta !== null && item.delta !== undefined && item.delta !== 0;
              const isGood =
                hasDelta &&
                (item.preferNegative ? (item.delta as number) < 0 : (item.delta as number) > 0);
              return (
                <div
                  key={item.label}
                  className="p-3 rounded-2xl bg-white/5 border border-white/10 space-y-1"
                >
                  <div className="text-[11px] text-slate-400 font-semibold">{item.label}</div>
                  <div className="text-base font-black text-white font-mono">
                    {item.val !== null && item.val !== undefined ? `${item.val} см` : "—"}
                  </div>
                  <div
                    className={`text-[10px] font-mono font-bold ${
                      !hasDelta
                        ? "text-slate-500"
                        : isGood
                        ? "text-emerald-400"
                        : "text-amber-300"
                    }`}
                  >
                    {item.delta !== null && item.delta !== undefined
                      ? `${item.delta > 0 ? "+" : ""}${item.delta} см`
                      : "Нет данных"}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
