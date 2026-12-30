import OpenAI from "openai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GraderChain, MemoryQuotaStore, NOT_SERVED_MS, type ChainTarget } from "./chain";
import { cloudflareProvider } from "./cloudflare";
import { openRouterExtras } from "./openrouter";
import { rateLimitOf } from "./openaiCompatible";
import { LLMUnavailableError, type ChatJSONProvider, type ChatJSONRequest } from "./types";

type Reply = unknown | Error;

function fake(name: string, model: string, replies: Reply[]): ChatJSONProvider & { calls: ChatJSONRequest[] } {
  const calls: ChatJSONRequest[] = [];
  return {
    name,
    modelVersion: model,
    calls,
    async completeJSON(req) {
      calls.push(req);
      const next = replies.length > 1 ? replies.shift() : replies[0];
      if (next instanceof Error) throw next;
      return { json: next, usage: null };
    },
  };
}

function rateLimited(message: string, retryAfterSeconds?: number): Error {
  const headers = new Headers(retryAfterSeconds === undefined ? {} : { "retry-after": String(retryAfterSeconds) });
  return OpenAI.APIError.generate(429, { error: { message } }, message, headers);
}

const GOOD = { ok: true };
const REQ: ChatJSONRequest = { system: "s", user: "u", accept: (j) => (j as { ok?: boolean }).ok === true };

function chain(targets: ChainTarget[], clock = { t: Date.UTC(2026, 11, 20, 10) }) {
  const quota = new MemoryQuotaStore();
  const c = new GraderChain(targets, quota, { totalBudgetMs: 60_000, now: () => clock.t });
  return { c, quota, clock };
}

