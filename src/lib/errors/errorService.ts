import {
  getTelegramInitData,
  getTelegramUser,
  isTelegramWebApp,
  rawServerlessCall,
  ServerlessTransportError,
} from "@/lib/tma/telegram";

export type ClientErrorSource =
  | "client_ui"
  | "client_promise"
  | "client_sync"
  | "client_storage";

export type ErrorSeverity = "warn" | "error" | "fatal";

export interface ReportErrorOptions {
  source?: ClientErrorSource;
  severity?: ErrorSeverity;
  code?: string;
  message: string;
  error?: unknown;
  stack?: string;
  route?: string;
  endpoint?: string;
  context?: Record<string, unknown>;
  forceNotify?: boolean;
}

interface StoredErrorEntry {
  id: string;
  source: string;
  severity: string;
  code: string;
  message: string;
  stack: string;
  route: string;
  endpoint: string;
  context: Record<string, unknown>;
  timestamp: number;
  reportedToServer: boolean;
}

const PENDING_ERRORS_KEY = "smt_pending_errors_v1";
const ERROR_HISTORY_KEY = "smt_error_history_v1";
const DEDUP_WINDOW_MS = 60 * 1000;
const APP_VERSION = "smt-tma-2026.11";

const recentFingerprints = new Map<string, number>();
let isReportingNow = false;
let handlersInstalled = false;

export function safeJsonParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function getStoredList<T>(key: string): T[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed = safeJsonParse<unknown>(localStorage.getItem(key), []);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function saveStoredList<T>(key: string, items: T[], maxItems = 30): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(key, JSON.stringify(items.slice(0, maxItems)));
  } catch {}
}

export function getLocalErrorHistory(): StoredErrorEntry[] {
  return getStoredList<StoredErrorEntry>(ERROR_HISTORY_KEY);
}

function buildErrorInfo(err: unknown): { message: string; stack: string; code?: string } {
  if (!err) return { message: "", stack: "" };
  if (err instanceof ServerlessTransportError) {
    return {
      message: err.message,
      stack: err.stack || "",
      code: err.code,
    };
  }
  if (err instanceof Error) {
    const errWithCode = err as Error & { code?: unknown };
    return {
      message: err.message || err.name,
      stack: err.stack || "",
      code: errWithCode.code ? String(errWithCode.code) : undefined,
    };
  }
  if (typeof err === "object") {
    const obj = err as Record<string, unknown>;
    try {
      return {
        message: typeof obj.message === "string" ? obj.message : JSON.stringify(err),
        stack: typeof obj.stack === "string" ? obj.stack : "",
        code: obj.code ? String(obj.code) : undefined,
      };
    } catch {
      return { message: String(err), stack: "" };
    }
  }
  return { message: String(err), stack: "" };
}

function collectRuntimeContext(extra?: Record<string, unknown>): Record<string, unknown> {
  if (typeof window === "undefined") return extra || {};
  const tg = window.Telegram?.WebApp;
  const tgUser = getTelegramUser();
  return {
    ...extra,
    platform: tg?.platform || navigator.platform || "web",
    tgVersion: tg?.version || "none",
    inTelegram: isTelegramWebApp(),
    online: typeof navigator !== "undefined" ? navigator.onLine : true,
    userId: tgUser?.id || null,
    username: tgUser?.username || null,
    userAgent: typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 160) : "",
    href: window.location.pathname + window.location.search,
  };
}

