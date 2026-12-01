import { TraineeProfile } from "@/lib/store/useCoachStore";
import { resolveCanonicalExerciseKey } from "@/lib/smt/calculator";

export type AnalyticsTimeRange = "all" | "30d" | "7d";
export type RetentionSegment = "star" | "plateau" | "churn_risk" | "onboarding";

export const CORE_EXERCISES = [
  { key: "bench_press", shortLabel: "Жим лежа", color: "#10b981" },
  { key: "close_grip_bench", shortLabel: "Жим узким", color: "#38bdf8" },
  { key: "pull_ups", shortLabel: "Подтягивания", color: "#f59e0b" },
  { key: "biceps_curl", shortLabel: "Бицепс", color: "#a855f7" },
  { key: "squat", shortLabel: "Приседания", color: "#f43f5e" },
  { key: "ohp", shortLabel: "Арм. жим", color: "#06b6d4" },
] as const;

export interface TeamPeriodMetrics {
  totalTonnage: number;
  tonnageDeltaPct: number | null;
  workoutsCount: number;
  workoutsDeltaPct: number | null;
  avgScore: number;
  scoreDelta: number | null;
  avgPower: number;
  powerDeltaPct: number | null;
  adherencePct: number | null;
  assignedPlansCount: number;
  completedPlansCount: number;
  activeAthletesCount: number;
}

export interface TraineeBodyMetrics {
  latestWeightKg: number;
  weightDeltaKg: number;
  latestWaistCm: number | null;
  waistDeltaCm: number | null;
  latestChestCm: number | null;
  chestDeltaCm: number | null;
  latestBicepsCm: number | null;
  bicepsDeltaCm: number | null;
  latestThighCm: number | null;
  thighDeltaCm: number | null;
  measurementsCount: number;
}

export interface TraineeRetentionMetrics {
  id: string;
  name: string;
  shortName: string;
  username: string;
  microcycle: number;
  totalWorkouts: number;
  workoutsPerWeek: number;
  daysSinceLastWorkout: number;
  tonnageTrendPct: number | null;
  athleticScore: number;
  totalTonnage: number;
  avgPower: number;
  segment: RetentionSegment;
  segmentLabel: string;
  adherencePct: number | null;
  body: TraineeBodyMetrics;
}

export interface CoachInsight {
  id: string;
  traineeId: string;
  traineeName: string;
  severity: "danger" | "warning" | "positive" | "info";
  title: string;
  detail: string;
}

export interface TeamBodyOverview {
  trackedCount: number;
  avgWeightDeltaKg: number | null;
  avgWaistDeltaCm: number | null;
  recompLeaders: Array<{
    id: string;
    name: string;
    weightDeltaKg: number;
    waistDeltaCm: number | null;
  }>;
}

export interface WeeklyHeatmapCell {
  dateKey: string;
  label: string;
  weekIndex: number;
  dayIndex: number; // 0 = Mon .. 6 = Sun
  count: number;
  tonnageKg: number;
}

function pctChange(current: number, previous: number): number | null {
  if (previous <= 0) return current > 0 ? 100 : null;
  return Math.round(((current - previous) / previous) * 100);
}

function getShortName(t: TraineeProfile): string {
  if (t.alias) return t.alias;
  const parts = String(t.name || "Атлет").trim().split(/\s+/);
  return parts[0] + (parts[1] ? ` ${parts[1][0]}.` : "");
}

