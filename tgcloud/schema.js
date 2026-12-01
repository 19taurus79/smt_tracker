import { table, integer, text, real, boolean, index } from 'sdk/db';

/**
 * Trainees roster table (SQLite)
 */
export const trainees = table('trainees', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  telegramId: integer('telegram_id').notNull().unique(),
  username: text('username'),
  firstName: text('first_name'),
  alias: text('alias'),
  coachNotes: text('coach_notes'),
  gender: text('gender').default('male'),
  age: integer('age').default(28),
  coachId: text('coach_id').default('548019148'),
  currentMicrocycle: integer('current_microcycle').default(1),
  currentWorkout: integer('current_workout').default(1),
  totalWorkouts: integer('total_workouts').default(0),
  weightKg: real('weight_kg').default(80.0),
  athleticScore: integer('athletic_score').default(70),
  status: text('status').default('new_lead'),
  updatedAt: integer('updated_at'),
  createdAt: integer('created_at'),
});

/**
 * Workouts log table (SQLite)
 */
export const workoutLogs = table(
  'workout_logs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    traineeTelegramId: integer('trainee_telegram_id').notNull(),
    workoutNumber: integer('workout_number').notNull(),
    microcycle: integer('microcycle').notNull(),
    durationSeconds: integer('duration_seconds').notNull(),
    tonnageKg: integer('tonnage_kg').notNull(),
    powerKgPerMin: integer('power_kg_min').notNull(),
    athleticScore: integer('athletic_score').notNull(),
    exercisesJson: text('exercises_json'),
    notes: text('notes'),
    source: text('source'),
    completedAt: integer('completed_at'),
    updatedAt: integer('updated_at'),
    createdAt: integer('created_at'),
  },
  (t) => ({
    traineeWorkoutIdx: index('idx_workout_logs_trainee_num').on(t.traineeTelegramId, t.microcycle, t.workoutNumber),
  })
);

/**
 * Body measurements table (SQLite)
 */
export const bodyMeasurements = table(
  'body_measurements',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    traineeTelegramId: integer('trainee_telegram_id').notNull(),
    clientId: text('client_id'),
    weightKg: real('weight_kg').notNull(),
    waistCm: real('waist_cm'),
    bicepsCm: real('biceps_cm'),
    chestCm: real('chest_cm'),
    thighCm: real('thigh_cm'),
    hipsCm: real('hips_cm'),
    notes: text('notes'),
    date: text('date'),
    updatedAt: integer('updated_at'),
    createdAt: integer('created_at'),
  },
  (t) => ({
    traineeBodyIdx: index('idx_body_measurements_trainee').on(t.traineeTelegramId, t.date),
  })
);

/**
 * Full athlete client state snapshot table (no 4096-byte Telegram CloudStorage cap)
 */
export const userStates = table('user_states', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  telegramId: integer('telegram_id').notNull().unique(),
  payloadJson: text('payload_json').notNull(),
  updatedAt: integer('updated_at').notNull(),
  createdAt: integer('created_at').notNull(),
});

/**
 * Coach-prescribed workout recommendations bound to microcycle & workout number
 */
export const workoutRecommendations = table(
  'workout_recommendations',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    traineeTelegramId: integer('trainee_telegram_id').notNull(),
    traineeUsername: text('trainee_username'),
    coachId: text('coach_id').default('548019148'),
    microcycle: integer('microcycle').notNull(),
    workoutNumber: integer('workout_number').notNull(),
    workoutInMicrocycle: integer('workout_in_microcycle').notNull(),
    title: text('title'),
    coachNote: text('coach_note'),
    restSeconds: integer('rest_seconds'),
    planJson: text('plan_json').notNull(),
    status: text('status').default('active'),
    appliedAt: integer('applied_at'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => ({
    traineeRecIdx: index('idx_workout_rec_target').on(t.traineeTelegramId, t.microcycle, t.workoutNumber),
  })
);

/**
 * Structured telemetry & error logs table (SQLite + TG alerting)
 */
export const errorLogs = table(
  'error_logs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    fingerprint: text('fingerprint'),
    source: text('source').notNull(),
    severity: text('severity').default('error'),
    code: text('code'),
    message: text('message').notNull(),
    stack: text('stack'),
    route: text('route'),
    endpoint: text('endpoint'),
    userTelegramId: integer('user_telegram_id'),
    username: text('username'),
    appVersion: text('app_version'),
    contextJson: text('context_json'),
    notifiedTg: integer('notified_tg').default(0),
    createdAt: integer('created_at').notNull(),
  },
  (t) => ({
    fingerprintIdx: index('idx_error_logs_fp_created').on(t.fingerprint, t.createdAt),
  })
);

/**
 * Athlete bot notification preferences
 */
export const notificationSettings = table(
  'notification_settings',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    traineeTelegramId: integer('trainee_telegram_id').notNull().unique(),
    enabled: boolean('enabled').default(true).notNull(),
    timeMode: text('time_mode').default('auto').notNull(), // 'auto' | 'manual'
    preferredTime: text('preferred_time').default('19:00').notNull(), // 'HH:MM' local time
    timezoneOffsetMinutes: integer('timezone_offset_minutes').default(-120).notNull(),
    measurementIntervalDays: integer('measurement_interval_days').default(14).notNull(),
    language: text('language').default('uk').notNull(),
    lastMeasurementReminderAt: integer('last_measurement_reminder_at'),
    updatedAt: integer('updated_at').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => ({
    tgIdx: index('idx_notif_settings_tg').on(t.traineeTelegramId),
  })
);

/**
 * Notification delivery history & deduplication log
 */
export const notificationLogs = table(
  'notification_logs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    traineeTelegramId: integer('trainee_telegram_id').notNull(),
    type: text('type').notNull(), // 'measurement_reminder', etc.
    status: text('status').default('sent').notNull(), // 'sent' | 'failed' | 'blocked'
    errorMessage: text('error_message'),
    sentAt: integer('sent_at').notNull(),
  },
  (t) => ({
    traineeTypeIdx: index('idx_notif_logs_tg_type').on(t.traineeTelegramId, t.type, t.sentAt),
  })
);
