"use client";

import React, { useEffect } from "react";
import {
  initTelegramWebApp,
  getTelegramUser,
  ensureTelegramSdkReady,
} from "@/lib/tma/telegram";
import {
  initCloudSync,
  restoreChunkedTransferFromTelegramCloud,
  saveChunkedTransferToTelegramCloud,
} from "@/lib/tma/cloudStorage";
import { reconcileAthleteData, useSyncStatusStore } from "@/lib/tma/reconcile";
import { installGlobalErrorHandlers, reportError } from "@/lib/errors/errorService";
import { useSettingsStore } from "@/lib/store/useSettingsStore";
import { isCoachAccount, MASTER_COACH_USERNAME } from "@/lib/auth/roles";

export function TelegramProvider({ children }: { children: React.ReactNode }) {
  const { linkedTelegramUser, linkTelegramAccount, setCoachTelegramUsername } = useSettingsStore();

  useEffect(() => {
    installGlobalErrorHandlers();
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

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

        // 3. Initialize CloudSync listeners & cross-domain CloudStorage transfer
        initCloudSync();
        const host = window.location.hostname;
        const isTgCloudOrigin =
          host.endsWith(".tgcloud.ai") || host === "localhost" || host === "127.0.0.1";
        let transferMeta:
          | { workoutsCount: number; sourceHost?: string; trigger?: string }
          | undefined;
        if (isTgCloudOrigin) {
          const transferRes = await restoreChunkedTransferFromTelegramCloud().catch(() => null);
          if (transferRes?.restored) {
            transferMeta = {
              workoutsCount: transferRes.workoutsCount,
              sourceHost: transferRes.sourceHost,
              trigger: transferRes.trigger,
            };
          } else if (transferRes?.reason && transferRes.reason !== "no_meta") {
            void reportError({
              source: "client_sync",
              severity: "warn",
              code: "CLOUD_TRANSFER_DIAG",
              message: `CloudStorage transfer not applied: ${transferRes.reason} (cloud=${transferRes.workoutsCount}, local=${transferRes.localCount}, from=${transferRes.sourceHost || "?"})`,
              context: transferRes,
              forceNotify: true,
            });
          }
        } else {
          await saveChunkedTransferToTelegramCloud("auto").catch(() => {});
        }
        const res = await reconcileAthleteData({
          force: Boolean(transferMeta),
          trigger: transferMeta ? "cloud_transfer" : "boot",
          transferMeta,
        });
        if (
          !cancelled &&
          !res.ok &&
          useSyncStatusStore.getState().status === "auth_required"
        ) {
          const inWebView =
            Boolean(window.TelegramWebviewProxy) ||
            Boolean(window.Telegram?.WebApp) ||
            window.location.hash.includes("tgWebAppData=");
          if (inWebView) {
            retryTimer = setTimeout(() => {
              if (!cancelled) {
                void reconcileAthleteData({ force: true, trigger: "boot_retry" });
              }
            }, 2500);
          }
        }
      }
    };

    void bootstrap();

    let resumeTimer: ReturnType<typeof setTimeout> | null = null;

    const scheduleResumeReconcile = (trigger: "visibility" | "focus") => {
      if (resumeTimer) clearTimeout(resumeTimer);
      resumeTimer = setTimeout(() => {
        resumeTimer = null;
        if (!cancelled && document.visibilityState === "visible") {
          void reconcileAthleteData({ trigger });
        }
      }, 700);
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        scheduleResumeReconcile("visibility");
      } else if (resumeTimer) {
        clearTimeout(resumeTimer);
        resumeTimer = null;
      }
    };

    const handleFocus = () => {
      scheduleResumeReconcile("focus");
    };

    const handleOnline = () => {
      void reconcileAthleteData({ force: true, trigger: "online" });
    };

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("focus", handleFocus);
    window.addEventListener("online", handleOnline);

    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (resumeTimer) clearTimeout(resumeTimer);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("focus", handleFocus);
      window.removeEventListener("online", handleOnline);
    };
  }, [linkedTelegramUser?.id, linkTelegramAccount, setCoachTelegramUsername]);

  return <>{children}</>;
}
