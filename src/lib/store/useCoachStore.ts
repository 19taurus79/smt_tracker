import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { callTelegramServerless } from "@/lib/tma/sync";

export interface TraineeWorkoutRecord {
  id: string;
  workoutNumber: number;
  microcycle: number;
  date: string; // ISO string
  durationSeconds: number;
  tonnageKg: number;
  powerKgPerMin: number;
  athleticScore: number;
  tierKey: "titan" | "iron_pro" | "power_master" | "active" | "lead";
  tierLabel: string;
  notes?: string;
  exercises: Array<{
    name: string;
    weight: number;
    reps: number;
    setsCount: number;
    supersetLabel?: string;
  }>;
}

export interface TraineeMeasurementRecord {
  id: string;
  date: string; // ISO string
  weightKg: number;
  waistCm?: number;
  chestCm?: number;
  bicepsCm?: number;
  thighCm?: number;
}

export interface TraineeProfile {
  id: string;
  name: string;
  alias?: string; // Custom coach alias / pseudonym for quick distinction
  username: string; // telegram username without @
  telegramChatId?: string;
  avatarColor: string; // gradient CSS class
  gender: "male" | "female";
  age: number;
  currentMicrocycle: number;
  currentWorkoutNumber: number;
  totalWorkouts: number;
  weightKg: number;
  weightDeltaKg: number;
  lastWorkoutDate: string;
  athleticScore: number;
  tierKey: "titan" | "iron_pro" | "power_master" | "active" | "lead";
  tierLabel: string;
  status: "active" | "resting" | "needs_attention" | "new_lead" | "blocked";
  coachNotes: string;
  workoutHistory: TraineeWorkoutRecord[];
  measurementHistory: TraineeMeasurementRecord[];
}

export type TraineeStatusFilter = "all" | "active" | "needs_attention" | "new_lead" | "blocked";

interface CoachStoreState {
  trainees: TraineeProfile[];
  selectedTraineeId: string | null;
  searchQuery: string;
  statusFilter: TraineeStatusFilter;
  setSelectedTraineeId: (id: string | null) => void;
  setSearchQuery: (query: string) => void;
  setStatusFilter: (filter: TraineeStatusFilter) => void;
  addTrainee: (trainee: Omit<TraineeProfile, "id">) => void;
  updateTrainee: (id: string, updates: Partial<TraineeProfile>) => void;
  updateCoachNotes: (id: string, notes: string) => void;
  blockTrainee: (id: string) => void;
  unblockTrainee: (id: string) => void;
  deleteTrainee: (id: string) => void;
  clearAllTrainees: () => void;
  registerLead: (lead: { name: string; username?: string; telegramChatId?: string }) => void;
  recordWorkoutForTrainee: (
    identifier: string, // id or username
    workout: Omit<TraineeWorkoutRecord, "id">
  ) => void;
  resetToDefaultTrainees: () => void;
  clearDemoTrainees: () => void;
  isLoadingServer: boolean;
  fetchServerTrainees: () => Promise<void>;
}

