import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { WorkoutRecommendation } from "@/types/smt";
import { callTelegramServerless } from "@/lib/tma/sync";
import { ensureTelegramSdkReady, getTelegramInitData, isTelegramWebApp } from "@/lib/tma/telegram";

interface RecommendationStoreState {
  recommendations: WorkoutRecommendation[];
  isLoading: boolean;
  lastFetchedAt: number | null;
  setRecommendations: (recs: WorkoutRecommendation[]) => void;
  upsertRecommendationLocal: (rec: WorkoutRecommendation) => void;
  removeRecommendationLocal: (recId: number) => void;
  fetchRecommendations: () => Promise<WorkoutRecommendation[]>;
  getRecommendationForWorkout: (
    workoutNumber: number,
    microcycle?: number
  ) => WorkoutRecommendation | undefined;
}

export const useRecommendationStore = create<RecommendationStoreState>()(
  persist(
    (set, get) => ({
      recommendations: [],
      isLoading: false,
      lastFetchedAt: null,

      setRecommendations: (recommendations) =>
        set({
          recommendations: Array.isArray(recommendations) ? recommendations : [],
          lastFetchedAt: Date.now(),
        }),

      upsertRecommendationLocal: (rec) =>
        set((state) => {
          const filtered = state.recommendations.filter(
            (r) =>
              r.id !== rec.id &&
              !(
                r.traineeTelegramId === rec.traineeTelegramId &&
                r.workoutNumber === rec.workoutNumber &&
                r.microcycle === rec.microcycle
              )
          );
          return {
            recommendations: [rec, ...filtered],
            lastFetchedAt: Date.now(),
          };
        }),

      removeRecommendationLocal: (recId) =>
        set((state) => ({
          recommendations: state.recommendations.filter((r) => r.id !== recId),
        })),

      fetchRecommendations: async () => {
        if (typeof window === "undefined") return [];
        await ensureTelegramSdkReady();
        const hasTmaAuth = Boolean(
          window.Telegram?.WebApp?.Serverless?.call || getTelegramInitData() || isTelegramWebApp()
        );
        if (!hasTmaAuth) return get().recommendations;

        set({ isLoading: true });
        try {
          const res = await callTelegramServerless("getWorkoutRecommendations", {});
          const recs: WorkoutRecommendation[] = Array.isArray(res?.recommendations)
            ? res.recommendations
            : [];
          set({ recommendations: recs, lastFetchedAt: Date.now() });

          try {
            const { useWorkoutStore } = await import("@/lib/store/useWorkoutStore");
            useWorkoutStore.getState().applyCoachRecommendations(recs);
          } catch {}

          return recs;
        } catch {
          return get().recommendations;
        } finally {
          set({ isLoading: false });
        }
      },

      getRecommendationForWorkout: (workoutNumber, microcycle) => {
        const list = get().recommendations || [];
        return list.find((r) => {
          if (r.status === "archived") return false;
          if (Number(r.workoutNumber) === Number(workoutNumber)) return true;
          if (microcycle && Number(r.microcycle) === Number(microcycle)) {
            const inMkc = ((Number(workoutNumber) - 1) % 9) + 1;
            return Number(r.workoutInMicrocycle) === inMkc;
          }
          return false;
        });
      },
    }),
    {
      name: "smt_recommendations_v1",
      storage: createJSONStorage(() => localStorage),
    }
  )
);