export function computeTraineeBodyMetrics(t: TraineeProfile): TraineeBodyMetrics {
  const sorted = [...(t.measurementHistory || [])].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  );

  const first = sorted[0];
  const latest = sorted[sorted.length - 1];

  const computeDelta = (
    getter: (m: NonNullable<typeof first>) => number | undefined
  ): { latestVal: number | null; delta: number | null } => {
    const valid = sorted
      .map((m) => getter(m))
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v) && v > 0);
    if (valid.length === 0) return { latestVal: null, delta: null };
    const latestVal = valid[valid.length - 1];
    const delta =
      valid.length >= 2 ? Math.round((latestVal - valid[0]) * 10) / 10 : 0;
    return { latestVal, delta };
  };

  const waist = computeDelta((m) => m.waistCm);
  const chest = computeDelta((m) => m.chestCm);
  const biceps = computeDelta((m) => m.bicepsCm);
  const thigh = computeDelta((m) => m.thighCm);

  const latestWeightKg = latest?.weightKg || t.weightKg || 0;
  const weightDeltaKg =
    sorted.length >= 2 && first?.weightKg
      ? Math.round((latestWeightKg - first.weightKg) * 10) / 10
      : Math.round((t.weightDeltaKg || 0) * 10) / 10;

  return {
    latestWeightKg,
    weightDeltaKg,
    latestWaistCm: waist.latestVal,
    waistDeltaCm: waist.delta,
    latestChestCm: chest.latestVal,
    chestDeltaCm: chest.delta,
    latestBicepsCm: biceps.latestVal,
    bicepsDeltaCm: biceps.delta,
    latestThighCm: thigh.latestVal,
    thighDeltaCm: thigh.delta,
    measurementsCount: sorted.length,
  };
}

export function computePlanAdherence(trainees: TraineeProfile[]): {
  adherencePct: number | null;
  assignedPlansCount: number;
  completedPlansCount: number;
} {
  let assigned = 0;
  let completed = 0;
  for (const t of trainees) {
    if (t.status === "blocked") continue;
    for (const r of t.recommendations || []) {
      if (r.status === "archived") continue;
      assigned++;
      if (r.status === "completed") completed++;
    }
  }
  return {
    adherencePct: assigned > 0 ? Math.round((completed / assigned) * 100) : null,
    assignedPlansCount: assigned,
    completedPlansCount: completed,
  };
}

export function computeTraineePlanAdherence(t: TraineeProfile): {
  assigned: number;
  completed: number;
  adherencePct: number | null;
  avgWeightMatchPct: number | null;
} {
  const recs = (t.recommendations || []).filter((r) => r.status !== "archived");
  const completedRecs = recs.filter((r) => r.status === "completed");

  const matchRatios: number[] = [];
  for (const rec of completedRecs) {
    const log = (t.workoutHistory || []).find(
      (w) =>
        Number(w.workoutNumber) === Number(rec.workoutNumber) &&
        Number(w.microcycle) === Number(rec.microcycle)
    );
    if (!log || !Array.isArray(log.exercises)) continue;

    for (const planEx of rec.plan || []) {
      if (!planEx.targetWeight || planEx.targetWeight <= 0) continue;
      const planKey = resolveCanonicalExerciseKey(planEx.exerciseId || planEx.name);
      const actualEx = log.exercises.find(
        (ex) => resolveCanonicalExerciseKey(ex.name) === planKey
      );
      if (actualEx && actualEx.weight > 0) {
        matchRatios.push(Math.min(130, (actualEx.weight / planEx.targetWeight) * 100));
      }
    }
  }

  const avgWeightMatchPct =
    matchRatios.length > 0
      ? Math.round(matchRatios.reduce((s, v) => s + v, 0) / matchRatios.length)
      : null;

  return {
    assigned: recs.length,
    completed: completedRecs.length,
    adherencePct: recs.length > 0 ? Math.round((completedRecs.length / recs.length) * 100) : null,
    avgWeightMatchPct,
  };
}