describe("GraderChain", () => {
  it("uses the first model that answers, with one call", async () => {
    const a = fake("openrouter", "m1", [GOOD]);
    const b = fake("groq", "m2", [GOOD]);
    const { c } = chain([
      { provider: a, quotaKey: "openrouter", dailyLimit: 50 },
      { provider: b, quotaKey: "groq:m2", dailyLimit: 100 },
    ]);
    const res = await c.completeJSON(REQ);
    expect(res).toMatchObject({ json: GOOD, model: "openrouter:m1" });
    expect([a.calls.length, b.calls.length]).toEqual([1, 0]);
  });

  it("moves on when a model errs or gives unusable output", async () => {
    const a = fake("openrouter", "m1", [new Error("HTTP 500")]);
    const b = fake("groq", "m2", [{ ok: false }]);
    const d = fake("groq", "m3", [GOOD]);
    const { c } = chain([
      { provider: a, quotaKey: "openrouter", dailyLimit: 50 },
      { provider: b, quotaKey: "groq:m2", dailyLimit: 100 },
      { provider: d, quotaKey: "groq:m3", dailyLimit: 100 },
    ]);
    expect((await c.completeJSON(REQ)).model).toBe("groq:m3");
  });

  it("does not ask a model that answered 404 again until later", async () => {
    const missing = OpenAI.APIError.generate(404, { error: { message: "Provider returned error" } }, "Provider returned error", new Headers());
    const a = fake("openrouter", "m1", [missing]);
    const b = fake("groq", "m2", [GOOD]);
    const targets = [
      { provider: a, quotaKey: "openrouter", dailyLimit: 50 },
      { provider: b, quotaKey: "groq:m2", dailyLimit: 100 },
    ];
    const { c, quota, clock } = chain(targets);
    for (let i = 0; i < 3; i++) expect((await c.completeJSON(REQ)).model).toBe("groq:m2");
    expect(a.calls).toHaveLength(1);
    expect(quota.counts.get("2026-12-20|openrouter")).toEqual({ requests: 1, failures: 1 });
    clock.t += NOT_SERVED_MS;
    await c.completeJSON(REQ);
    expect(a.calls).toHaveLength(2);

    // With no other model it is a failed try, not "busy", so a held rep does not wait for ever.
    const alone = chain([targets[0]!]);
    for (let i = 0; i < 2; i++) await expect(alone.c.completeJSON(REQ)).rejects.toMatchObject({ reason: "failed" });
  });

  it("never goes past a daily limit, and counts across models that share one", async () => {
    const a = fake("openrouter", "m1", [GOOD]);
    const a2 = fake("openrouter", "m1b", [GOOD]);
    const b = fake("groq", "m2", [GOOD]);
    const { c, quota } = chain([
      { provider: a, quotaKey: "openrouter", dailyLimit: 2 },
      { provider: a2, quotaKey: "openrouter", dailyLimit: 2 },
      { provider: b, quotaKey: "groq:m2", dailyLimit: 1 },
    ]);
    expect((await c.completeJSON(REQ)).model).toBe("openrouter:m1");
    expect((await c.completeJSON(REQ)).model).toBe("openrouter:m1");
    expect((await c.completeJSON(REQ)).model).toBe("groq:m2");
    await expect(c.completeJSON(REQ)).rejects.toMatchObject({ reason: "capacity" });
    expect(a.calls.length + a2.calls.length).toBe(2);
    expect(quota.counts.get("2026-12-20|openrouter")?.requests).toBe(2);
  });

  it("leaves a rate-limited model alone until it resets", async () => {
    const a = fake("groq", "m1", [rateLimited("Rate limit reached on requests per minute", 30), GOOD]);
    const b = fake("groq", "m2", [GOOD]);
    const { c, clock } = chain([
      { provider: a, quotaKey: "groq:m1", dailyLimit: 100 },
      { provider: b, quotaKey: "groq:m2", dailyLimit: 100 },
    ]);
    expect((await c.completeJSON(REQ)).model).toBe("groq:m2");
    expect((await c.completeJSON(REQ)).model).toBe("groq:m2");
    expect(a.calls).toHaveLength(1);
    clock.t += 31_000;
    expect((await c.completeJSON(REQ)).model).toBe("groq:m1");
  });

  it("treats OpenRouter's daily free limit as account-wide until the next UTC day", async () => {
    const a = fake("openrouter", "m1", [rateLimited("Rate limit exceeded: free-models-per-day"), GOOD]);
    const a2 = fake("openrouter", "m1b", [GOOD]);
    const b = fake("groq", "m2", [GOOD]);
    const { c, clock } = chain([
      { provider: a, quotaKey: "openrouter", dailyLimit: 50 },
      { provider: a2, quotaKey: "openrouter", dailyLimit: 50 },
      { provider: b, quotaKey: "groq:m2", dailyLimit: 100 },
    ]);
    expect((await c.completeJSON(REQ)).model).toBe("groq:m2");
    expect(a2.calls).toHaveLength(0);
    clock.t = Date.UTC(2026, 11, 21, 0, 5);
    expect((await c.completeJSON(REQ)).model).toBe("openrouter:m1");
  });

  it("says why it failed: capacity when limited, failed when models answered badly", async () => {
    const broken = chain([{ provider: fake("groq", "m1", [new Error("HTTP 500")]), quotaKey: "groq:m1", dailyLimit: 10 }]);
    await expect(broken.c.completeJSON(REQ)).rejects.toMatchObject({ reason: "failed" });
    const busy = chain([{ provider: fake("groq", "m1", [rateLimited("too many requests")]), quotaKey: "groq:m1", dailyLimit: 10 }]);
    const err = await busy.c.completeJSON(REQ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LLMUnavailableError);
    expect((err as LLMUnavailableError).reason).toBe("capacity");
    await expect(chain([]).c.completeJSON(REQ)).rejects.toMatchObject({ reason: "capacity" });
  });

  it("gives each call only the time left in the overall budget", async () => {
    const a = fake("groq", "m1", [GOOD]);
    const { c } = chain([{ provider: a, quotaKey: "groq:m1", dailyLimit: 10 }]);
    await c.completeJSON(REQ);
    expect(a.calls[0]!.timeoutMs).toBe(60_000);
  });
});

