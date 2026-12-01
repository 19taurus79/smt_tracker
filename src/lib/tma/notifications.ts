import { WorkoutSession } from "@/types/smt";
import { AppLanguage } from "@/types/body";
import { callTelegramServerless } from "@/lib/tma/sync";

export const DEFAULT_NOTIFICATION_TIME = "19:00";

/**
 * Calculates circular mean of completed workout times in local timezone, rounded to nearest 30 minutes.
 */
export function calculateAverageWorkoutTime(workouts: WorkoutSession[]): string {
  const completed = workouts.filter((w) => w.status === "completed" && w.completedAt);
  if (completed.length === 0) {
    return DEFAULT_NOTIFICATION_TIME;
  }

  let sumSin = 0;
  let sumCos = 0;
  let count = 0;

  for (const w of completed) {
    const ms = Date.parse(w.completedAt!);
    if (!Number.isFinite(ms)) continue;
    const d = new Date(ms);
    const mins = d.getHours() * 60 + d.getMinutes();
    const angle = (mins / 1440) * 2 * Math.PI;
    sumSin += Math.sin(angle);
    sumCos += Math.cos(angle);
    count += 1;
  }

  if (count === 0) {
    return DEFAULT_NOTIFICATION_TIME;
  }

  let avgAngle = Math.atan2(sumSin / count, sumCos / count);
  if (avgAngle < 0) avgAngle += 2 * Math.PI;

  const avgMinutes = (avgAngle / (2 * Math.PI)) * 1440;
  const roundedMinutes = (Math.round(avgMinutes / 30) * 30) % 1440;
  const hh = Math.floor(roundedMinutes / 60);
  const mm = roundedMinutes % 60;

  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

export interface SyncNotificationSettingsParams {
  enabled: boolean;
  timeMode: "auto" | "manual";
  preferredTime: string;
  language: AppLanguage;
}

export async function syncNotificationSettingsToServer(
  params: SyncNotificationSettingsParams
): Promise<boolean> {
  try {
    const timezoneOffsetMinutes = new Date().getTimezoneOffset();
    const res = await callTelegramServerless<{ ok?: boolean }>(
      "updateNotificationSettings",
      {
        enabled: params.enabled,
        timeMode: params.timeMode,
        preferredTime: params.preferredTime,
        timezoneOffsetMinutes,
        language: params.language,
      }
    );
    return Boolean(res?.ok);
  } catch {
    return false;
  }
}