export function computeTeamPeriodMetrics(
  trainees: TraineeProfile[],
  timeRange: AnalyticsTimeRange,
  nowMs: number = Date.now()
): TeamPeriodMetrics {
  const activeTrainees = trainees.filter((t) => t.status !== "blocked");
  const windowDays = timeRange === "7d" ? 7 : timeRange === "30d" ? 30 : 0;
  const currentStart = windowDays > 0 ? nowMs - windowDays * 86400 * 1000 : 0;
  const prevStart = windowDays > 0 ? nowMs - windowDays * 2 * 86400 * 1000 : 0;

  let curTonnage = 0;
  let prevTonnage = 0;
  let curCount = 0;
  let prevCount = 0;
  let curPowerSum = 0;
  let prevPowerSum = 0;
  let curScoreSum = 0;
  let prevScoreSum = 0;

  for (const t of activeTrainees) {
    for (const w of t.workoutHistory || []) {
      const ts = new Date(w.date).getTime();
      if (windowDays === 0 || ts >= currentStart) {
        curTonnage += w.tonnageKg || 0;
        curPowerSum += w.powerKgPerMin || 0;
        curScoreSum += w.athleticScore || 0;
        curCount++;
      } else if (ts >= prevStart && ts < currentStart) {
        prevTonnage += w.tonnageKg || 0;
        prevPowerSum += w.powerKgPerMin || 0;
        prevScoreSum += w.athleticScore || 0;
        prevCount++;
      }
    }
  }

  const nonLead = activeTrainees.filter((t) => t.status !== "new_lead");
  const fallbackAvgScore =
    nonLead.length > 0
      ? Math.round(nonLead.reduce((s, t) => s + (t.athleticScore || 0), 0) / nonLead.length)
      : 0;

  const avgPower = curCount > 0 ? Math.round(curPowerSum / curCount) : 0;
  const prevAvgPower = prevCount > 0 ? Math.round(prevPowerSum / prevCount) : 0;
  const avgScore = curCount > 0 ? Math.round(curScoreSum / curCount) : fallbackAvgScore;
  const prevAvgScore = prevCount > 0 ? Math.round(prevScoreSum / prevCount) : 0;

  const adherence = computePlanAdherence(activeTrainees);

  return {
    totalTonnage: Math.round(curTonnage),
    tonnageDeltaPct: windowDays > 0 ? pctChange(curTonnage, prevTonnage) : null,
    workoutsCount: curCount,
    workoutsDeltaPct: windowDays > 0 ? pctChange(curCount, prevCount) : null,
    avgScore,
    scoreDelta: windowDays > 0 && prevCount > 0 ? avgScore - prevAvgScore : null,
    avgPower,
    powerDeltaPct: windowDays > 0 && prevCount > 0 ? pctChange(avgPower, prevAvgPower) : null,
    adherencePct: adherence.adherencePct,
    assignedPlansCount: adherence.assignedPlansCount,
    completedPlansCount: adherence.completedPlansCount,
    activeAthletesCount: nonLead.length,
  };
}

export function computeTraineeRetentionMetrics(
  trainees: TraineeProfile[],
  nowMs: number = Date.now()
): TraineeRetentionMetrics[] {
  const fourWeeksAgo = nowMs - 28 * 86400 * 1000;

  return trainees
    .filter((t) => t.status !== "blocked")
    .map((t) => {
      const history = [...(t.workoutHistory || [])].sort(
        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
      );
      const recentWorkouts = history.filter(
        (w) => new Date(w.date).getTime() >= fourWeeksAgo
      );
      const workoutsPerWeek = Math.round((recentWorkouts.length / 4) * 10) / 10;

      const lastTs = history[0]
        ? new Date(history[0].date).getTime()
        : new Date(t.lastWorkoutDate || nowMs).getTime();
      const daysSinceLastWorkout = Math.max(
        0,
        Math.floor((nowMs - lastTs) / (86400 * 1000))
      );

      // Compare last 3 workouts vs previous 3 workouts
      let tonnageTrendPct: number | null = null;
      if (history.length >= 4) {
        const recentSlice = history.slice(0, Math.min(3, Math.floor(history.length / 2)));
        const prevSlice = history.slice(recentSlice.length, recentSlice.length * 2);
        const recentAvg =
          recentSlice.reduce((s, w) => s + (w.tonnageKg || 0), 0) / recentSlice.length;
        const prevAvg =
          prevSlice.reduce((s, w) => s + (w.tonnageKg || 0), 0) / prevSlice.length;
        tonnageTrendPct = pctChange(recentAvg, prevAvg);
      }

      const totalTonnage = history.reduce((s, w) => s + (w.tonnageKg || 0), 0);
      const avgPower =
        history.length > 0
          ? Math.round(history.reduce((s, w) => s + (w.powerKgPerMin || 0), 0) / history.length)
          : 0;

      let segment: RetentionSegment = "star";
      let segmentLabel = "Прогресс";

      if (t.status === "new_lead" || history.length < 2) {
        segment = "onboarding";
        segmentLabel = "Старт / Лид";
      } else if (
        t.status === "needs_attention" ||
        daysSinceLastWorkout >= 6 ||
        workoutsPerWeek < 1
      ) {
        segment = "churn_risk";
        segmentLabel = "Риск оттока";
      } else if (tonnageTrendPct !== null && tonnageTrendPct <= 0 && workoutsPerWeek >= 1.5) {
        segment = "plateau";
        segmentLabel = "Плато";
      }

      const adherence = computeTraineePlanAdherence(t);
      const body = computeTraineeBodyMetrics(t);

      return {
        id: t.id,
        name: t.alias || t.name,
        shortName: getShortName(t),
        username: t.username,
        microcycle: t.currentMicrocycle || 1,
        totalWorkouts: t.totalWorkouts || history.length,
        workoutsPerWeek,
        daysSinceLastWorkout,
        tonnageTrendPct,
        athleticScore: t.athleticScore || 0,
        totalTonnage: Math.round(totalTonnage),
        avgPower,
        segment,
        segmentLabel,
        adherencePct: adherence.adherencePct,
        body,
      };
    });
}

