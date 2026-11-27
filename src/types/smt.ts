export type ExerciseCategory = "main" | "accessory";

export interface ExerciseDefinition {
  id: string;
  name: string;
  category: ExerciseCategory;
  oneRepMax: number; // 1ПМ в кг
  startingPercentage: number; // 0.40 для базы, 0.30 для подсобки
  customStartWeight?: number; // Заданный пользователем стартовый вес для МКЦ-1
  notes?: string;
  // К какому блоку относится и как выполняется
  blockType?: "single" | "superset";
  blockGroup?: string; // id группы для суперсета, например 'block-1', 'block-2', 'superset-1'
}

export interface SetRecord {
  id: string;
  setNumber: number;
  targetWeight: number; // Плановый вес (кг)
  targetReps: number;   // Плановое количество повторений
  actualWeight?: number; // Фактический вес
  actualReps?: number;   // Фактические повторения
  completed: boolean;
  completedAt?: string;
  coachTargetWeight?: number; // Рекомендований тренером вес (если есть шаблон)
  coachTargetReps?: number;   // Рекомендовані тренером повторения
}

export interface WorkoutExercise {
  id: string;
  exerciseId: string;
  name: string;
  category: ExerciseCategory;
  order: number;
  sets: SetRecord[];
  coachNote?: string;
  coachRecommended?: boolean;
}

export interface Superset {
  id: string;
  label: string; // e.g. "Блок 1: Жим лежа", "Суперсет 1: Подтягивания + Бицепс"
  type?: "single" | "superset";
  description?: string;
  exercises: WorkoutExercise[];
}

export type WorkoutStatus = "upcoming" | "in_progress" | "completed" | "skipped";

export interface WorkoutSession {
  id: string;
  workoutNumber: number; // 1 - 36
  microcycle: 1 | 2 | 3 | 4; // 1, 2, 3, 4
  week: number; // 1 - 12
  title: string;
  supersets: Superset[];
  status: WorkoutStatus;
  startedAt?: string;
  completedAt?: string;
  durationSeconds?: number;
  tonnageKg?: number;
  powerKgPerMin?: number;
  notes?: string;
  coachRecommendationId?: number;
  coachNote?: string;
  coachRestSeconds?: number;
  coachAssignedAt?: number;
}

export interface CoachRecommendedSet {
  setNumber: number;
  targetWeight: number;
  targetReps: number;
}

export interface CoachRecommendedExercise {
  exerciseId: string;
  name: string;
  category: ExerciseCategory;
  supersetId?: string;
  supersetLabel?: string;
  setsCount: number;
  targetWeight: number;
  targetReps: number;
  note?: string;
  sets?: CoachRecommendedSet[];
}

export interface WorkoutRecommendation {
  id: number;
  traineeTelegramId: number;
  microcycle: 1 | 2 | 3 | 4;
  workoutNumber: number; // 1 - 36
  workoutInMicrocycle: number; // 1 - 9
  title?: string;
  coachNote?: string;
  restSeconds?: number;
  plan: CoachRecommendedExercise[];
  status: "active" | "applied" | "completed" | "archived";
  appliedAt?: number;
  createdAt: number;
  updatedAt: number;
}

export interface WarmupItem {
  id: string;
  title: string;
  description: string;
  completed: boolean;
}
