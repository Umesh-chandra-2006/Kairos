import { describe, expect, it } from "vitest";
import { ApiError, createApiClient, type Tokens } from "./client";
import { sendRecording } from "./sending";

/** A device store and a server that can be told how to behave. */
function setup(send: () => Promise<string>) {
  const device = new Set<string>();
  const steps = {
    keep: async () => Boolean(device.add("rep-1")),
    send,
    forget: async () => void device.delete("rep-1"),
  };
  return { device, steps };
}

describe("sendRecording", () => {
  it("still has the recording when the app is closed while grading runs", async () => {
    let sending = () => {};
    const started = new Promise<void>((resolve) => (sending = resolve));
    const { device, steps } = setup(() => {
      sending();
      return new Promise(() => {}); // the app is closed: no answer ever arrives
    });
    void sendRecording(steps);
    await started;
    expect([...device]).toEqual(["rep-1"]);
  });

  it("removes the copy once the server has answered", async () => {
    const { device, steps } = setup(async () => "graded");
    expect(await sendRecording(steps)).toEqual({ ok: true, result: "graded" });
    expect(device.size).toBe(0);
  });

  it.each([
    ["no connection", new ApiError(0, "network", "x", true)],
    ["a busy server", new ApiError(503, "grader_unavailable", "x", true)],
    ["a lost sign-in", new ApiError(401, "unauthorized", "x")],
    ["a reply that is not from Kairos", new SyntaxError("Unexpected token <")],
  ])("keeps the copy after %s", async (_name, error) => {
    const { device, steps } = setup(() => Promise.reject(error));
    expect(await sendRecording(steps)).toEqual({ ok: false, error, kept: true });
    expect(device.size).toBe(1);
  });

  it("does not keep a recording the server will never take", async () => {
    const error = new ApiError(404, "not_found", "No such lesson");
    const { device, steps } = setup(() => Promise.reject(error));
    expect(await sendRecording(steps)).toEqual({ ok: false, error, kept: false });
    expect(device.size).toBe(0);
  });

  it("sends even when the device cannot store it, and does not claim it is saved", async () => {
    const { steps } = setup(async () => "graded");
    const full = { ...steps, keep: () => Promise.reject(new Error("disk full")) };
    expect(await sendRecording(full)).toEqual({ ok: true, result: "graded" });
    const offline = { ...full, send: () => Promise.reject(new ApiError(0, "network", "x", true)) };
    expect(await sendRecording(offline)).toMatchObject({ ok: false, kept: false });
  });
});

describe("a server that is restarting while the sign-in is renewed", () => {
  function phone(refreshStatus: number) {
    let tokens: Tokens | null = { accessToken: "expired", refreshToken: "r" };
    let signedOut = false;
    const api = createApiClient({
      baseUrl: "",
      tokens: { load: async () => tokens, save: async (t) => void (tokens = t), clear: async () => void (tokens = null) },
      onSignedOut: () => (signedOut = true),
      fetchImpl: (async (url: string) =>
        url.includes("/refresh")
          ? new Response("<html>Bad gateway</html>", { status: refreshStatus })
          : new Response("{}", { status: 401 })) as unknown as typeof fetch,
    });
    const { device, steps } = setup(() => api.submitTake(1, new Blob(["x"]), "key-1").then(() => "graded"));
    return { device, steps, state: () => ({ signedIn: tokens !== null, signedOut }) };
  }

  it.each([502, 503, 429, 500])("keeps the recording and the sign-in when the renewal gets %i", async (status) => {
    const { device, steps, state } = phone(status);
    expect(await sendRecording(steps)).toMatchObject({ ok: false, kept: true, error: { status, retryable: true } });
    expect(device.size).toBe(1);
    expect(state()).toEqual({ signedIn: true, signedOut: false });
  });

  it("signs out when the renewal is refused, and still keeps the recording", async () => {
    const { device, steps, state } = phone(401);
    expect(await sendRecording(steps)).toMatchObject({ ok: false, kept: true, error: { status: 401 } });
    expect(device.size).toBe(1);
    expect(state()).toEqual({ signedIn: false, signedOut: true });
  });
});