export function computeTeamBodyOverview(
  retentionList: TraineeRetentionMetrics[]
): TeamBodyOverview {
  const withMeasurements = retentionList.filter((r) => r.body.measurementsCount > 0);
  const weightDeltas = withMeasurements.map((r) => r.body.weightDeltaKg);
  const waistDeltas = withMeasurements
    .map((r) => r.body.waistDeltaCm)
    .filter((v): v is number => v !== null);

  const avgWeightDeltaKg =
    weightDeltas.length > 0
      ? Math.round(
          (weightDeltas.reduce((s, v) => s + v, 0) / weightDeltas.length) * 10
        ) / 10
      : null;

  const avgWaistDeltaCm =
    waistDeltas.length > 0
      ? Math.round(
          (waistDeltas.reduce((s, v) => s + v, 0) / waistDeltas.length) * 10
        ) / 10
      : null;

  const recompLeaders = withMeasurements
    .filter(
      (r) =>
        (r.body.waistDeltaCm !== null && r.body.waistDeltaCm < 0) ||
        r.body.weightDeltaKg !== 0
    )
    .sort((a, b) => (a.body.waistDeltaCm ?? 0) - (b.body.waistDeltaCm ?? 0))
    .slice(0, 3)
    .map((r) => ({
      id: r.id,
      name: r.shortName,
      weightDeltaKg: r.body.weightDeltaKg,
      waistDeltaCm: r.body.waistDeltaCm,
    }));

  return {
    trackedCount: withMeasurements.length,
    avgWeightDeltaKg,
    avgWaistDeltaCm,
    recompLeaders,
  };
}

