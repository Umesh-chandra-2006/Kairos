import { describe, expect, it } from "vitest";
import { ApiError, createApiClient, type Tokens } from "./client";
import { restoreSession } from "./restore";
import type { PublicUser } from "./types";

const user = { id: 1, name: "Asha" } as PublicUser;
const app = (me: () => Promise<PublicUser>, session = true) => ({ hasSession: async () => session, me });

describe("restoreSession", () => {
  it("signs in a user Kairos knows, and asks for sign-in when there is no session", async () => {
    expect(await restoreSession(app(async () => user))).toEqual({ state: "signed_in", user });
    expect(await restoreSession(app(async () => user, false))).toEqual({ state: "signed_out" });
  });

  it("does not ask for a password when Kairos cannot be reached", async () => {
    for (const error of [new ApiError(0, "network", "x", true), new ApiError(503, "unavailable", "x", true), new ApiError(500, "internal", "x"), new SyntaxError("<html>")]) {
      expect(await restoreSession(app(() => Promise.reject(error)))).toMatchObject({ state: "unreachable" });
    }
  });

  it("asks for sign-in when Kairos rejects the session", async () => {
    expect(await restoreSession(app(() => Promise.reject(new ApiError(401, "unauthorized", "x"))))).toEqual({ state: "signed_out" });
  });

  it("keeps the stored sign-in when the phone is offline", async () => {
    let stored: Tokens | null = { accessToken: "a", refreshToken: "r" };
    const client = createApiClient({
      baseUrl: "https://kairos.test",
      tokens: { load: async () => stored, save: async (t) => void (stored = t), clear: async () => void (stored = null) },
      fetchImpl: (async () => Promise.reject(new TypeError("Network request failed"))) as unknown as typeof fetch,
    });
    expect((await restoreSession(client)).state).toBe("unreachable");
    expect(stored).not.toBeNull();
  });
});
