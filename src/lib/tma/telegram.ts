// Telegram WebApp SDK Safe Wrapper, Readiness Barrier, Low-level Transport & Haptic Manager
// Tailored for 100% Pure Telegram Mini App (TMA) Experience

declare global {
  interface Window {
    TelegramWebviewProxy?: unknown;
    Telegram?: {
      WebApp?: {
        ready: () => void;
        expand: () => void;
        close: () => void;
        version?: string;
        platform?: string;
        isExpanded: boolean;
        viewportHeight: number;
        viewportStableHeight: number;
        headerColor: string;
        backgroundColor: string;
        colorScheme: "light" | "dark";
        themeParams: Record<string, string>;
        initData: string;
        initDataUnsafe: {
          query_id?: string;
          user?: {
            id: number;
            first_name: string;
            last_name?: string;
            username?: string;
            language_code?: string;
            is_premium?: boolean;
          };
          receiver?: unknown;
          chat?: unknown;
          chat_type?: string;
          chat_instance?: string;
          start_param?: string;
          auth_date?: number;
          hash?: string;
        };
        requestFullscreen?: () => void;
        exitFullscreen?: () => void;
        isFullscreen?: boolean;
        disableVerticalSwipes?: () => void;
        enableVerticalSwipes?: () => void;
        isVerticalSwipesEnabled?: boolean;
        enableClosingConfirmation?: () => void;
        disableClosingConfirmation?: () => void;
        isClosingConfirmationEnabled?: boolean;
        setHeaderColor?: (color: string) => void;
        setBackgroundColor?: (color: string) => void;
        BackButton?: {
          isVisible: boolean;
          show: () => void;
          hide: () => void;
          onClick: (cb: () => void) => void;
          offClick: (cb: () => void) => void;
        };
        HapticFeedback?: {
          impactOccurred: (style: "light" | "medium" | "heavy" | "rigid" | "soft") => void;
          notificationOccurred: (type: "error" | "success" | "warning") => void;
          selectionChanged: () => void;
        };
        safeAreaInset?: {
          top: number;
          bottom: number;
          left: number;
          right: number;
        };
        contentSafeAreaInset?: {
          top: number;
          bottom: number;
          left: number;
          right: number;
        };
        CloudStorage?: {
          setItem: (key: string, value: string, callback?: (error: Error | null, success?: boolean) => void) => void;
          getItem: (key: string, callback: (error: Error | null, value?: string) => void) => void;
          getItems: (keys: string[], callback: (error: Error | null, values?: Record<string, string>) => void) => void;
          removeItem: (key: string, callback?: (error: Error | null, success?: boolean) => void) => void;
          getKeys: (callback: (error: Error | null, keys?: string[]) => void) => void;
        };
        shareToStory?: (mediaUrl: string, params?: { text?: string; widget_link?: { url: string; name?: string } }) => void;
        Serverless?: {
          call: (endpoint: string, input: unknown, callback: (err: unknown, result: unknown) => void) => void;
        };
        isVersionAtLeast?: (version: string) => boolean;
        onEvent: (eventType: string, eventHandler: () => void) => void;
        offEvent: (eventType: string, eventHandler: () => void) => void;
      };
    };
  }
}

export type TransportErrorCode =
  | "AUTH_REQUIRED"
  | "OFFLINE"
  | "TIMEOUT"
  | "ENDPOINT_ERROR"
  | "SERVER_ERROR"
  | "NETWORK_ERROR";

export class ServerlessTransportError extends Error {
  code: TransportErrorCode;
  status?: number;
  endpoint: string;
  parameters?: Record<string, unknown>;

  constructor(
    message: string,
    options: {
      code: TransportErrorCode;
      endpoint: string;
      status?: number;
      parameters?: Record<string, unknown>;
    }
  ) {
    super(message);
    this.name = "ServerlessTransportError";
    this.code = options.code;
    this.endpoint = options.endpoint;
    this.status = options.status;
    this.parameters = options.parameters;
  }
}

interface RawServerlessErrShape {
  type?: string;
  code?: number;
  message?: string;
  description?: string;
  parameters?: Record<string, unknown>;
}

let sdkReadyPromise: Promise<boolean> | null = null;

