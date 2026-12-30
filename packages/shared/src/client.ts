import type {
  AppConfig,
  AuthResult,
  HistoryPage,
  OnboardingInput,
  PathView,
  ProgressOverview,
  PublicUser,
  ReplayView,
  SentState,
  SubmitTakeResult,
  SurveyAnswer,
  TakeView,
} from "./types";

/** Error from the API, or a network failure (status 0). */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly retryable: boolean = false,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** The Recording-Age header: whole seconds since the recording ended. */
export function recordingAge(finishedAt: number, now = Date.now()): string {
  return String(Math.max(0, Math.round((now - finishedAt) / 1000)));
}

export interface Tokens {
  accessToken: string;
  refreshToken: string;
}

/** Where tokens live: localStorage on web, SecureStore on mobile. */
export interface TokenStore {
  load(): Promise<Tokens | null>;
  save(tokens: Tokens): Promise<void>;
  clear(): Promise<void>;
}

export interface ApiClientOptions {
  /** e.g. "http://localhost:4000" or "" for same origin. No trailing slash. */
  baseUrl: string;
  tokens: TokenStore;
  /** Called when the session can no longer be refreshed. */
  onSignedOut?: () => void;
  /**
   * Deletes the recordings kept on this device. Called when the user signs out or deletes the
   * account, but not when a session merely runs out: then the recording waits for the next sign-in.
   */
  wipeDevice?: () => Promise<void>;
  fetchImpl?: typeof fetch;
}

async function parseError(res: Response): Promise<ApiError> {
  try {
    const body = (await res.json()) as { error?: { code?: string; message?: string; retryable?: boolean } };
    return new ApiError(
      res.status,
      body.error?.code ?? "internal",
      body.error?.message ?? "Something went wrong",
      body.error?.retryable ?? false,
    );
  } catch {
    return new ApiError(res.status, "internal", "Something went wrong", res.status >= 500);
  }
}

