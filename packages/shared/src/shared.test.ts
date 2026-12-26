import { describe, expect, it } from "vitest";
import { ApiError, createApiClient, recordingAge, type Tokens, type TokenStore } from "./client";
import { deliveryFacts, formatClock, needsSetup, nextReminderDates, parseNames } from "./format";
import { BAND_LABELS, CONSENT_VERSION } from "./types";

function memoryStore(initial: Tokens | null): TokenStore & { current: Tokens | null } {
  const store = {
    current: initial,
    async load() {
      return store.current;
    },
    async save(tokens: Tokens) {
      store.current = tokens;
    },
    async clear() {
      store.current = null;
    },
  };
  return store;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("format", () => {
  it("formats the timer", () => {
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock(65.9)).toBe("1:05");
    expect(formatClock(90)).toBe("1:30");
  });

  it("describes delivery in plain facts", () => {
    expect(deliveryFacts({ wpm: 141.6, fillers: 1, pauses: 2 })).toEqual(["142 words a minute", "1 filler word", "2 long pauses"]);
  });

  it("labels bands as words only", () => {
    expect(Object.values(BAND_LABELS)).toEqual(["Needs Work", "Solid", "Strong"]);
  });

  it("plans 7 reminders and skips today when the rep is done or the time has passed", () => {
    const morning = new Date(2026, 9, 5, 8, 0, 0);
    const pending = nextReminderDates("19:30", false, morning);
    expect(pending).toHaveLength(7);
    expect(pending[0]).toEqual(new Date(2026, 9, 5, 19, 30, 0));

    const done = nextReminderDates("19:30", true, morning);
    expect(done[0]).toEqual(new Date(2026, 9, 6, 19, 30, 0));

    const late = nextReminderDates("19:30", false, new Date(2026, 9, 5, 21, 0, 0));
    expect(late[0]).toEqual(new Date(2026, 9, 6, 19, 30, 0));
  });
});

describe("api client", () => {
  it("saves tokens on login and sends the bearer token", async () => {
    const store = memoryStore(null);
    const seen: Array<string | null> = [];
    const api = createApiClient({
      baseUrl: "http://api.test",
      tokens: store,
      fetchImpl: async (input, init) => {
        const url = String(input);
        if (url.endsWith("/api/auth/login")) {
          return json(200, { user: { id: 1 }, accessToken: "a1", refreshToken: "r1", expiresIn: 900 });
        }
        seen.push(new Headers(init?.headers).get("Authorization"));
        return json(200, { user: { id: 1, name: "Asha" } });
      },
    });
    await api.login({ email: "a@b.co", password: "x" });
    expect(store.current).toEqual({ accessToken: "a1", refreshToken: "r1" });
    expect((await api.me()).name).toBe("Asha");
    expect(seen).toEqual(["Bearer a1"]);
  });

  it("refreshes once on 401 and retries the request", async () => {
    const store = memoryStore({ accessToken: "old", refreshToken: "r1" });
    const calls: string[] = [];
    const api = createApiClient({
      baseUrl: "",
      tokens: store,
      fetchImpl: async (input, init) => {
        const url = String(input);
        calls.push(url);
        if (url === "/api/auth/refresh") return json(200, { user: {}, accessToken: "new", refreshToken: "r2", expiresIn: 900 });
        const auth = new Headers(init?.headers).get("Authorization");
        return auth === "Bearer new" ? json(200, { units: [] }) : json(401, { error: { code: "unauthorized", message: "expired" } });
      },
    });
    await expect(api.path()).resolves.toEqual({ units: [] });
    expect(calls).toEqual(["/api/path", "/api/auth/refresh", "/api/path"]);
    expect(store.current).toEqual({ accessToken: "new", refreshToken: "r2" });
  });

  it("signs out when the refresh token is rejected", async () => {
    const store = memoryStore({ accessToken: "old", refreshToken: "bad" });
    let signedOut = false;
    const api = createApiClient({
      baseUrl: "",
      tokens: store,
      onSignedOut: () => (signedOut = true),
      fetchImpl: async () => json(401, { error: { code: "unauthorized", message: "nope" } }),
    });
    await expect(api.path()).rejects.toMatchObject({ status: 401 });
    expect(store.current).toBeNull();
    expect(signedOut).toBe(true);
  });

  it("surfaces API error messages and network failures", async () => {
    const store = memoryStore({ accessToken: "a", refreshToken: "r" });
    const api = createApiClient({
      baseUrl: "",
      tokens: store,
      fetchImpl: async () => json(503, { error: { code: "grader_unavailable", message: "Try again", retryable: true } }),
    });
    await expect(api.path()).rejects.toMatchObject({ status: 503, code: "grader_unavailable", message: "Try again", retryable: true });

    const offline = createApiClient({
      baseUrl: "",
      tokens: store,
      fetchImpl: async () => {
        throw new TypeError("Failed to fetch");
      },
    });
    const err = await offline.path().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 0, code: "network", retryable: true });
  });

  it("never throws from logEvent", async () => {
    const api = createApiClient({
      baseUrl: "",
      tokens: memoryStore({ accessToken: "a", refreshToken: "r" }),
      fetchImpl: async () => json(500, {}),
    });
    await expect(api.logEvent("app_open")).resolves.toBeUndefined();
  });
});

describe("parseNames", () => {
  it("splits at commas and new lines and drops blanks and repeats", () => {
    expect(parseNames("Anurag  University, Arcanis,\n arcanis, , x\nPlayers IQ")).toEqual(["Anurag University", "Arcanis", "Players IQ"]);
  });
});

describe("needsSetup", () => {
  it("asks again when the consent text is newer than the one agreed to", () => {
    expect(needsSetup({ onboarded: true, consentVersion: CONSENT_VERSION })).toBe(false);
    expect(needsSetup({ onboarded: true, consentVersion: CONSENT_VERSION - 1 })).toBe(true);
    expect(needsSetup({ onboarded: false, consentVersion: CONSENT_VERSION })).toBe(true);
  });
});

describe("recordingAge", () => {
  it("is whole seconds and never negative, whatever the clock did", () => {
    expect(recordingAge(1_000, 61_400)).toBe("60");
    expect(recordingAge(90_000, 10_000)).toBe("0");
  });
});

describe("deliveryFacts", () => {
  it("says so when pace or pauses were not measured", () => {
    expect(deliveryFacts({ wpm: null, fillers: 1, pauses: null })).toEqual(["pace not measured", "1 filler word", "pauses not measured"]);
  });
});