const initialTrainees: TraineeProfile[] = [
  {
    id: "trainee-1",
    name: "Олександр Кравченко",
    username: "alex_kravchenko_smt",
    avatarColor: "from-blue-500 to-indigo-600",
    gender: "male",
    age: 29,
    currentMicrocycle: 2,
    currentWorkoutNumber: 15,
    totalWorkouts: 15,
    weightKg: 84.5,
    weightDeltaKg: 1.5,
    lastWorkoutDate: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
    athleticScore: 92,
    tierKey: "titan",
    tierLabel: "ТИТАН СИЛИ ⚡",
    status: "active",
    coachNotes: "Відмінна прогресія у жимі та присіді. Збільшили робочу вагу на МКЦ-2. Слідкувати за відновленням плеча.",
    workoutHistory: [
      {
        id: "w-15",
        workoutNumber: 15,
        microcycle: 2,
        date: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
        durationSeconds: 42 * 60,
        tonnageKg: 11450,
        powerKgPerMin: 272,
        athleticScore: 92,
        tierKey: "titan",
        tierLabel: "ТИТАН СИЛИ ⚡",
        notes: "Легко зайшли всі 4 підходи на груди, паузи суворо 30 сек.",
        exercises: [
          { name: "Жим штанги лежачи", weight: 95, reps: 10, setsCount: 4 },
          { name: "Розведення гантелей на похилій", weight: 22, reps: 10, setsCount: 4 },
          { name: "Присідання зі штангою", weight: 120, reps: 10, setsCount: 4 },
          { name: "Випади з гантелями", weight: 20, reps: 10, setsCount: 4 },
        ],
      },
      {
        id: "w-14",
        workoutNumber: 14,
        microcycle: 2,
        date: new Date(Date.now() - 48 * 3600 * 1000).toISOString(),
        durationSeconds: 44 * 60,
        tonnageKg: 10800,
        powerKgPerMin: 245,
        athleticScore: 88,
        tierKey: "iron_pro",
        tierLabel: "Залізний Профі 🦾",
        exercises: [
          { name: "Тяга верхнього блоку", weight: 75, reps: 10, setsCount: 4 },
          { name: "Тяга штанги в нахилі", weight: 80, reps: 10, setsCount: 4 },
        ],
      },
      {
        id: "w-13",
        workoutNumber: 13,
        microcycle: 2,
        date: new Date(Date.now() - 4 * 86400 * 1000).toISOString(),
        durationSeconds: 43 * 60,
        tonnageKg: 10200,
        powerKgPerMin: 237,
        athleticScore: 86,
        tierKey: "iron_pro",
        tierLabel: "Залізний Профі 🦾",
        exercises: [
          { name: "Жим штанги стоячи", weight: 60, reps: 10, setsCount: 4 },
          { name: "Присідання зі штангою", weight: 115, reps: 10, setsCount: 4 },
        ],
      },
      {
        id: "w-12",
        workoutNumber: 12,
        microcycle: 2,
        date: new Date(Date.now() - 7 * 86400 * 1000).toISOString(),
        durationSeconds: 42 * 60,
        tonnageKg: 9900,
        powerKgPerMin: 235,
        athleticScore: 85,
        tierKey: "iron_pro",
        tierLabel: "Залізний Профі 🦾",
        exercises: [
          { name: "Жим штанги лежачи", weight: 90, reps: 10, setsCount: 4 },
          { name: "Тяга горизонтального блоку", weight: 70, reps: 10, setsCount: 4 },
        ],
      },
      {
        id: "w-11",
        workoutNumber: 11,
        microcycle: 2,
        date: new Date(Date.now() - 10 * 86400 * 1000).toISOString(),
        durationSeconds: 43 * 60,
        tonnageKg: 9500,
        powerKgPerMin: 220,
        athleticScore: 84,
        tierKey: "iron_pro",
        tierLabel: "Залізний Профі 🦾",
        exercises: [
          { name: "Присідання зі штангою", weight: 110, reps: 10, setsCount: 4 },
        ],
      },
    ],
    measurementHistory: [
      {
        id: "m-1",
        date: new Date(Date.now() - 3 * 86400 * 1000).toISOString(),
        weightKg: 84.5,
        waistCm: 81,
        chestCm: 112,
        bicepsCm: 41,
        thighCm: 61,
      },
      {
        id: "m-1-old",
        date: new Date(Date.now() - 20 * 86400 * 1000).toISOString(),
        weightKg: 83.0,
        waistCm: 82,
        chestCm: 109,
        bicepsCm: 40,
        thighCm: 60,
      },
    ],
  },
  {
    id: "trainee-2",
    name: "Дмитро Мельник",
    username: "dmitry_melnik",
    avatarColor: "from-emerald-500 to-teal-600",
    gender: "male",
    age: 33,
    currentMicrocycle: 1,
    currentWorkoutNumber: 7,
    totalWorkouts: 7,
    weightKg: 78.0,
    weightDeltaKg: -0.8,
    lastWorkoutDate: new Date(Date.now() - 22 * 3600 * 1000).toISOString(),
    athleticScore: 84,
    tierKey: "iron_pro",
    tierLabel: "Залізний Профі 🦾",
    status: "active",
    coachNotes: "Техніка стабільна. Звернути увагу на темп опускання в суперсеті для спини.",
    workoutHistory: [
      {
        id: "w-7",
        workoutNumber: 7,
        microcycle: 1,
        date: new Date(Date.now() - 22 * 3600 * 1000).toISOString(),
        durationSeconds: 46 * 60,
        tonnageKg: 9100,
        powerKgPerMin: 198,
        athleticScore: 84,
        tierKey: "iron_pro",
        tierLabel: "Залізний Профі 🦾",
        exercises: [
          { name: "Жим штанги стоячи (Армійський)", weight: 55, reps: 10, setsCount: 4 },
          { name: "Махи гантелями через сторони", weight: 14, reps: 10, setsCount: 4 },
          { name: "Станова тяга на прямих ногах", weight: 90, reps: 10, setsCount: 4 },
        ],
      },
      {
        id: "w-6",
        workoutNumber: 6,
        microcycle: 1,
        date: new Date(Date.now() - 3 * 86400 * 1000).toISOString(),
        durationSeconds: 45 * 60,
        tonnageKg: 8700,
        powerKgPerMin: 193,
        athleticScore: 82,
        tierKey: "iron_pro",
        tierLabel: "Залізний Профі 🦾",
        exercises: [
          { name: "Жим штанги лежачи", weight: 80, reps: 10, setsCount: 4 },
          { name: "Присідання зі штангою", weight: 100, reps: 10, setsCount: 4 },
        ],
      },
      {
        id: "w-5",
        workoutNumber: 5,
        microcycle: 1,
        date: new Date(Date.now() - 6 * 86400 * 1000).toISOString(),
        durationSeconds: 47 * 60,
        tonnageKg: 8400,
        powerKgPerMin: 178,
        athleticScore: 80,
        tierKey: "iron_pro",
        tierLabel: "Залізний Профі 🦾",
        exercises: [
          { name: "Тяга верхнього блоку", weight: 65, reps: 10, setsCount: 4 },
        ],
      },
      {
        id: "w-4",
        workoutNumber: 4,
        microcycle: 1,
        date: new Date(Date.now() - 9 * 86400 * 1000).toISOString(),
        durationSeconds: 46 * 60,
        tonnageKg: 8100,
        powerKgPerMin: 176,
        athleticScore: 79,
        tierKey: "power_master",
        tierLabel: "Майстер Потужності 💥",
        exercises: [
          { name: "Жим гантелей лежачи", weight: 26, reps: 10, setsCount: 4 },
        ],
      },
    ],
    measurementHistory: [
      {
        id: "m-dm-1",
        date: new Date(Date.now() - 7 * 86400 * 1000).toISOString(),
        weightKg: 78.0,
        waistCm: 79,
        chestCm: 104,
        bicepsCm: 38.5,
        thighCm: 57,
      },
    ],
  },
  {
    id: "trainee-3",
    name: "Олена Ковальчук",
    username: "elena_koval",
    avatarColor: "from-pink-500 to-rose-600",
    gender: "female",
    age: 26,
    currentMicrocycle: 1,
    currentWorkoutNumber: 4,
    totalWorkouts: 4,
    weightKg: 61.2,
    weightDeltaKg: -1.2,
    lastWorkoutDate: new Date(Date.now() - 76 * 3600 * 1000).toISOString(),
    athleticScore: 78,
    tierKey: "power_master",
    tierLabel: "Майстер Потужності 💥",
    status: "needs_attention",
    coachNotes: "Пропустила тренування у середу. Написати в Telegram та дізнатися про самопочуття.",
    workoutHistory: [
      {
        id: "w-4",
        workoutNumber: 4,
        microcycle: 1,
        date: new Date(Date.now() - 76 * 3600 * 1000).toISOString(),
        durationSeconds: 40 * 60,
        tonnageKg: 5800,
        powerKgPerMin: 145,
        athleticScore: 78,
        tierKey: "power_master",
        tierLabel: "Майстер Потужності 💥",
        exercises: [
          { name: "Присідання кубкові з гантеллю", weight: 24, reps: 10, setsCount: 4 },
          { name: "Сідничний місток зі штангою", weight: 65, reps: 10, setsCount: 4 },
        ],
      },
      {
        id: "w-3",
        workoutNumber: 3,
        microcycle: 1,
        date: new Date(Date.now() - 6 * 86400 * 1000).toISOString(),
        durationSeconds: 39 * 60,
        tonnageKg: 5600,
        powerKgPerMin: 143,
        athleticScore: 76,
        tierKey: "power_master",
        tierLabel: "Майстер Потужності 💥",
        exercises: [
          { name: "Тяга верхнього блоку", weight: 45, reps: 10, setsCount: 4 },
        ],
      },
      {
        id: "w-2",
        workoutNumber: 2,
        microcycle: 1,
        date: new Date(Date.now() - 9 * 86400 * 1000).toISOString(),
        durationSeconds: 41 * 60,
        tonnageKg: 5300,
        powerKgPerMin: 129,
        athleticScore: 75,
        tierKey: "power_master",
        tierLabel: "Майстер Потужності 💥",
        exercises: [
          { name: "Жим гантелей сидячи", weight: 12, reps: 10, setsCount: 4 },
        ],
      },
      {
        id: "w-1",
        workoutNumber: 1,
        microcycle: 1,
        date: new Date(Date.now() - 13 * 86400 * 1000).toISOString(),
        durationSeconds: 42 * 60,
        tonnageKg: 5000,
        powerKgPerMin: 119,
        athleticScore: 73,
        tierKey: "active",
        tierLabel: "Активний Атлет 🏋️",
        exercises: [
          { name: "Присідання кубкові", weight: 20, reps: 10, setsCount: 4 },
        ],
      },
    ],
    measurementHistory: [
      {
        id: "m-el-1",
        date: new Date(Date.now() - 10 * 86400 * 1000).toISOString(),
        weightKg: 61.2,
        waistCm: 65,
        chestCm: 89,
      },
    ],
  },
  {
    id: "trainee-4",
    name: "Максим Бондаренко",
    username: "max_bondarenko",
    avatarColor: "from-amber-500 to-orange-600",
    gender: "male",
    age: 36,
    currentMicrocycle: 3,
    currentWorkoutNumber: 22,
    totalWorkouts: 22,
    weightKg: 91.0,
    weightDeltaKg: 2.1,
    lastWorkoutDate: new Date(Date.now() - 5 * 3600 * 1000).toISOString(),
    athleticScore: 96,
    tierKey: "titan",
    tierLabel: "ТИТАН СИЛИ ⚡",
    status: "active",
    coachNotes: "Ветеран програми СМТ. Наближається до 36-го тренування. Планувати вихід на пік сили.",
    workoutHistory: [
      {
        id: "w-22",
        workoutNumber: 22,
        microcycle: 3,
        date: new Date(Date.now() - 5 * 3600 * 1000).toISOString(),
        durationSeconds: 38 * 60,
        tonnageKg: 13200,
        powerKgPerMin: 347,
        athleticScore: 96,
        tierKey: "titan",
        tierLabel: "ТИТАН СИЛИ ⚡",
        exercises: [
          { name: "Жим штанги лежачи", weight: 110, reps: 10, setsCount: 4 },
          { name: "Присідання зі штангою", weight: 140, reps: 10, setsCount: 4 },
        ],
      },
      {
        id: "w-21",
        workoutNumber: 21,
        microcycle: 3,
        date: new Date(Date.now() - 3 * 86400 * 1000).toISOString(),
        durationSeconds: 40 * 60,
        tonnageKg: 12800,
        powerKgPerMin: 320,
        athleticScore: 95,
        tierKey: "titan",
        tierLabel: "ТИТАН СИЛИ ⚡",
        exercises: [
          { name: "Станова тяга", weight: 150, reps: 10, setsCount: 4 },
        ],
      },
      {
        id: "w-20",
        workoutNumber: 20,
        microcycle: 3,
        date: new Date(Date.now() - 6 * 86400 * 1000).toISOString(),
        durationSeconds: 39 * 60,
        tonnageKg: 12500,
        powerKgPerMin: 320,
        athleticScore: 94,
        tierKey: "titan",
        tierLabel: "ТИТАН СИЛИ ⚡",
        exercises: [
          { name: "Жим лежачи", weight: 105, reps: 10, setsCount: 4 },
        ],
      },
      {
        id: "w-19",
        workoutNumber: 19,
        microcycle: 3,
        date: new Date(Date.now() - 9 * 86400 * 1000).toISOString(),
        durationSeconds: 41 * 60,
        tonnageKg: 12200,
        powerKgPerMin: 297,
        athleticScore: 93,
        tierKey: "titan",
        tierLabel: "ТИТАН СИЛИ ⚡",
        exercises: [
          { name: "Присідання зі штангою", weight: 135, reps: 10, setsCount: 4 },
        ],
      },
    ],
    measurementHistory: [
      {
        id: "m-max-1",
        date: new Date(Date.now() - 5 * 86400 * 1000).toISOString(),
        weightKg: 91.0,
        waistCm: 84,
        chestCm: 118,
        bicepsCm: 43.5,
        thighCm: 64,
      },
    ],
  },
  {
    id: "trainee-5",
    name: "Анна Бойко",
    username: "anna_boyko",
    avatarColor: "from-purple-500 to-indigo-600",
    gender: "female",
    age: 28,
    currentMicrocycle: 1,
    currentWorkoutNumber: 6,
    totalWorkouts: 6,
    weightKg: 62.5,
    weightDeltaKg: -1.5,
    lastWorkoutDate: new Date(Date.now() - 18 * 3600 * 1000).toISOString(),
    athleticScore: 82,
    tierKey: "iron_pro",
    tierLabel: "Залізний Профі 🦾",
    status: "active",
    coachNotes: "Чудова дисципліна. Скинула 1.5 кг жирового прошарку, талія -3 см. Рухається за планом МКЦ-1.",
    workoutHistory: [
      {
        id: "w-ab-6",
        workoutNumber: 6,
        microcycle: 1,
        date: new Date(Date.now() - 18 * 3600 * 1000).toISOString(),
        durationSeconds: 42 * 60,
        tonnageKg: 6900,
        powerKgPerMin: 164,
        athleticScore: 82,
        tierKey: "iron_pro",
        tierLabel: "Залізний Профі 🦾",
        exercises: [
          { name: "Сідничний місток зі штангою", weight: 75, reps: 10, setsCount: 4 },
          { name: "Румунська тяга з гантелями", weight: 18, reps: 10, setsCount: 4 },
        ],
      },
      {
        id: "w-ab-5",
        workoutNumber: 5,
        microcycle: 1,
        date: new Date(Date.now() - 3 * 86400 * 1000).toISOString(),
        durationSeconds: 44 * 60,
        tonnageKg: 6500,
        powerKgPerMin: 147,
        athleticScore: 80,
        tierKey: "iron_pro",
        tierLabel: "Залізний Профі 🦾",
        exercises: [
          { name: "Жим штанги лежачи на похилій", weight: 40, reps: 10, setsCount: 4 },
        ],
      },
      {
        id: "w-ab-4",
        workoutNumber: 4,
        microcycle: 1,
        date: new Date(Date.now() - 6 * 86400 * 1000).toISOString(),
        durationSeconds: 43 * 60,
        tonnageKg: 6200,
        powerKgPerMin: 144,
        athleticScore: 79,
        tierKey: "power_master",
        tierLabel: "Майстер Потужності 💥",
        exercises: [
          { name: "Присідання кубкові", weight: 24, reps: 10, setsCount: 4 },
        ],
      },
    ],
    measurementHistory: [
      {
        id: "m-ab-1",
        date: new Date(Date.now() - 2 * 86400 * 1000).toISOString(),
        weightKg: 62.5,
        waistCm: 67,
        chestCm: 91,
      },
    ],
  },
  {
    id: "trainee-6",
    name: "Владислав Шевченко",
    username: "vlad_shevchenko",
    avatarColor: "from-rose-500 to-amber-600",
    gender: "male",
    age: 24,
    currentMicrocycle: 1,
    currentWorkoutNumber: 1,
    totalWorkouts: 0,
    weightKg: 81.0,
    weightDeltaKg: 0,
    lastWorkoutDate: new Date(Date.now() - 3 * 3600 * 1000).toISOString(),
    athleticScore: 70,
    tierKey: "lead",
    tierLabel: "НОВИЙ ЛІД 🔥",
    status: "new_lead",
    coachNotes: "Підписався на канал і запустив трекер. Чекає консультації по стартовим вагам на перше тренування.",
    workoutHistory: [],
    measurementHistory: [],
  },
];