export function createApiClient(options: ApiClientOptions) {
  const doFetch: typeof fetch = options.fetchImpl ?? ((input, init) => fetch(input, init));
  let refreshing: Promise<Tokens | null> | null = null;

  async function rawFetch(path: string, init: RequestInit): Promise<Response> {
    try {
      return await doFetch(`${options.baseUrl}${path}`, init);
    } catch {
      throw new ApiError(0, "network", "Cannot reach the server. Check your connection and try again.", true);
    }
  }

  async function saveAuth(result: AuthResult): Promise<AuthResult> {
    await options.tokens.save({ accessToken: result.accessToken, refreshToken: result.refreshToken });
    return result;
  }

  /**
   * One refresh at a time, shared by all callers that hit a 401 together.
   * Null means the session is over. A server that is restarting or busy throws
   * a retryable error instead: the user is still signed in.
   */
  function refresh(): Promise<Tokens | null> {
    if (!refreshing) {
      refreshing = (async () => {
        const current = await options.tokens.load();
        if (!current) return null;
        const res = await rawFetch("/api/auth/refresh", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refreshToken: current.refreshToken }),
        });
        if (!res.ok) {
          // Only a rejected token ends the session; a server error keeps it.
          if (res.status !== 401) {
            throw new ApiError(res.status, "unavailable", "Kairos is not reachable right now. Try again in a minute.", true);
          }
          await options.tokens.clear();
          options.onSignedOut?.();
          return null;
        }
        const result = (await res.json()) as AuthResult;
        await saveAuth(result);
        return { accessToken: result.accessToken, refreshToken: result.refreshToken };
      })().finally(() => {
        refreshing = null;
      });
    }
    return refreshing;
  }

  /**
   * Runs a request with the access token and retries once after a refresh on 401.
   * `send` receives the Authorization header value.
   */
  async function withAuth<T>(send: (authorization: string) => Promise<T>, isUnauthorized: (result: T) => boolean): Promise<T> {
    const tokens = await options.tokens.load();
    if (!tokens) throw new ApiError(401, "unauthorized", "Sign in to continue");
    const first = await send(`Bearer ${tokens.accessToken}`);
    if (!isUnauthorized(first)) return first;
    const renewed = await refresh();
    if (!renewed) throw new ApiError(401, "unauthorized", "Sign in to continue");
    return send(`Bearer ${renewed.accessToken}`);
  }

  async function authed(path: string, init: RequestInit = {}): Promise<Response> {
    const res = await withAuth(
      (authorization) => rawFetch(path, { ...init, headers: { ...(init.headers as Record<string, string>), Authorization: authorization } }),
      (r) => r.status === 401,
    );
    if (!res.ok) throw await parseError(res);
    return res;
  }

  async function authedJson<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await authed(path, {
      method,
      headers: body === undefined ? {} : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
  }

  async function publicGet<T>(path: string): Promise<T> {
    const res = await rawFetch(path, { method: "GET" });
    if (!res.ok) throw await parseError(res);
    return (await res.json()) as T;
  }

  async function publicJson<T>(path: string, body: unknown): Promise<T> {
    const res = await rawFetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw await parseError(res);
    return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
  }

  /** Leaving must never fail because a file could not be deleted. */
  async function wipeDevice(): Promise<void> {
    await options.wipeDevice?.().catch(() => undefined);
  }

  return {
    baseUrl: options.baseUrl,
    withAuth,

    config(): Promise<AppConfig> {
      return publicGet<AppConfig>("/api/config");
    },
    async register(input: { email: string; password: string; name: string; inviteCode?: string; adult: true }): Promise<AuthResult> {
      return saveAuth(await publicJson<AuthResult>("/api/auth/register", input));
    },
    async login(input: { email: string; password: string }): Promise<AuthResult> {
      return saveAuth(await publicJson<AuthResult>("/api/auth/login", input));
    },
    async logout(): Promise<void> {
      const tokens = await options.tokens.load();
      await options.tokens.clear();
      await wipeDevice();
      if (tokens) {
        await publicJson<void>("/api/auth/logout", { refreshToken: tokens.refreshToken }).catch(() => undefined);
      }
    },
    async hasSession(): Promise<boolean> {
      return (await options.tokens.load()) !== null;
    },

    async me(): Promise<PublicUser> {
      return (await authedJson<{ user: PublicUser }>("GET", "/api/me")).user;
    },
    async updateMe(input: OnboardingInput): Promise<PublicUser> {
      return (await authedJson<{ user: PublicUser }>("PATCH", "/api/me", input)).user;
    },
    async changePassword(currentPassword: string, newPassword: string): Promise<void> {
      await saveAuth(await authedJson<AuthResult>("POST", "/api/me/password", { currentPassword, newPassword }));
    },
    async deleteAccount(password: string): Promise<void> {
      await authedJson<void>("DELETE", "/api/me", { password });
      await options.tokens.clear();
      await wipeDevice();
    },

    path(): Promise<PathView> {
      return authedJson<PathView>("GET", "/api/path");
    },
    /** Past reps, newest first; pass the last page's `nextBefore` for older ones. */
    history(before?: number): Promise<HistoryPage> {
      return authedJson<HistoryPage>("GET", `/api/takes${before ? `?before=${before}` : ""}`);
    },
    progress(): Promise<ProgressOverview> {
      return authedJson<ProgressOverview>("GET", "/api/progress");
    },
    /** One rep, and whether to ask now if its grade felt fair. */
    async take(id: number): Promise<TakeView & { askSurvey: boolean }> {
      const { take, askSurvey } = await authedJson<{ take: TakeView; askSurvey: boolean }>("GET", `/api/takes/${id}`);
      return { ...take, askSurvey };
    },
    /** Deletes the recording, its transcript, stats and grade. The streak and XP stay. */
    deleteTake(id: number): Promise<void> {
      return authedJson<void>("DELETE", `/api/takes/${id}`);
    },
    replay(unitId: number): Promise<ReplayView> {
      return authedJson<ReplayView>("GET", `/api/units/${unitId}/replay`);
    },

    /**
     * Web upload: the recording Blob is the request body. Mobile uploads the file natively via `withAuth`.
     * `clientKey` identifies this recording: sending the same recording again with the same key
     * returns the first result instead of grading it twice. `finishedAt` (this device's clock) lets a
     * rep that is sent late count for the day it was spoken.
     */
    async submitTake(lessonId: number, audio: Blob, clientKey?: string, finishedAt?: number): Promise<SubmitTakeResult> {
      const headers: Record<string, string> = { "Content-Type": audio.type || "audio/webm" };
      if (clientKey) headers["Idempotency-Key"] = clientKey;
      if (finishedAt !== undefined) headers["Recording-Age"] = recordingAge(finishedAt);
      const res = await authed(`/api/takes?lessonId=${lessonId}`, { method: "POST", headers, body: audio });
      return (await res.json()) as SubmitTakeResult;
    },
    /** Whether a recording sent earlier has arrived, and its result if it is graded. */
    sent(clientKey: string): Promise<SentState> {
      return authedJson<SentState>("GET", `/api/takes/sent/${encodeURIComponent(clientKey)}`);
    },
    takeAudioPath(takeId: number): string {
      return `/api/takes/${takeId}/audio`;
    },
    /** Web playback: fetches the audio with the auth header and returns a Blob. */
    async takeAudio(takeId: number): Promise<Blob> {
      return (await authed(`/api/takes/${takeId}/audio`)).blob();
    },

    logEvent(type: "app_open" | "replay", meta?: Record<string, string | number | boolean | null>): Promise<void> {
      // Measurement must never break the app.
      return authedJson<void>("POST", "/api/events", { type, meta }).catch(() => undefined);
    },
    answerSurvey(takeId: number, answer: SurveyAnswer): Promise<void> {
      return authedJson<void>("POST", "/api/survey", { takeId, answer });
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
