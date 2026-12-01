"use client";

import React from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Dumbbell,
  Flame,
  Scale,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  Trophy,
  Zap,
} from "lucide-react";
import {
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import {
  CoachInsight,
  RetentionSegment,
  TeamBodyOverview,
  TeamPeriodMetrics,
  TraineeRetentionMetrics,
  WeeklyHeatmapCell,
} from "@/lib/analytics/coachAnalytics";

interface TeamPulseSectionProps {
  periodMetrics: TeamPeriodMetrics;
  retentionList: TraineeRetentionMetrics[];
  insights: CoachInsight[];
  bodyOverview: TeamBodyOverview;
  heatmapCells: WeeklyHeatmapCell[];
  onSelectTraineeForDeepDive: (traineeId: string) => void;
}

const SEGMENT_COLORS: Record<RetentionSegment, string> = {
  star: "#10b981",
  plateau: "#f59e0b",
  churn_risk: "#f43f5e",
  onboarding: "#38bdf8",
};

const DAY_LABELS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];

function DeltaBadge({
  value,
  suffix = "%",
}: {
  value: number | null;
  suffix?: string;
}) {
  if (value === null) return null;
  const positive = value > 0;
  const zero = value === 0;
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
        zero
          ? "bg-slate-800 text-slate-400"
          : positive
          ? "bg-emerald-500/15 text-emerald-300"
          : "bg-rose-500/15 text-rose-300"
      }`}
    >
      {positive ? (
        <TrendingUp className="h-2.5 w-2.5" />
      ) : !zero ? (
        <TrendingDown className="h-2.5 w-2.5" />
      ) : null}
      {positive ? "+" : ""}
      {value}
      {suffix}
    </span>
  );
}

export function TeamPulseSection({
  periodMetrics,
  retentionList,
  insights,
  bodyOverview,
  heatmapCells,
  onSelectTraineeForDeepDive,
}: TeamPulseSectionProps) {
  const scatterData = retentionList.map((r) => ({
    id: r.id,
    name: r.shortName,
    x: r.workoutsPerWeek,
    y: r.athleticScore,
    z: Math.max(500, r.totalTonnage),
    segment: r.segment,
    segmentLabel: r.segmentLabel,
    tonnageTrendPct: r.tonnageTrendPct,
    daysSince: r.daysSinceLastWorkout,
  }));

  const weeksCount = Math.max(1, Math.ceil(heatmapCells.length / 7));
  const maxCellCount = Math.max(1, ...heatmapCells.map((c) => c.count));

  return (
    <div className="space-y-4">
      {/* 1. KPI STRIP WITH PERIOD DELTAS */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5 sm:gap-3">
        <div className="rounded-2xl border border-emerald-500/20 bg-slate-900/80 p-3.5 shadow-lg">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] font-semibold text-slate-400 flex items-center gap-1">
              <Dumbbell className="h-3.5 w-3.5 text-emerald-400" />
              Тоннаж
            </span>
            <DeltaBadge value={periodMetrics.tonnageDeltaPct} />
          </div>
          <div className="mt-1.5 text-lg sm:text-xl font-black text-white font-mono">
            {periodMetrics.totalTonnage >= 1000
              ? `${(periodMetrics.totalTonnage / 1000).toFixed(1)} т`
              : `${periodMetrics.totalTonnage} кг`}
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">
            {periodMetrics.workoutsCount} тренировок
          </div>
        </div>

        <div className="rounded-2xl border border-amber-500/20 bg-slate-900/80 p-3.5 shadow-lg">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] font-semibold text-slate-400 flex items-center gap-1">
              <Trophy className="h-3.5 w-3.5 text-amber-400" />
              Средний Score
            </span>
            <DeltaBadge value={periodMetrics.scoreDelta} suffix="" />
          </div>
          <div className="mt-1.5 text-lg sm:text-xl font-black text-amber-300 font-mono">
            {periodMetrics.avgScore}
            <span className="text-xs text-slate-400 font-normal"> / 100</span>
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">
            Активных: {periodMetrics.activeAthletesCount}
          </div>
        </div>

        <div className="rounded-2xl border border-cyan-500/20 bg-slate-900/80 p-3.5 shadow-lg">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] font-semibold text-slate-400 flex items-center gap-1">
              <Zap className="h-3.5 w-3.5 text-cyan-400" />
              Плотность
            </span>
            <DeltaBadge value={periodMetrics.powerDeltaPct} />
          </div>
          <div className="mt-1.5 text-lg sm:text-xl font-black text-cyan-300 font-mono">
            {periodMetrics.avgPower}
            <span className="text-xs text-slate-400 font-normal"> кг/мин</span>
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">Средняя по периоду</div>
        </div>

        <div className="rounded-2xl border border-purple-500/20 bg-slate-900/80 p-3.5 shadow-lg">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] font-semibold text-slate-400 flex items-center gap-1">
              <Target className="h-3.5 w-3.5 text-purple-400" />
              Исполнение планов
            </span>
          </div>
          <div className="mt-1.5 text-lg sm:text-xl font-black text-purple-300 font-mono">
            {periodMetrics.adherencePct !== null ? `${periodMetrics.adherencePct}%` : "—"}
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">
            Выполнено {periodMetrics.completedPlansCount} из {periodMetrics.assignedPlansCount}
          </div>
        </div>

        <div className="col-span-2 lg:col-span-1 rounded-2xl border border-blue-500/20 bg-slate-900/80 p-3.5 shadow-lg">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] font-semibold text-slate-400 flex items-center gap-1">
              <Scale className="h-3.5 w-3.5 text-blue-400" />
              Вес / Талия команды
            </span>
          </div>
          <div className="mt-1.5 text-base sm:text-lg font-black text-white font-mono">
            {bodyOverview.avgWeightDeltaKg !== null
              ? `${bodyOverview.avgWeightDeltaKg > 0 ? "+" : ""}${bodyOverview.avgWeightDeltaKg} кг`
              : "—"}
            <span className="text-slate-500 mx-1">/</span>
            <span className="text-emerald-300">
              {bodyOverview.avgWaistDeltaCm !== null
                ? `${bodyOverview.avgWaistDeltaCm > 0 ? "+" : ""}${bodyOverview.avgWaistDeltaCm} см`
                : "—"}
            </span>
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">
            Замеры у {bodyOverview.trackedCount} атлетов
          </div>
        </div>
      </div>

      {/* 2. SCATTER MATRIX + ANALYST INSIGHTS */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Scatter Matrix: Regularity x Score */}
        <div className="lg:col-span-2 rounded-3xl border border-white/10 bg-gradient-to-br from-slate-900/90 via-slate-950 to-slate-900/90 p-4 sm:p-5 shadow-xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                <Activity className="h-4 w-4 text-emerald-400" />
                <span>Матрица: Регулярность × Результат</span>
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Ось X: тренировок/нед (4 нед) • Ось Y: Athletic Score • Размер: тоннаж
              </p>
            </div>
            <div className="flex flex-wrap gap-2 text-[10px]">
              <span className="inline-flex items-center gap-1 text-emerald-300">
                <span className="h-2 w-2 rounded-full bg-emerald-500" /> Прогресс
              </span>
              <span className="inline-flex items-center gap-1 text-amber-300">
                <span className="h-2 w-2 rounded-full bg-amber-500" /> Плато
              </span>
              <span className="inline-flex items-center gap-1 text-rose-300">
                <span className="h-2 w-2 rounded-full bg-rose-500" /> Риск оттока
              </span>
              <span className="inline-flex items-center gap-1 text-sky-300">
                <span className="h-2 w-2 rounded-full bg-sky-400" /> Старт
              </span>
            </div>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 10, right: 16, bottom: 10, left: -16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                <XAxis
                  type="number"
                  dataKey="x"
                  name="Трен/нед"
                  domain={[0, "dataMax + 0.5"]}
                  tick={{ fill: "#94a3b8", fontSize: 11 }}
                  axisLine={{ stroke: "rgba(255,255,255,0.1)" }}
                />
                <YAxis
                  type="number"
                  dataKey="y"
                  name="Score"
                  domain={[0, 100]}
                  tick={{ fill: "#94a3b8", fontSize: 11 }}
                  axisLine={{ stroke: "rgba(255,255,255,0.1)" }}
                />
                <ZAxis type="number" dataKey="z" range={[60, 380]} />
                <ReferenceLine
                  x={1.5}
                  stroke="rgba(255,255,255,0.18)"
                  strokeDasharray="4 4"
                />
                <ReferenceLine
                  y={65}
                  stroke="rgba(255,255,255,0.18)"
                  strokeDasharray="4 4"
                />
                <Tooltip
                  cursor={{ strokeDasharray: "3 3", stroke: "rgba(255,255,255,0.2)" }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const d = payload[0].payload;
                    return (
                      <div className="rounded-xl border border-white/15 bg-slate-950/95 p-2.5 text-xs shadow-xl space-y-1">
                        <div className="font-bold text-white">{d.name}</div>
                        <div className="text-[11px] text-slate-300">
                          Сегмент:{" "}
                          <span
                            className="font-bold"
                            style={{ color: SEGMENT_COLORS[d.segment as RetentionSegment] }}
                          >
                            {d.segmentLabel}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono">
                          Частота: {d.x} трен/нед • Score: {d.y}/100
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono">
                          Пауза: {d.daysSince} дн.
                          {d.tonnageTrendPct !== null
                            ? ` • Тренд: ${d.tonnageTrendPct > 0 ? "+" : ""}${d.tonnageTrendPct}%`
                            : ""}
                        </div>
                      </div>
                    );
                  }}
                />
                <Scatter
                  data={scatterData}
                  onClick={(node: { payload?: { id?: string } }) => {
                    const targetId = node?.payload?.id;
                    if (targetId) onSelectTraineeForDeepDive(targetId);
                  }}
                  className="cursor-pointer"
                >
                  {scatterData.map((entry) => (
                    <Cell
                      key={entry.id}
                      fill={SEGMENT_COLORS[entry.segment]}
                      fillOpacity={0.85}
                      stroke="#0f172a"
                      strokeWidth={1.5}
                    />
                  ))}
                </Scatter>
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Actionable Insights Panel */}
        <div className="rounded-3xl border border-white/10 bg-gradient-to-br from-slate-900/90 via-slate-950 to-slate-900/90 p-4 sm:p-5 shadow-xl flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-amber-400" />
              <span>Инсайты дата-аналитика</span>
            </h3>
            <span className="text-[10px] font-mono text-slate-400">
              {insights.length} событий
            </span>
          </div>

          {insights.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-6 text-slate-400 text-xs">
              <CheckCircle2 className="h-7 w-7 text-emerald-400 mb-2 opacity-80" />
              Все показатели в норме — критических аномалий нет.
            </div>
          ) : (
            <div className="space-y-2 overflow-y-auto max-h-64 pr-1">
              {insights.map((ins) => {
                const badgeStyle =
                  ins.severity === "danger"
                    ? "border-rose-500/30 bg-rose-500/10 text-rose-200"
                    : ins.severity === "warning"
                    ? "border-amber-500/30 bg-amber-500/10 text-amber-200"
                    : "border-emerald-500/30 bg-emerald-500/10 text-emerald-200";
                return (
                  <button
                    key={ins.id}
                    type="button"
                    onClick={() => onSelectTraineeForDeepDive(ins.traineeId)}
                    className={`w-full text-left p-2.5 rounded-2xl border transition-all hover:brightness-110 ${badgeStyle}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-white truncate">
                        {ins.traineeName}
                      </span>
                      <span className="text-[10px] font-bold uppercase shrink-0 flex items-center gap-1">
                        {ins.severity === "danger" && <AlertTriangle className="h-3 w-3" />}
                        {ins.severity === "positive" && <Flame className="h-3 w-3" />}
                        {ins.title}
                      </span>
                    </div>
                    <p className="text-[11px] opacity-90 mt-0.5 leading-snug">{ins.detail}</p>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* 3. WEEKLY ACTIVITY HEATMAP + TEAM BODY RECOMPOSITION */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-3xl border border-white/10 bg-slate-900/80 p-4 sm:p-5 shadow-xl">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="text-sm font-bold text-white">
                Тепловая карта активности команды (8 недель)
              </h3>
              <p className="text-[11px] text-slate-400">
                Интенсивность тренировок по дням недели (наведите для деталей)
              </p>
            </div>
            <div className="flex items-center gap-1 text-[10px] text-slate-400">
              <span>Меньше</span>
              <span className="h-2.5 w-2.5 rounded bg-slate-800 border border-white/5" />
              <span className="h-2.5 w-2.5 rounded bg-emerald-900/80" />
              <span className="h-2.5 w-2.5 rounded bg-emerald-600/80" />
              <span className="h-2.5 w-2.5 rounded bg-emerald-400" />
              <span>Больше</span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <div className="inline-grid grid-flow-col gap-1.5 min-w-full">
              {/* Day labels column */}
              <div className="grid grid-rows-7 gap-1.5 pr-1">
                {DAY_LABELS.map((day) => (
                  <div
                    key={day}
                    className="h-5 flex items-center text-[10px] font-mono text-slate-400"
                  >
                    {day}
                  </div>
                ))}
              </div>

              {Array.from({ length: weeksCount }).map((_, wIdx) => (
                <div key={wIdx} className="grid grid-rows-7 gap-1.5 flex-1">
                  {heatmapCells
                    .filter((c) => c.weekIndex === wIdx)
                    .map((cell) => {
                      const ratio = cell.count / maxCellCount;
                      const bgClass =
                        cell.count === 0
                          ? "bg-slate-800/70 border-white/5"
                          : ratio < 0.35
                          ? "bg-emerald-900/75 border-emerald-700/40"
                          : ratio < 0.7
                          ? "bg-emerald-600/80 border-emerald-500/40"
                          : "bg-emerald-400 border-emerald-300/60";
                      return (
                        <div
                          key={cell.dateKey}
                          title={`${cell.label}: ${cell.count} трен., ${cell.tonnageKg.toLocaleString("uk-UA")} кг`}
                          className={`h-5 min-w-[22px] rounded-md border transition-transform hover:scale-105 ${bgClass}`}
                        />
                      );
                    })}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Team Body & Recomposition Leaders */}
        <div className="rounded-3xl border border-white/10 bg-slate-900/80 p-4 sm:p-5 shadow-xl">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
              <Scale className="h-4 w-4 text-blue-400" />
              <span>Динамика веса и замеров</span>
            </h3>
            <span className="text-[10px] font-mono text-slate-400">
              {bodyOverview.trackedCount} с замерами
            </span>
          </div>

          {bodyOverview.recompLeaders.length === 0 ? (
            <div className="text-xs text-slate-400 py-6 text-center">
              Недостаточно замеров тела для расчёта динамики.
            </div>
          ) : (
            <div className="space-y-2">
              {bodyOverview.recompLeaders.map((leader) => (
                <button
                  key={leader.id}
                  type="button"
                  onClick={() => onSelectTraineeForDeepDive(leader.id)}
                  className="w-full p-2.5 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/5 flex items-center justify-between gap-2 text-left transition-colors"
                >
                  <span className="text-xs font-bold text-white truncate">
                    {leader.name}
                  </span>
                  <div className="flex items-center gap-2 font-mono text-[11px] shrink-0">
                    <span className="text-slate-300">
                      Вес: {leader.weightDeltaKg > 0 ? "+" : ""}
                      {leader.weightDeltaKg} кг
                    </span>
                    {leader.waistDeltaCm !== null && (
                      <span
                        className={
                          leader.waistDeltaCm <= 0 ? "text-emerald-400 font-bold" : "text-amber-300"
                        }
                      >
                        Талия: {leader.waistDeltaCm > 0 ? "+" : ""}
                        {leader.waistDeltaCm} см
                      </span>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