export function generateCoachInsights(
  retentionList: TraineeRetentionMetrics[]
): CoachInsight[] {
  const insights: CoachInsight[] = [];

  for (const r of retentionList) {
    if (r.segment === "churn_risk") {
      insights.push({
        id: `churn-${r.id}`,
        traineeId: r.id,
        traineeName: r.shortName,
        severity: "danger",
        title: "Риск оттока",
        detail:
          r.daysSinceLastWorkout >= 6
            ? `Нет тренировок ${r.daysSinceLastWorkout} дн. (частота ${r.workoutsPerWeek}/нед)`
            : `Низкая регулярность: ${r.workoutsPerWeek} трен/нед`,
      });
    } else if (r.segment === "plateau") {
      insights.push({
        id: `plateau-${r.id}`,
        traineeId: r.id,
        traineeName: r.shortName,
        severity: "warning",
        title: "Плато по тоннажу",
        detail: `Ходит ${r.workoutsPerWeek}/нед, но тоннаж ${r.tonnageTrendPct}% к прошлым`,
      });
    }

    if (r.tonnageTrendPct !== null && r.tonnageTrendPct >= 12 && r.segment === "star") {
      insights.push({
        id: `growth-${r.id}`,
        traineeId: r.id,
        traineeName: r.shortName,
        severity: "positive",
        title: "Высокий прогресс",
        detail: `+${r.tonnageTrendPct}% тоннажа за последние тренировки (Score ${r.athleticScore})`,
      });
    }

    if (r.body.waistDeltaCm !== null && r.body.waistDeltaCm <= -2) {
      insights.push({
        id: `recomp-${r.id}`,
        traineeId: r.id,
        traineeName: r.shortName,
        severity: "positive",
        title: "Рекомпозиция",
        detail: `Талия ${r.body.waistDeltaCm} см, вес ${r.body.weightDeltaKg > 0 ? "+" : ""}${r.body.weightDeltaKg} кг`,
      });
    }
  }

  const order = { danger: 0, warning: 1, positive: 2, info: 3 };
  return insights.sort((a, b) => order[a.severity] - order[b.severity]).slice(0, 8);
}

export function computeExerciseProgression(trainee: TraineeProfile | null): Array<Record<string, string | number>> {
  if (!trainee || !trainee.workoutHistory?.length) return [];

  const sorted = [...trainee.workoutHistory].sort(
    (a, b) => a.workoutNumber - b.workoutNumber
  );

  return sorted.map((w) => {
    const row: Record<string, string | number> = {
      workout: `#${w.workoutNumber}`,
      workoutNumber: w.workoutNumber,
      microcycle: w.microcycle,
      date: new Date(w.date).toLocaleDateString("uk-UA", {
        day: "2-digit",
        month: "2-digit",
      }),
    };

    for (const ex of w.exercises || []) {
      const key = resolveCanonicalExerciseKey(ex.name);
      if (ex.weight > 0) {
        row[key] = ex.weight;
      }
    }
    return row;
  });
}

export function computeMuscleBalanceRadar(
  selectedTrainee: TraineeProfile | null,
  allTrainees: TraineeProfile[]
): Array<{
  subject: string;
  key: string;
  athleteWeight: number;
  teamAvgWeight: number;
  athleteNorm: number;
  teamAvgNorm: number;
}> {
  const getLatestWeights = (t: TraineeProfile): Record<string, number> => {
    const map: Record<string, number> = {};
    const sorted = [...(t.workoutHistory || [])].sort(
      (a, b) => b.workoutNumber - a.workoutNumber
    );
    for (const w of sorted) {
      for (const ex of w.exercises || []) {
        const key = resolveCanonicalExerciseKey(ex.name);
        if (!map[key] && ex.weight > 0) {
          map[key] = ex.weight;
        }
      }
    }
    return map;
  };

  const active = allTrainees.filter(
    (t) => t.status !== "blocked" && (t.workoutHistory?.length || 0) > 0
  );
  const allWeightMaps = active.map(getLatestWeights);
  const selectedWeights = selectedTrainee ? getLatestWeights(selectedTrainee) : {};

  return CORE_EXERCISES.map((exMeta) => {
    const teamVals = allWeightMaps
      .map((m) => m[exMeta.key])
      .filter((v): v is number => typeof v === "number" && v > 0);
    const teamAvg =
      teamVals.length > 0
        ? Math.round((teamVals.reduce((s, v) => s + v, 0) / teamVals.length) * 10) / 10
        : 0;
    const teamMax = teamVals.length > 0 ? Math.max(...teamVals) : 1;
    const athleteW = selectedWeights[exMeta.key] || 0;
    const scaleMax = Math.max(teamMax, athleteW, 1);

    return {
      subject: exMeta.shortLabel,
      key: exMeta.key,
      athleteWeight: athleteW,
      teamAvgWeight: teamAvg,
      athleteNorm: Math.round((athleteW / scaleMax) * 100),
      teamAvgNorm: Math.round((teamAvg / scaleMax) * 100),
    };
  });
}

