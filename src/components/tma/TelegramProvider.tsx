"use client";

import React, { useEffect } from "react";
import {
  initTelegramWebApp,
  getTelegramUser,
  ensureTelegramSdkReady,
} from "@/lib/tma/telegram";
import { initCloudSync } from "@/lib/tma/cloudStorage";
import { reconcileAthleteData } from "@/lib/tma/reconcile";
import { installGlobalErrorHandlers } from "@/lib/errors/errorService";
import { useSettingsStore } from "@/lib/store/useSettingsStore";
import { isCoachAccount, MASTER_COACH_USERNAME } from "@/lib/auth/roles";

export function TelegramProvider({ children }: { children: React.ReactNode }) {
  const { linkedTelegramUser, linkTelegramAccount, setCoachTelegramUsername } = useSettingsStore();

  useEffect(() => {
    installGlobalErrorHandlers();
    let cancelled = false;

    const bootstrap = async () => {
      await ensureTelegramSdkReady();
      if (cancelled) return;

      // 1. Initialize Telegram Mini App environment cleanly once SDK has loaded
      initTelegramWebApp();

      // 2. Auto-authenticate / link Telegram account
      if (typeof window !== "undefined") {
        const tgUser = getTelegramUser();
        const latestSettings = useSettingsStore.getState();
        if (
          tgUser &&
          (!latestSettings.linkedTelegramUser || latestSettings.linkedTelegramUser.id !== tgUser.id)
        ) {
          const isCoach = isCoachAccount(tgUser.username, tgUser.id);
          linkTelegramAccount({
            id: tgUser.id,
            firstName: tgUser.first_name,
            lastName: tgUser.last_name,
            username: tgUser.username,
            authDate: Date.now(),
            isCoach,
          });

          if (!isCoach) {
            setCoachTelegramUsername(MASTER_COACH_USERNAME);
          }
        }

        // 3. Initialize CloudSync listeners & run full Athlete <-> Coach reconciliation
        initCloudSync();
        void reconcileAthleteData({ trigger: "boot" });
      }
    };

    void bootstrap();

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void reconcileAthleteData({ trigger: "visibility" });
      }
    };

    const handleFocus = () => {
      void reconcileAthleteData({ trigger: "focus" });
    };

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("focus", handleFocus);

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("focus", handleFocus);
    };
  }, [linkedTelegramUser?.id, linkTelegramAccount, setCoachTelegramUsername]);

  return <>{children}</>;
}