describe("rateLimitOf", () => {
  it("reads scope and wait time from a 429, and ignores other errors", () => {
    expect(rateLimitOf(rateLimited("Limit 100, Used 100 on requests per day (RPD)", 120))).toEqual({ scope: "day", retryAfterMs: 120_000 });
    expect(rateLimitOf(rateLimited("slow down"))).toEqual({ scope: "minute", retryAfterMs: null });
    expect(rateLimitOf(new Error("boom"))).toBeNull();
    expect(rateLimitOf(OpenAI.APIError.generate(500, { error: { message: "x" } }, "x", new Headers()))).toBeNull();
  });
});

describe("OpenRouter data rules", () => {
  it("sends paid models only to companies that keep nothing; free ones cannot ask for that", () => {
    expect(openRouterExtras("nvidia/nemotron-3-ultra-550b-a55b")).toEqual({ provider: { zdr: true, data_collection: "deny" } });
    expect(openRouterExtras("nvidia/nemotron-3-ultra-550b-a55b:free")).toEqual({});
  });
});

describe("Cloudflare", () => {
  afterEach(() => vi.unstubAllGlobals());
  const refusal = (code: number, message: string) =>
    Response.json({ result: null, success: false, errors: [{ code, message }], messages: [] }, { status: 429, headers: { "retry-after": "30" } });
  const usedUp = () => refusal(3036, "You have used up your daily free allocation of 10,000 neurons. Please upgrade");
  const cloudflare = () => cloudflareProvider("acc", "tok", "m", 1000);
  const good = () => Response.json({ choices: [{ message: { content: '{"ok":true}' } }] });

  it("tells a used-up day from a busy minute", async () => {
    vi.stubGlobal("fetch", async () => usedUp());
    expect(rateLimitOf(await cloudflare().completeJSON(REQ).catch((e) => e))).toEqual({ scope: "day", retryAfterMs: null });
    vi.stubGlobal("fetch", async () => refusal(3040, "Capacity temporarily exceeded, please try again."));
    expect(rateLimitOf(await cloudflare().completeJSON(REQ).catch((e) => e))).toEqual({ scope: "minute", retryAfterMs: 30_000 });
  });

  it("holds grades when the day's neurons are gone and asks again after 5:30 am in India", async () => {
    let calls = 0;
    vi.stubGlobal("fetch", async () => (++calls === 1 ? usedUp() : good()));
    const { c, clock } = chain([{ provider: cloudflare(), quotaKey: "cloudflare", dailyLimit: 0 }], { t: Date.parse("2026-12-30T10:00:00Z") });
    expect(c.allowanceResetAt()).toBeNull();
    await expect(c.completeJSON(REQ)).rejects.toMatchObject({ reason: "capacity" });
    expect(c.allowanceResetAt()).toBe(Date.parse("2026-12-31T05:31:00+05:30"));
    clock.t = Date.parse("2026-12-31T05:29:00+05:30");
    await expect(c.completeJSON(REQ)).rejects.toMatchObject({ reason: "capacity" });
    expect(calls).toBe(1);
    clock.t = Date.parse("2026-12-31T05:32:00+05:30");
    await expect(c.completeJSON(REQ)).resolves.toMatchObject({ model: "cloudflare:m" });
  });

  it("is called directly, not through AI Gateway", async () => {
    let url = "";
    let headers = new Headers();
    vi.stubGlobal("fetch", async (u: unknown, init: RequestInit) => {
      url = String(u);
      headers = new Headers(init.headers);
      return Response.json({ choices: [{ message: { content: '{"a":1}' } }], usage: { prompt_tokens: 9, completion_tokens: 3 } });
    });
    const res = await cloudflareProvider("acc", "tok", "@cf/google/x", 1000).completeJSON({ system: "s", user: "u" });
    expect(url).toBe("https://api.cloudflare.com/client/v4/accounts/acc/ai/v1/chat/completions");
    expect([...headers.keys()].filter((k) => k.startsWith("cf-aig"))).toEqual([]);
    expect(res).toMatchObject({ model: "cloudflare:@cf/google/x", usage: { promptTokens: 9, completionTokens: 3 } });
  });
});