function deduplicateLocalTrainees(trainees: TraineeProfile[]): TraineeProfile[] {
  if (!trainees || trainees.length <= 1) return trainees || [];
  const result: TraineeProfile[] = [];
  const handledIds = new Set<string>();

  for (let i = 0; i < trainees.length; i++) {
    const current = trainees[i];
    if (handledIds.has(current.id)) continue;

    const duplicate = trainees.find((candidate, j) => {
      if (j <= i || handledIds.has(candidate.id)) return false;
      const sameTgId = Boolean(current.telegramChatId && candidate.telegramChatId && current.telegramChatId === candidate.telegramChatId);
      const sameUsername = Boolean(current.username && candidate.username && current.username.toLowerCase() === candidate.username.toLowerCase());
      const curName = current.name.toLowerCase().trim();
      const candName = candidate.name.toLowerCase().trim();
      const sameName = Boolean(curName && candName && (curName === candName || curName.includes(candName) || candName.includes(curName)));
      const oneIsOrphan = (!current.username && !current.telegramChatId) || (!candidate.username && !candidate.telegramChatId);
      const DEMO_IDS = ["trainee-1", "trainee-2", "trainee-3", "trainee-4", "trainee-5", "trainee-6"];
      const nonDemoCount = trainees.filter(t => !DEMO_IDS.includes(t.id)).length;
      const isOnlyPair = nonDemoCount <= 2 && oneIsOrphan;

      return sameTgId || sameUsername || (sameName && oneIsOrphan) || isOnlyPair;
    });

    if (duplicate) {
      handledIds.add(duplicate.id);
      const primary = (current.telegramChatId || current.username) ? current : duplicate;
      const secondary = primary === current ? duplicate : current;
      const humanName = [secondary.name, primary.name].find(n => n && !n.startsWith("@") && n.toLowerCase() !== (primary.username || "").toLowerCase()) || primary.name;
      const aliasName = primary.name !== humanName ? primary.name : (secondary.name !== humanName ? secondary.name : undefined);
      const bestWeight = primary.weightKg && primary.weightKg !== 80 ? primary.weightKg : (secondary.weightKg || primary.weightKg || 80);
      const targetMicrocycle = Math.max(primary.currentMicrocycle || 1, secondary.currentMicrocycle || 1);
      const combinedHistory = [...(primary.workoutHistory || []), ...(secondary.workoutHistory || [])];
      const dedupedWorkouts: TraineeWorkoutRecord[] = [];
      for (const w of combinedHistory) {
        const key = `${w.workoutNumber}_${w.microcycle}`;
        const existingIdx = dedupedWorkouts.findIndex(dw => `${dw.workoutNumber}_${dw.microcycle}` === key);
        if (existingIdx === -1) {
          dedupedWorkouts.push(w);
        } else if ((w.exercises?.length || 0) > (dedupedWorkouts[existingIdx].exercises?.length || 0)) {
          dedupedWorkouts[existingIdx] = w;
        }
      }
      dedupedWorkouts.sort((a, b) => (b.workoutNumber || 0) - (a.workoutNumber || 0));

      let finalTotal = Math.max(primary.totalWorkouts || 0, secondary.totalWorkouts || 0, dedupedWorkouts.length);
      if (finalTotal >= 36 && targetMicrocycle <= 2) {
        finalTotal = Math.max(dedupedWorkouts.length, 3);
      }
      const finalWorkoutNumber = Math.min(36, finalTotal + 1);

      result.push({
        ...primary,
        name: humanName,
        alias: aliasName || primary.alias || secondary.alias,
        weightKg: bestWeight,
        currentMicrocycle: targetMicrocycle,
        currentWorkoutNumber: finalWorkoutNumber,
        totalWorkouts: finalTotal,
        workoutHistory: dedupedWorkouts,
        measurementHistory: [...(primary.measurementHistory || []), ...(secondary.measurementHistory || [])],
      });
      handledIds.add(current.id);
    } else {
      let sanitized = current;
      if (Array.isArray(sanitized.workoutHistory)) {
        const sorted = [...sanitized.workoutHistory].sort((a, b) => (b.workoutNumber || 0) - (a.workoutNumber || 0));
        sanitized = { ...sanitized, workoutHistory: sorted };
      }
      if (sanitized.totalWorkouts >= 36 && sanitized.currentMicrocycle <= 2) {
        const realCount = Math.max(sanitized.workoutHistory?.length || 0, 3);
        sanitized = {
          ...sanitized,
          totalWorkouts: realCount,
          currentWorkoutNumber: Math.min(36, realCount + 1),
        };
      }
      result.push(sanitized);
      handledIds.add(current.id);
    }
  }

  return result;
}

