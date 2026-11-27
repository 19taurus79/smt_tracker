"use client";

import React, { useEffect, useMemo } from "react";
import Link from "next/link";
import { AlertTriangle, RotateCcw, Home } from "lucide-react";
import { reportError } from "@/lib/errors/errorService";

export default function RouteError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  const errObj = useMemo(
    () => (error instanceof Error ? error : new Error(String(error || "Unknown route error"))),
    [error]
  );

  useEffect(() => {
    void reportError({
      source: "client_ui",
      severity: "fatal",
      code: "NEXT_ROUTE_ERROR",
      message: errObj.message,
      error: errObj,
      stack: errObj.stack,
      forceNotify: true,
    });
  }, [errObj]);

  return (
    <div className="min-h-[65vh] flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl border border-rose-500/30 bg-slate-900/95 p-6 text-center shadow-2xl space-y-4">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-400">
          <AlertTriangle className="h-7 w-7" />
        </div>
        <div className="space-y-1.5">
          <h2 className="text-lg font-black text-white">Збій сторінки</h2>
          <p className="text-xs text-slate-300 leading-relaxed">
            Звіт про збій автоматично відправлено в Telegram. Ваші тренування у безпеці.
          </p>
          <p className="rounded-xl bg-slate-950/90 border border-white/10 p-2.5 text-[11px] font-mono text-rose-300 break-words">
            {errObj.message}
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2">
          <button
            type="button"
            onClick={() => retry()}
            className="flex-1 h-10 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5"
          >
            <RotateCcw className="h-4 w-4" />
            <span>Перезавантажити розділ</span>
          </button>
          <Link
            href="/"
            className="flex-1 h-10 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-white font-bold text-xs flex items-center justify-center gap-1.5"
          >
            <Home className="h-4 w-4" />
            <span>На головну</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