export function ensureTelegramSdkReady(timeoutMs = 3500): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);

  const checkReady = () => {
    const tg = window.Telegram?.WebApp;
    return Boolean(tg && (tg.Serverless?.call || tg.initData));
  };

  if (checkReady()) return Promise.resolve(true);
  if (sdkReadyPromise) return sdkReadyPromise;

  sdkReadyPromise = new Promise<boolean>((resolve) => {
    const start = Date.now();
    const looksLikeTmaContext =
      window.location.hash.includes("tgWebAppData=") ||
      Boolean(window.TelegramWebviewProxy) ||
      Boolean(window.Telegram?.WebApp);

    const effectiveTimeout = looksLikeTmaContext ? timeoutMs : Math.min(timeoutMs, 450);

    const interval = window.setInterval(() => {
      if (checkReady()) {
        window.clearInterval(interval);
        sdkReadyPromise = null;
        resolve(true);
        return;
      }
      if (Date.now() - start >= effectiveTimeout) {
        window.clearInterval(interval);
        sdkReadyPromise = null;
        resolve(Boolean(window.Telegram?.WebApp?.initData || window.Telegram?.WebApp?.Serverless));
      }
    }, 30);
  });

  return sdkReadyPromise;
}

export function getTelegramInitData(): string {
  if (typeof window === "undefined") return "";
  const direct = window.Telegram?.WebApp?.initData;
  if (direct) return direct;

  try {
    const hash = window.location.hash;
    if (hash && hash.includes("tgWebAppData=")) {
      const match = hash.match(/tgWebAppData=([^&]+)/);
      if (match && match[1]) {
        return decodeURIComponent(match[1]);
      }
    }
  } catch {}
  return "";
}

function safeBtoa(str: string): string {
  try {
    return window.btoa(str);
  } catch {
    try {
      return window.btoa(
        encodeURIComponent(str).replace(/%([0-9A-F]{2})/g, (_, p1: string) =>
          String.fromCharCode(parseInt(p1, 16))
        )
      );
    } catch {
      return "";
    }
  }
}

function unwrapServerlessResponse<T>(data: unknown): T {
  if (data && typeof data === "object" && "result" in data) {
    const inner = (data as { result?: unknown }).result;
    if (inner !== undefined) {
      return inner as T;
    }
  }
  return data as T;
}

/**
 * Low-level strict transport to tgcloud endpoints (/api/<endpoint>).
 */