export const useCoachStore = create<CoachStoreState>()(
  persist(
    (set, get) => ({
      trainees: initialTrainees,
      selectedTraineeId: null,
      searchQuery: "",
      statusFilter: "all",
      isLoadingServer: false,

      fetchServerTrainees: async () => {
        try {
          set({ isLoadingServer: true });

          // 1. Try Telegram Serverless first if running inside Telegram Mini App
          const tg = typeof window !== "undefined" ? (window.Telegram?.WebApp as any) : null;
          if (tg?.Serverless && typeof tg.Serverless.call === "function") {
            try {
              const res: any = await new Promise((resolve, reject) => {
                tg.Serverless.call("getCoachTrainees", {}, (err: unknown, data: unknown) => {
                  if (err) reject(err);
                  else resolve(data);
                });
              });
              const rawTrainees =
                res?.trainees ||
                res?.result?.trainees ||
                (Array.isArray(res?.result) ? res.result : null) ||
                (Array.isArray(res) ? res : null);

              if (Array.isArray(rawTrainees) && rawTrainees.length > 0) {
                const cleaned = rawTrainees.filter(
                  (t: any) => !["trainee-1", "trainee-2", "trainee-3", "trainee-4", "trainee-5", "trainee-6"].includes(t.id)
                );
                set({ trainees: deduplicateLocalTrainees(cleaned.length > 0 ? cleaned : rawTrainees) });
                return;
              }
            } catch (tgErr) {
              console.warn("[useCoachStore] tgcloud getCoachTrainees fallback to HTTP:", tgErr);
            }
          }

          // 2. Try POST /api/getCoachTrainees with TMA auth if initData available
          const initData = tg?.initData;
          try {
            const headers: Record<string, string> = { "Content-Type": "application/json" };
            if (initData) {
              let authHeader = "";
              try {
                authHeader = window.btoa(encodeURIComponent(initData).replace(/%([0-9A-F]{2})/g, (_, p1) => String.fromCharCode(parseInt(p1, 16))));
              } catch {
                try {
                  authHeader = window.btoa(initData);
                } catch {}
              }
              if (authHeader) {
                headers["Authorization"] = "TMA " + authHeader;
              }
            }
            const tgHttpRes = await fetch("/api/getCoachTrainees", {
              method: "POST",
              headers,
              body: JSON.stringify({}),
            });
            if (tgHttpRes.ok) {
              const tgData = await tgHttpRes.json();
              const rawTrainees =
                tgData?.trainees ||
                tgData?.result?.trainees ||
                (Array.isArray(tgData?.result) ? tgData.result : null) ||
                (Array.isArray(tgData) ? tgData : null);

              if (Array.isArray(rawTrainees) && rawTrainees.length > 0) {
                const cleaned = rawTrainees.filter(
                  (t: any) => !["trainee-1", "trainee-2", "trainee-3", "trainee-4", "trainee-5", "trainee-6"].includes(t.id)
                );
                set({ trainees: deduplicateLocalTrainees(cleaned.length > 0 ? cleaned : rawTrainees) });
                return;
              }
            }
          } catch (httpErr) {
            console.warn("[useCoachStore] fetch /api/getCoachTrainees error:", httpErr);
          }

          // 3. HTTP Fallback to Next.js API (/api/coach/trainees)
          const res = await fetch("/api/coach/trainees", {
            cache: "no-store",
            headers: { "Cache-Control": "no-cache" },
          });
          if (!res.ok) return;
          const data = await res.json();
          if (data.ok && Array.isArray(data.trainees)) {
            set((state) => {
              let currentList = [...state.trainees];
              if (data.trainees.length > 0) {
                // Drop initial mock demo athletes when real trainees are loaded from server
                currentList = currentList.filter(
                  (t) => !["trainee-1", "trainee-2", "trainee-3", "trainee-4", "trainee-5", "trainee-6"].includes(t.id)
                );
              }
              for (const serverT of data.trainees) {
                const idx = currentList.findIndex(
                  (t) =>
                    (t.telegramChatId && serverT.telegramChatId && t.telegramChatId === serverT.telegramChatId) ||
                    (t.username && serverT.username && t.username.toLowerCase() === serverT.username.toLowerCase()) ||
                    t.id === serverT.id
                );
                if (idx >= 0) {
                  // Merge workout history to prevent losing any local/recent workouts
                  const existingWorkouts = currentList[idx].workoutHistory || [];
                  const incomingWorkouts = serverT.workoutHistory || [];
                  const mergedHistory = [...incomingWorkouts];
                  for (const ew of existingWorkouts) {
                    if (!mergedHistory.some((mw) => mw.workoutNumber === ew.workoutNumber && mw.microcycle === ew.microcycle)) {
                      mergedHistory.push(ew);
                    }
                  }
                  mergedHistory.sort((a, b) => (b.workoutNumber || 0) - (a.workoutNumber || 0));

                  currentList[idx] = {
                    ...currentList[idx],
                    ...serverT,
                    workoutHistory: mergedHistory,
                    totalWorkouts: Math.max(serverT.totalWorkouts || 0, mergedHistory.length),
                    currentWorkoutNumber: Math.min(36, Math.max(serverT.currentWorkoutNumber || 1, mergedHistory.length + 1)),
                  };
                } else {
                  currentList.unshift(serverT);
                }
              }
              return { trainees: deduplicateLocalTrainees(currentList) };
            });
          }
        } catch (err) {
          console.warn("[useCoachStore] fetchServerTrainees error:", err);
        } finally {
          set({ isLoadingServer: false });
        }
      },

      setSelectedTraineeId: (id) => set({ selectedTraineeId: id }),
      setSearchQuery: (query) => set({ searchQuery: query }),
      setStatusFilter: (filter) => set({ statusFilter: filter }),

      addTrainee: (newTrainee) =>
        set((state) => ({
          trainees: [
            {
              ...newTrainee,
              id: `trainee-${Date.now()}`,
            },
            ...state.trainees,
          ],
        })),

      updateTrainee: (id, updates) => {
        void callTelegramServerless("adminUpdateTrainee", { action: "update", id, updates });
        return set((state) => ({
          trainees: state.trainees.map((t) =>
            t.id === id ? { ...t, ...updates } : t
          ),
        }));
      },

      updateCoachNotes: (id, notes) =>
        set((state) => ({
          trainees: state.trainees.map((t) =>
            t.id === id ? { ...t, coachNotes: notes } : t
          ),
        })),

      blockTrainee: (id) => {
        void callTelegramServerless("adminUpdateTrainee", { action: "update_status", id, newStatus: "blocked" });
        return set((state) => ({
          trainees: state.trainees.map((t) =>
            t.id === id ? { ...t, status: "blocked" } : t
          ),
        }));
      },

      unblockTrainee: (id) => {
        void callTelegramServerless("adminUpdateTrainee", { action: "update_status", id, newStatus: "active" });
        return set((state) => ({
          trainees: state.trainees.map((t) =>
            t.id === id ? { ...t, status: "active" } : t
          ),
        }));
      },

      deleteTrainee: (id) => {
        void callTelegramServerless("adminUpdateTrainee", { action: "delete", id });
        return set((state) => ({
          trainees: state.trainees.filter((t) => t.id !== id),
          selectedTraineeId: state.selectedTraineeId === id ? null : state.selectedTraineeId,
        }));
      },

      clearAllTrainees: () =>
        set({
          trainees: [],
          selectedTraineeId: null,
        }),

      registerLead: ({ name, username, telegramChatId }) =>
        set((state) => {
          const cleanUsername = (username || "").replace(/^@/, "").toLowerCase();
          const existing = state.trainees.find(
            (t) =>
              (cleanUsername && t.username.toLowerCase() === cleanUsername) ||
              (telegramChatId && t.telegramChatId === telegramChatId)
          );

          if (existing) {
            // Already in roster — make sure not blocked
            return state;
          }

          const colors = [
            "from-blue-500 to-indigo-600",
            "from-emerald-500 to-teal-600",
            "from-purple-500 to-violet-600",
            "from-amber-500 to-orange-600",
            "from-rose-500 to-pink-600",
          ];
          const randomColor = colors[Math.floor(Math.random() * colors.length)];

          const newLead: TraineeProfile = {
            id: `lead-${Date.now()}`,
            name: name || "Новий атлет",
            username: cleanUsername || "",
            telegramChatId,
            avatarColor: randomColor,
            gender: "male",
            age: 28,
            currentMicrocycle: 1,
            currentWorkoutNumber: 1,
            totalWorkouts: 0,
            weightKg: 80,
            weightDeltaKg: 0,
            lastWorkoutDate: new Date().toISOString(),
            athleticScore: 70,
            tierKey: "lead",
            tierLabel: "НОВИЙ ЛІД 🔥",
            status: "new_lead",
            coachNotes: "Атлет підписався на канал та запустив трекер. Зв'язатися для вітання та підбору стартових ваг.",
            workoutHistory: [],
            measurementHistory: [],
          };

          return {
            trainees: [newLead, ...state.trainees],
          };
        }),

      recordWorkoutForTrainee: (identifier, workout) =>
        set((state) => {
          const cleanId = identifier.toLowerCase().replace(/^@/, "");
          const traineeIndex = state.trainees.findIndex(
            (t) => t.id === identifier || t.username.toLowerCase() === cleanId
          );

          if (traineeIndex === -1) return state;

          const target = state.trainees[traineeIndex];
          const newWorkoutRecord: TraineeWorkoutRecord = {
            ...workout,
            id: `w-${Date.now()}`,
          };

          const updatedHistory = [newWorkoutRecord, ...target.workoutHistory];
          const updatedTrainee: TraineeProfile = {
            ...target,
            currentWorkoutNumber: workout.workoutNumber,
            currentMicrocycle: workout.microcycle,
            totalWorkouts: target.totalWorkouts + 1,
            lastWorkoutDate: workout.date,
            athleticScore: workout.athleticScore,
            tierKey: workout.tierKey,
            tierLabel: workout.tierLabel,
            status: target.status === "blocked" ? "blocked" : "active",
            workoutHistory: updatedHistory,
          };

          const updatedList = [...state.trainees];
          updatedList[traineeIndex] = updatedTrainee;

          return { trainees: updatedList };
        }),

      resetToDefaultTrainees: () =>
        set({
          trainees: initialTrainees,
          selectedTraineeId: null,
          searchQuery: "",
          statusFilter: "all",
        }),

      clearDemoTrainees: () =>
        set((state) => ({
          trainees: state.trainees.filter(
            (t) => !["trainee-1", "trainee-2", "trainee-3", "trainee-4", "trainee-5"].includes(t.id)
          ),
          selectedTraineeId: null,
        })),
    }),
    {
      name: "smt_coach_v2",
      storage: createJSONStorage(() => localStorage),
      onRehydrateStorage: () => (state) => {
        if (state && Array.isArray(state.trainees)) {
          const hasRealTrainee = state.trainees.some(
            (t) => !["trainee-1", "trainee-2", "trainee-3", "trainee-4", "trainee-5", "trainee-6"].includes(t.id)
          );
          let list = state.trainees;
          if (hasRealTrainee) {
            list = list.filter(
              (t) => !["trainee-1", "trainee-2", "trainee-3", "trainee-4", "trainee-5", "trainee-6"].includes(t.id)
            );
          }
          list = list.map((t) => {
            if (t.totalWorkouts >= 36 && t.currentMicrocycle <= 2) {
              const realCount = Math.max(t.workoutHistory?.length || 0, 3);
              return {
                ...t,
                totalWorkouts: realCount,
                currentWorkoutNumber: Math.min(36, realCount + 1),
              };
            }
            return t;
          });
          state.trainees = deduplicateLocalTrainees(list);
        }
      },
    }
  )
);