export function computeWeeklyActivityHeatmap(
  trainees: TraineeProfile[],
  weeks: number = 8,
  nowMs: number = Date.now()
): WeeklyHeatmapCell[] {
  const dayStats = new Map<string, { count: number; tonnageKg: number }>();

  for (const t of trainees) {
    if (t.status === "blocked") continue;
    for (const w of t.workoutHistory || []) {
      const d = new Date(w.date);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
        d.getDate()
      ).padStart(2, "0")}`;
      const prev = dayStats.get(key) || { count: 0, tonnageKg: 0 };
      dayStats.set(key, {
        count: prev.count + 1,
        tonnageKg: prev.tonnageKg + (w.tonnageKg || 0),
      });
    }
  }

  // Find Monday of current week
  const nowDate = new Date(nowMs);
  nowDate.setHours(0, 0, 0, 0);
  const jsDay = nowDate.getDay(); // 0=Sun..6=Sat
  const mondayOffset = jsDay === 0 ? -6 : 1 - jsDay;
  const currentMonday = new Date(nowDate);
  currentMonday.setDate(nowDate.getDate() + mondayOffset);

  const startMonday = new Date(currentMonday);
  startMonday.setDate(currentMonday.getDate() - (weeks - 1) * 7);

  const cells: WeeklyHeatmapCell[] = [];
  for (let wIdx = 0; wIdx < weeks; wIdx++) {
    for (let dIdx = 0; dIdx < 7; dIdx++) {
      const cellDate = new Date(startMonday);
      cellDate.setDate(startMonday.getDate() + wIdx * 7 + dIdx);
      const dateKey = `${cellDate.getFullYear()}-${String(cellDate.getMonth() + 1).padStart(
        2,
        "0"
      )}-${String(cellDate.getDate()).padStart(2, "0")}`;
      const label = `${String(cellDate.getDate()).padStart(2, "0")}.${String(
        cellDate.getMonth() + 1
      ).padStart(2, "0")}`;
      const stat = dayStats.get(dateKey) || { count: 0, tonnageKg: 0 };
      cells.push({
        dateKey,
        label,
        weekIndex: wIdx,
        dayIndex: dIdx,
        count: stat.count,
        tonnageKg: Math.round(stat.tonnageKg),
      });
    }
  }

  return cells;
}

export function buildTraineesCsv(rows: TraineeRetentionMetrics[]): string {
  const escape = (val: string | number | null | undefined) => {
    const str = val === null || val === undefined ? "" : String(val);
    if (/[",;\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const headers = [
    "Атлет",
    "Username",
    "МКЦ",
    "Тренировок",
    "Трен/нед",
    "Дней с последней",
    "Score",
    "Тоннаж (кг)",
    "Плотность (кг/мин)",
    "Тренд тоннажа (%)",
    "Вес (кг)",
    "Дельта веса (кг)",
    "Талия (см)",
    "Дельта талии (см)",
    "Исполнение плана (%)",
    "Сегмент",
  ];

  const lines = [headers.join(";")];
  for (const r of rows) {
    lines.push(
      [
        escape(r.name),
        escape(r.username ? `@${r.username}` : ""),
        r.microcycle,
        r.totalWorkouts,
        r.workoutsPerWeek,
        r.daysSinceLastWorkout,
        r.athleticScore,
        r.totalTonnage,
        r.avgPower,
        r.tonnageTrendPct !== null ? `${r.tonnageTrendPct}%` : "",
        r.body.latestWeightKg || "",
        r.body.weightDeltaKg,
        r.body.latestWaistCm ?? "",
        r.body.waistDeltaCm ?? "",
        r.adherencePct !== null ? `${r.adherencePct}%` : "",
        escape(r.segmentLabel),
      ].join(";")
    );
  }

  return "\uFEFF" + lines.join("\n");
}
