"use client";

import React, { useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { reportError } from "@/lib/errors/errorService";

export default function GlobalError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  const router = useRouter();
  const errObj = useMemo(
    () => (error instanceof Error ? error : new Error(String(error || "Critical global error"))),
    [error]
  );

  useEffect(() => {
    void reportError({
      source: "client_ui",
      severity: "fatal",
      code: "NEXT_GLOBAL_ERROR",
      message: errObj.message,
      error: errObj,
      stack: errObj.stack,
      forceNotify: true,
    });
  }, [errObj]);

  return (
    <html lang="uk" className="dark bg-[#020618] text-slate-100">
      <body className="min-h-screen flex items-center justify-center p-4 bg-[#020618]">
        <div className="w-full max-w-md rounded-3xl border border-rose-500/30 bg-slate-900 p-6 text-center space-y-4">
          <h2 className="text-lg font-black text-white">Критична помилка додатку</h2>
          <p className="text-xs text-slate-300">
            Дані тренувань збережені у пам&apos;яті пристрою. Помилка автоматично надіслана адміну.
          </p>
          <pre className="text-[11px] font-mono text-rose-300 bg-slate-950 p-2.5 rounded-xl overflow-x-auto">
            {errObj.message}
          </pre>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => retry()}
              className="flex-1 h-10 rounded-xl bg-emerald-500 text-slate-950 font-black text-xs"
            >
              Відновити
            </button>
            <button
              type="button"
              onClick={() => router.push("/")}
              className="flex-1 h-10 rounded-xl border border-white/15 bg-white/5 text-white font-bold text-xs"
            >
              На головну
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
