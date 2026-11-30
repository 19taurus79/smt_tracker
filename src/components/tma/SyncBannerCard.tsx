"use client";

import React, { useState } from "react";
import {
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  WifiOff,
  ExternalLink,
  Cloud,
} from "lucide-react";
import { useSyncStatusStore } from "@/lib/tma/reconcile";
import {
  syncAllStoresWithCloud,
  saveChunkedTransferToTelegramCloud,
} from "@/lib/tma/cloudStorage";
import { triggerHaptic } from "@/lib/tma/telegram";
import { useWorkoutStore } from "@/lib/store/useWorkoutStore";
import { useTranslation } from "@/lib/i18n";
import { BOT_USERNAME } from "@/lib/auth/roles";

const APP_BUILD_TAG = "v2026.11.28";

export function SyncBannerCard() {
  const { language } = useTranslation();
  const { status, lastSyncedAt, lastMessage, lastError, pendingQueueCount } =
    useSyncStatusStore();
  const { workouts } = useWorkoutStore();
  const [manualFeedback, setManualFeedback] = useState<string | null>(null);
  const [transferLog, setTransferLog] = useState<{
    state: "saving" | "saved" | "error";
    text: string;
  } | null>(null);
  const [isManualSyncing, setIsManualSyncing] = useState(false);

  const completedCount = workouts.filter((w) => w.status === "completed").length;
  const busy = isManualSyncing || status === "syncing";

  const handleManualSync = async () => {
    if (busy) return;
    setIsManualSyncing(true);
    setManualFeedback(null);
    triggerHaptic("selection");
    try {
      const res = await syncAllStoresWithCloud({ forceUpload: true });
      setManualFeedback(res.message);
      triggerHaptic(res.success ? "success" : "warning");
    } catch (err: unknown) {
      setManualFeedback(
        err instanceof Error ? err.message : "Помилка синхронізації"
      );
      triggerHaptic("warning");
    } finally {
      setIsManualSyncing(false);
    }
  };

  const botUrl = `https://t.me/${BOT_USERNAME.replace(/^@/, "")}`;

  const renderStatusIcon = () => {
    if (busy) {
      return <RefreshCw className="h-4 w-4 text-cyan-400 animate-spin shrink-0" />;
    }
    if (status === "synced") {
      return <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />;
    }
    if (status === "offline") {
      return <WifiOff className="h-4 w-4 text-amber-400 shrink-0" />;
    }
    if (status === "auth_required" || status === "error") {
      return <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />;
    }
    return <Cloud className="h-4 w-4 text-slate-400 shrink-0" />;
  };

  const getStatusHeadline = () => {
    if (busy) {
      return language === "uk"
        ? "Синхронізація з тренером..."
        : language === "en"
        ? "Syncing with coach..."
        : "Синхронизация с тренером...";
    }
    if (status === "auth_required") {
      return language === "uk"
        ? "Відкрийте через Telegram-бот для синхронізації"
        : language === "en"
        ? "Open via Telegram bot to sync with coach"
        : "Откройте через Telegram-бот для синхронизации";
    }
    if (status === "error") {
      return (
        lastError ||
        (language === "uk"
          ? "Помилка синхронізації"
          : language === "en"
          ? "Sync error"
          : "Ошибка синхронизации")
      );
    }
    if (status === "offline") {
      return language === "uk"
        ? "Офлайн — дані збережено локально"
        : language === "en"
        ? "Offline — data saved locally"
        : "Офлайн — данные сохранены локально";
    }
    if (status === "synced") {
      const timeStr = lastSyncedAt
        ? new Date(lastSyncedAt).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          })
        : "";
      return language === "uk"
        ? `Синхронізовано з тренером${timeStr ? ` о ${timeStr}` : ""} • ${completedCount} трен.`
        : language === "en"
        ? `Synced with coach${timeStr ? ` at ${timeStr}` : ""} • ${completedCount} workouts`
        : `Синхронизировано с тренером${timeStr ? ` в ${timeStr}` : ""} • ${completedCount} трен.`;
    }
    return language === "uk"
      ? `Локальних тренувань: ${completedCount} • Перевірка зв'язку...`
      : language === "en"
      ? `Local workouts: ${completedCount} • Checking sync...`
      : `Локальных тренировок: ${completedCount} • Проверка связи...`;
  };

  const containerStyle =
    status === "auth_required" || status === "error"
      ? "border-amber-500/35 bg-amber-950/20"
      : status === "synced"
      ? "border-emerald-500/25 bg-slate-900/75"
      : "border-white/10 bg-slate-900/75";

  const hasDiagnosticError = status === "error" || status === "auth_required";
  const hostInfo = typeof window !== "undefined" ? window.location.host : "";
  const isWrongOrigin =
    Boolean(hostInfo) &&
    !hostInfo.endsWith(".tgcloud.ai") &&
    !hostInfo.startsWith("localhost") &&
    !hostInfo.startsWith("127.0.0.1");

  const handleTransferAndOpenBot = async () => {
    triggerHaptic("medium");
    setIsManualSyncing(true);
    setTransferLog({
      state: "saving",
      text: `⏳ Зберігаємо ${completedCount} трен. у Telegram Cloud...`,
    });
    try {
      const saved = await saveChunkedTransferToTelegramCloud("manual_button");
      if (saved.ok) {
        const msg = `✅ Збережено у хмару Telegram: ${saved.workoutsCount} трен. (${saved.chunks} част.). Тепер закрийте вікно (×) і відкрийте /app у боті!`;
        setManualFeedback(msg);
        setTransferLog({ state: "saved", text: msg });
        triggerHaptic("success");
      } else {
        const msg = `⚠️ Не вдалося записати в CloudStorage (${saved.reason || "unknown"}). Використайте «Опції → Експорт файлу (.json)» або «Скопіювати код перенесення».`;
        setManualFeedback(msg);
        setTransferLog({ state: "error", text: msg });
        triggerHaptic("warning");
      }
      const tgWebApp = window.Telegram?.WebApp as
        | (NonNullable<Window["Telegram"]>["WebApp"] & { openTelegramLink?: (url: string) => void })
        | undefined;
      if (saved.ok) {
        if (tgWebApp?.openTelegramLink) {
          tgWebApp.openTelegramLink(botUrl);
        } else {
          window.open(botUrl, "_blank");
        }
      }
    } catch (err: unknown) {
      const msg = `❌ Помилка перенесення: ${err instanceof Error ? err.message : "unknown"}`;
      setTransferLog({ state: "error", text: msg });
      setManualFeedback(msg);
    } finally {
      setIsManualSyncing(false);
    }
  };

  return (
    <div
      className={`rounded-2xl border px-3 py-2.5 flex flex-col gap-2 transition-colors ${containerStyle}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0 flex-1">
          <div className="pt-0.5">{renderStatusIcon()}</div>
          <div className="min-w-0 flex-1">
            <p
              className={`text-xs font-bold text-slate-100 ${
                hasDiagnosticError ? "break-words whitespace-normal leading-snug" : "truncate"
              }`}
            >
              {getStatusHeadline()}
            </p>
            <p
              className={`text-[10px] text-slate-400 mt-0.5 ${
                hasDiagnosticError ? "break-words whitespace-normal" : "truncate"
              }`}
            >
              {manualFeedback ||
                lastMessage ||
                (pendingQueueCount > 0
                  ? `У черзі на відправку: ${pendingQueueCount}`
                  : `Telegram Serverless • ${APP_BUILD_TAG}`)}
              {hasDiagnosticError && hostInfo ? ` (${hostInfo})` : ""}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
          {(status === "auth_required" || isWrongOrigin) && (
            <button
              type="button"
              onClick={handleTransferAndOpenBot}
              disabled={busy}
              className="h-8 px-2.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-200 text-[11px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
            >
              <span>
                {isWrongOrigin
                  ? language === "en"
                    ? "Move to Bot"
                    : "Перенести в бот"
                  : language === "en"
                  ? "Open Bot"
                  : "У бот"}
              </span>
              <ExternalLink className="h-3 w-3" />
            </button>
          )}

          <button
            type="button"
            onClick={handleManualSync}
            disabled={busy}
            className="h-8 px-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-50 border border-emerald-500/35 text-emerald-300 text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
            <span>
              {language === "uk"
                ? "Синхронізувати"
                : language === "en"
                ? "Sync"
                : "Синхронизировать"}
            </span>
          </button>
        </div>
      </div>

      {transferLog && (
        <div
          className={`rounded-xl border px-2.5 py-2 text-[11px] leading-snug break-words ${
            transferLog.state === "saved"
              ? "border-emerald-500/40 bg-emerald-950/40 text-emerald-200"
              : transferLog.state === "error"
              ? "border-rose-500/40 bg-rose-950/40 text-rose-200"
              : "border-cyan-500/30 bg-cyan-950/30 text-cyan-200"
          }`}
        >
          {transferLog.text}
        </div>
      )}
    </div>
  );
}
