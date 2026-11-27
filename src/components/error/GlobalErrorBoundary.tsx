"use client";

import React, { Component, ErrorInfo, ReactNode } from "react";
import Link from "next/link";
import { AlertTriangle, RotateCcw, Home } from "lucide-react";
import { reportError } from "@/lib/errors/errorService";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class GlobalErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: "",
    };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: error?.message || "Неочікувана помилка інтерфейсу",
    };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("[GlobalErrorBoundary] Caught React error:", error, errorInfo);
    void reportError({
      source: "client_ui",
      severity: "fatal",
      code: "REACT_ERROR_BOUNDARY",
      message: error?.message || "React render crash",
      error,
      stack: error?.stack || "",
      context: {
        componentStack: errorInfo?.componentStack?.slice(0, 1200) || "",
      },
      forceNotify: true,
    });
  }

  handleRetry = () => {
    this.setState({ hasError: false, errorMessage: "" });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[65vh] flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl border border-rose-500/30 bg-slate-900/95 p-6 text-center shadow-2xl space-y-4">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-400">
              <AlertTriangle className="h-7 w-7" />
            </div>

            <div className="space-y-1.5">
              <h2 className="text-lg font-black text-white">
                Сталася помилка відображення
              </h2>
              <p className="text-xs text-slate-300 leading-relaxed">
                Не хвилюйтеся — ваші дані тренувань надійно збережені локально. Автоматичний звіт про помилку вже надіслано тренеру.
              </p>
              {this.state.errorMessage && (
                <p className="mt-2 rounded-xl bg-slate-950/90 border border-white/10 p-2.5 text-[11px] font-mono text-rose-300 break-words">
                  {this.state.errorMessage}
                </p>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-2 pt-2">
              <button
                type="button"
                onClick={this.handleRetry}
                className="flex-1 h-10 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5 transition-colors"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Спробувати знову</span>
              </button>
              <Link
                href="/"
                onClick={this.handleRetry}
                className="flex-1 h-10 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
              >
                <Home className="h-4 w-4" />
                <span>На головну</span>
              </Link>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