export async function rawServerlessCall<T = Record<string, unknown>>(
  endpoint: string,
  payload: unknown = {},
  options?: { timeoutMs?: number }
): Promise<T> {
  if (typeof window === "undefined") {
    throw new ServerlessTransportError("Server-side execution not allowed", {
      code: "AUTH_REQUIRED",
      endpoint,
    });
  }

  if (typeof navigator !== "undefined" && !navigator.onLine) {
    throw new ServerlessTransportError("No internet connection", {
      code: "OFFLINE",
      endpoint,
    });
  }

  await ensureTelegramSdkReady();

  const tg = window.Telegram?.WebApp;
  const timeoutMs = options?.timeoutMs ?? 12000;

  if (tg?.Serverless && typeof tg.Serverless.call === "function") {
    return await new Promise<T>((resolve, reject) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(
            new ServerlessTransportError(`Request timeout after ${timeoutMs}ms (${endpoint})`, {
              code: "TIMEOUT",
              endpoint,
            })
          );
        }
      }, timeoutMs);

      try {
        tg.Serverless!.call(endpoint, payload, (err: unknown, res: unknown) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);

          if (err) {
            const shape: RawServerlessErrShape =
              typeof err === "object" && err !== null ? (err as RawServerlessErrShape) : {};
            const errType = String(shape.type || "");
            const rawMsg = String(shape.message || shape.description || err || "Endpoint error");
            const host = typeof window !== "undefined" ? window.location.host : "";
            const isWrongOrigin =
              Boolean(host) &&
              !host.endsWith(".tgcloud.ai") &&
              !host.startsWith("localhost") &&
              !host.startsWith("127.0.0.1");
            const errMsg =
              isWrongOrigin && /Unexpected response|404|405/i.test(rawMsg)
                ? `Неверный домен (${host}). Откройте через кнопку в боте (app8814128552.tgcloud.ai). [${rawMsg}]`
                : `${rawMsg}${host && !host.endsWith(".tgcloud.ai") ? ` [${host}]` : ""}`;
            const isAuth =
              shape.code === 401 ||
              errType === "UNAUTHORIZED" ||
              /401|unauthorized/i.test(rawMsg);
            const isNetwork =
              errType === "NETWORK_ERROR" ||
              /network error|load failed|failed to fetch|networkerror|fetch failed|network request failed/i.test(
                rawMsg
              );
            const code: TransportErrorCode = isAuth
              ? "AUTH_REQUIRED"
              : errType === "ENDPOINT_ERROR"
              ? "ENDPOINT_ERROR"
              : isNetwork
              ? "NETWORK_ERROR"
              : "SERVER_ERROR";

            reject(
              new ServerlessTransportError(errMsg, {
                code,
                endpoint,
                status: isAuth
                  ? 401
                  : errType === "ENDPOINT_ERROR"
                  ? 400
                  : isNetwork
                  ? 0
                  : 500,
                parameters: shape.parameters,
              })
            );
            return;
          }

          resolve(unwrapServerlessResponse<T>(res));
        });
      } catch (sdkErr: unknown) {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          const msg = sdkErr instanceof Error ? sdkErr.message : String(sdkErr);
          reject(
            new ServerlessTransportError(msg, {
              code: "SERVER_ERROR",
              endpoint,
            })
          );
        }
      }
    });
  }

  const initData = getTelegramInitData();
  if (!initData) {
    throw new ServerlessTransportError(
      "Откройте приложение внутри Telegram-бота (отсутствует Telegram initData)",
      {
        code: "AUTH_REQUIRED",
        status: 401,
        endpoint,
      }
    );
  }

  const authHeader = safeBtoa(initData);
  if (!authHeader) {
    throw new ServerlessTransportError("Failed encoding Telegram initData", {
      code: "AUTH_REQUIRED",
      status: 401,
      endpoint,
    });
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`/api/${endpoint}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `TMA ${authHeader}`,
      },
      body: JSON.stringify(payload ?? {}),
      signal: controller.signal,
    });

    let data: Record<string, unknown> | null = null;
    try {
      data = (await res.json()) as Record<string, unknown>;
    } catch {
      data = null;
    }

    if (res.status === 401) {
      throw new ServerlessTransportError(
        String(data?.description || "Сессия Telegram не авторизована (401)"),
        { code: "AUTH_REQUIRED", status: 401, endpoint }
      );
    }

    if (!res.ok || data?.ok === false) {
      const code =
        data?.error_type === "ENDPOINT_ERROR" || res.status === 400
          ? "ENDPOINT_ERROR"
          : "SERVER_ERROR";
      throw new ServerlessTransportError(
        String(data?.description || data?.message || data?.error || `HTTP ${res.status} (${endpoint})`),
        {
          code,
          status: res.status,
          endpoint,
          parameters: (data?.parameters as Record<string, unknown> | undefined),
        }
      );
    }

    return unwrapServerlessResponse<T>(data);
  } catch (err: unknown) {
    if (err instanceof ServerlessTransportError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new ServerlessTransportError(`Timeout invoking ${endpoint}`, {
        code: "TIMEOUT",
        endpoint,
      });
    }
    const msg = err instanceof Error ? err.message : `Network failure invoking ${endpoint}`;
    throw new ServerlessTransportError(msg, {
      code: "NETWORK_ERROR",
      endpoint,
    });
  } finally {
    window.clearTimeout(timer);
  }
}

export function isTelegramWebApp(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean(window.Telegram?.WebApp?.initData || window.Telegram?.WebApp?.initDataUnsafe?.user);
}

export function getTelegramUser() {
  if (typeof window === "undefined") return null;

  let user = window.Telegram?.WebApp?.initDataUnsafe?.user;
  if (user?.id) {
    try {
      localStorage.setItem("smt_tg_user_id", String(user.id));
      localStorage.setItem("smt_tg_user_data", JSON.stringify(user));
    } catch {}
    return user;
  }

  try {
    const rawInitData = getTelegramInitData();
    if (rawInitData) {
      const params = new URLSearchParams(rawInitData);
      const userStr = params.get("user");
      if (userStr) {
        user = JSON.parse(userStr);
        if (user?.id) {
          localStorage.setItem("smt_tg_user_id", String(user.id));
          localStorage.setItem("smt_tg_user_data", JSON.stringify(user));
          return user;
        }
      }
    }
  } catch {}

  try {
    const cachedData = localStorage.getItem("smt_tg_user_data");
    if (cachedData) {
      const parsed = JSON.parse(cachedData);
      if (parsed?.id) return parsed;
    }
    const cachedId = localStorage.getItem("smt_tg_user_id");
    if (cachedId) {
      return { id: Number(cachedId), first_name: "Атлет" };
    }
  } catch {}

  return null;
}

export function initTelegramWebApp(): void {
  if (typeof window === "undefined") return;

  const tg = window.Telegram?.WebApp;
  if (!tg) return;

  try {
    tg.ready();
    tg.expand();

    if (typeof tg.requestFullscreen === "function") {
      try {
        tg.requestFullscreen();
      } catch {}
    }

    if (typeof tg.disableVerticalSwipes === "function") {
      try {
        tg.disableVerticalSwipes();
      } catch {}
    }

    if (typeof tg.setHeaderColor === "function") {
      try {
        tg.setHeaderColor("#020617");
      } catch {}
    }
    if (typeof tg.setBackgroundColor === "function") {
      try {
        tg.setBackgroundColor("#020617");
      } catch {}
    }

    const updateSafeArea = () => {
      const root = document.documentElement;
      const isTg = Boolean(
        window.Telegram?.WebApp?.initData || window.Telegram?.WebApp?.initDataUnsafe?.user
      );
      if (isTg) {
        root.classList.add("is-telegram");
        document.body?.classList.add("is-telegram");
      }

      const safeTop = tg.safeAreaInset?.top || 0;
      const contentTop = tg.contentSafeAreaInset?.top || 0;

      if (tg.safeAreaInset) {
        root.style.setProperty("--tg-safe-area-inset-top", `${safeTop}px`);
        root.style.setProperty("--tg-safe-area-inset-bottom", `${tg.safeAreaInset.bottom}px`);
        root.style.setProperty("--tg-safe-area-inset-left", `${tg.safeAreaInset.left}px`);
        root.style.setProperty("--tg-safe-area-inset-right", `${tg.safeAreaInset.right}px`);
      }
      if (tg.contentSafeAreaInset) {
        root.style.setProperty("--tg-content-safe-area-inset-top", `${contentTop}px`);
        root.style.setProperty("--tg-content-safe-area-inset-bottom", `${tg.contentSafeAreaInset.bottom}px`);
      }

      const effectiveTop = Math.max(safeTop, contentTop, isTg ? 62 : 0);
      root.style.setProperty("--tma-top-padding", `${effectiveTop}px`);
    };

    updateSafeArea();

    tg.onEvent("safeAreaChanged", updateSafeArea);
    tg.onEvent("contentSafeAreaChanged", updateSafeArea);
    tg.onEvent("fullscreenChanged", updateSafeArea);
  } catch (err) {
    console.warn("Telegram WebApp initialization notice:", err);
  }
}

export function setWorkoutActiveMode(isActive: boolean): void {
  if (typeof window === "undefined") return;
  const tg = window.Telegram?.WebApp;
  if (!tg) return;

  try {
    if (isActive) {
      if (typeof tg.disableVerticalSwipes === "function") tg.disableVerticalSwipes();
      if (typeof tg.enableClosingConfirmation === "function") tg.enableClosingConfirmation();
    } else {
      if (typeof tg.disableClosingConfirmation === "function") tg.disableClosingConfirmation();
    }
  } catch {}
}

export type HapticType =
  | "impact"
  | "selection"
  | "light"
  | "medium"
  | "heavy"
  | "rigid"
  | "soft"
  | "success"
  | "warning"
  | "error";

export function triggerHaptic(type: HapticType = "medium"): void {
  if (typeof window === "undefined") return;

  const tg = window.Telegram?.WebApp;
  const haptic = tg?.HapticFeedback;

  if (haptic) {
    try {
      if (type === "selection") {
        haptic.selectionChanged();
        return;
      }
      if (type === "success" || type === "warning" || type === "error") {
        haptic.notificationOccurred(type);
        return;
      }
      if (type === "light" || type === "medium" || type === "heavy" || type === "rigid" || type === "soft") {
        haptic.impactOccurred(type);
        return;
      }
      haptic.impactOccurred("medium");
      return;
    } catch {}
  }

  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    try {
      if (type === "success") {
        navigator.vibrate([80, 40, 100]);
      } else if (type === "warning" || type === "error") {
        navigator.vibrate([120, 60, 120]);
      } else if (type === "heavy") {
        navigator.vibrate(80);
      } else if (type === "selection" || type === "light") {
        navigator.vibrate(20);
      } else {
        navigator.vibrate(50);
      }
    } catch {}
  }
}

export function registerTgBackButton(onBack: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const tg = window.Telegram?.WebApp;
  const backBtn = tg?.BackButton;

  if (!backBtn) return () => {};

  try {
    backBtn.onClick(onBack);
    backBtn.show();

    return () => {
      try {
        backBtn.offClick(onBack);
        backBtn.hide();
      } catch {}
    };
  } catch {
    return () => {};
  }
}