export async function reportError(opts: ReportErrorOptions): Promise<void> {
  if (typeof window === "undefined") return;
  if (isReportingNow) return;

  isReportingNow = true;
  try {
    const parsedErr = buildErrorInfo(opts.error);
    const finalMessage = opts.message || parsedErr.message || "Unknown application error";
    const finalStack = opts.stack || parsedErr.stack || "";
    const finalCode = opts.code || parsedErr.code || "APP_ERROR";
    const finalSource = opts.source || "client_ui";
    const finalSeverity = opts.severity || "error";
    const finalRoute =
      opts.route || `${window.location.pathname}${window.location.search || ""}`;
    const finalEndpoint = opts.endpoint || "";

    if (finalCode === "AUTH_REQUIRED" && !isTelegramWebApp() && !getTelegramInitData()) {
      return;
    }

    const fingerprint = `${finalSource}:${finalEndpoint || finalRoute}:${finalCode}:${finalMessage.slice(0, 90)}`;
    const now = Date.now();
    const lastSent = recentFingerprints.get(fingerprint);
    if (!opts.forceNotify && lastSent && now - lastSent < DEDUP_WINDOW_MS) {
      return;
    }
    recentFingerprints.set(fingerprint, now);

    const runtimeContext = collectRuntimeContext(opts.context);
    const entry: StoredErrorEntry = {
      id: `err-${now}-${Math.random().toString(36).slice(2, 6)}`,
      source: finalSource,
      severity: finalSeverity,
      code: finalCode,
      message: finalMessage,
      stack: finalStack,
      route: finalRoute,
      endpoint: finalEndpoint,
      context: runtimeContext,
      timestamp: now,
      reportedToServer: false,
    };

    const history = getStoredList<StoredErrorEntry>(ERROR_HISTORY_KEY);
    saveStoredList(ERROR_HISTORY_KEY, [entry, ...history], 40);

    const hasTmaAuth = Boolean(
      window.Telegram?.WebApp?.Serverless?.call || getTelegramInitData()
    );
    const isOnline = typeof navigator === "undefined" || navigator.onLine;

    if (!hasTmaAuth || !isOnline) {
      const pending = getStoredList<StoredErrorEntry>(PENDING_ERRORS_KEY);
      saveStoredList(PENDING_ERRORS_KEY, [entry, ...pending], 20);
      return;
    }

    try {
      await rawServerlessCall(
        "reportError",
        {
          source: finalSource,
          severity: finalSeverity,
          code: finalCode,
          message: finalMessage,
          stack: finalStack,
          route: finalRoute,
          endpoint: finalEndpoint,
          appVersion: APP_VERSION,
          context: runtimeContext,
          forceNotify: Boolean(opts.forceNotify),
        },
        { timeoutMs: 8000 }
      );
      entry.reportedToServer = true;
    } catch {
      const pending = getStoredList<StoredErrorEntry>(PENDING_ERRORS_KEY);
      saveStoredList(PENDING_ERRORS_KEY, [entry, ...pending], 20);
    }
  } catch {
    // Telemetry must NEVER crash the host app
  } finally {
    isReportingNow = false;
  }
}

export async function flushPendingErrors(): Promise<void> {
  if (typeof window === "undefined") return;
  if (typeof navigator !== "undefined" && !navigator.onLine) return;
  const hasTmaAuth = Boolean(
    window.Telegram?.WebApp?.Serverless?.call || getTelegramInitData()
  );
  if (!hasTmaAuth) return;

  const pending = getStoredList<StoredErrorEntry>(PENDING_ERRORS_KEY);
  if (pending.length === 0) return;

  const stillPending: StoredErrorEntry[] = [];
  for (const item of pending) {
    try {
      await rawServerlessCall(
        "reportError",
        {
          source: item.source,
          severity: item.severity,
          code: item.code,
          message: item.message,
          stack: item.stack,
          route: item.route,
          endpoint: item.endpoint,
          appVersion: APP_VERSION,
          context: { ...item.context, flushedFromOfflineQueue: true },
        },
        { timeoutMs: 6000 }
      );
    } catch {
      stillPending.push(item);
    }
  }
  saveStoredList(PENDING_ERRORS_KEY, stillPending, 20);
}

export function installGlobalErrorHandlers(): void {
  if (typeof window === "undefined" || handlersInstalled) return;
  handlersInstalled = true;

  window.addEventListener("error", (event) => {
    const msg = event?.message || "Uncaught runtime error";
    if (/ResizeObserver loop/i.test(msg)) return;

    void reportError({
      source: "client_ui",
      severity: "fatal",
      code: "WINDOW_ONERROR",
      message: msg,
      error: event.error,
      stack: event.error?.stack || `${event.filename || ""}:${event.lineno || 0}:${event.colno || 0}`,
      context: {
        filename: event.filename,
        lineno: event.lineno,
        colno: event.colno,
      },
    });
  });

  window.addEventListener("unhandledrejection", (event) => {
    const reason = event?.reason;
    const info = buildErrorInfo(reason);
    if (info.code === "AUTH_REQUIRED" && !isTelegramWebApp()) {
      return;
    }

    void reportError({
      source: "client_promise",
      severity: "error",
      code: info.code || "UNHANDLED_REJECTION",
      message: info.message || "Unhandled Promise Rejection",
      error: reason,
      stack: info.stack,
    });
  });
}
