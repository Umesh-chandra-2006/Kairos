import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadEnv } from "@kairos/config";
import { AssemblyAIClient, AssemblyAIProvider, cleanTerms, mergeHesitations } from "./assemblyai";
import { ASRBusyError, type ASRProvider, type ASRResult, type ASRWord } from "./types";

const w = (word: string, startMs: number, confidence = 0.9): ASRWord => ({ word, startMs, endMs: startMs + 200, confidence });
const cloudWords = [w("I", 0), w("study", 300), w("um,", 600), w("at", 2000), w("Anurag", 2300), w("University.", 2600)];
const localWords = [w("I", 0), w("study", 300), w("um", 600), w("uh", 1500), w("at", 2000), w("Amraga", 2300), w("University", 2600)];
const localResult: ASRResult = {
  transcript: localWords.map((x) => x.word).join(" "),
  words: localWords,
  language: "en",
  languageProbability: 0.97,
  durationMs: 3_100,
  provider: "verbatim",
  modelVersion: "local-model",
  minMeanConfidence: 0.75,
  hasRealTimestamps: true,
};
const cloudResult = { words: cloudWords, transcript: "I study um, at Anurag University.", durationMs: 3_000 };

function provider(over: { cloud?: () => Promise<typeof cloudResult>; local?: () => Promise<ASRResult> } = {}) {
  const cloud = vi.fn(over.cloud ?? (async () => cloudResult));
  const localRun = vi.fn(over.local ?? (async () => localResult));
  const local: ASRProvider = { name: "verbatim", modelVersion: "local-model", transcribe: localRun };
  return { cloud, localRun, asr: new AssemblyAIProvider(local, { transcribe: cloud }) };
}
const audio = Buffer.from("audio");
const allowed = { cloudAllowed: true, terms: ["Anurag University"] };
const text = (r: ASRResult) => r.words.map((x) => x.word).join(" ");

beforeEach(() => {
  loadEnv({ ASSEMBLYAI_API_KEY: "test-key", ASSEMBLYAI_BASE_URL: "https://stt.test/v2", ASSEMBLYAI_TIMEOUT_MS: 2_000, STT_LOCAL_WAIT_MS: 40 });
});
afterEach(() => {
  loadEnv();
});

describe("AssemblyAIProvider", () => {
  it("takes the words from AssemblyAI and the ums, language and noise level from the local model", async () => {
    const { asr, cloud } = provider();
    const result = await asr.transcribe(audio, "audio/mp4", allowed);
    expect(text(result)).toBe("I study um uh at Anurag University.");
    expect(result).toMatchObject({ provider: "assemblyai", language: "en", languageProbability: 0.97, durationMs: 3_100, minMeanConfidence: 0.75 });
    expect(result.meanConfidence).toBeCloseTo(0.9);
    expect(result.pauseWords).toBe(localWords);
    expect(cloud).toHaveBeenCalledWith(audio, ["Anurag University"]);
  });

  it("does not measure pauses when the local model could not time the words", async () => {
    const timed = await provider().asr.transcribe(audio, "audio/mp4", allowed);
    expect(timed.pausesMeasured).toBe(true);
    const local = async () => ({ ...localResult, hasRealTimestamps: false });
    const result = await provider({ local }).asr.transcribe(audio, "audio/mp4", allowed);
    expect(result).toMatchObject({ hasRealTimestamps: true, pausesMeasured: false });
  });

  it("sends nothing out without the user's consent", async () => {
    const { asr, cloud } = provider();
    expect(await asr.transcribe(audio, "audio/mp4", { terms: ["Arcanis"] })).toBe(localResult);
    expect(await asr.transcribe(audio, "audio/mp4")).toBe(localResult);
    expect(cloud).not.toHaveBeenCalled();
  });

  it("uses the local words when AssemblyAI fails or hears nothing", async () => {
    const failed = provider({ cloud: async () => Promise.reject(new Error("HTTP 500")) });
    expect(await failed.asr.transcribe(audio, "audio/mp4", allowed)).toBe(localResult);
    const empty = provider({ cloud: async () => ({ words: [], transcript: "", durationMs: 3_000 }) });
    expect(await empty.asr.transcribe(audio, "audio/mp4", allowed)).toBe(localResult);
  });

  it("uses AssemblyAI alone when the local model fails, is busy or is too slow", async () => {
    for (const local of [
      async () => Promise.reject(new Error("worker stopped")),
      async () => Promise.reject(new ASRBusyError(6)),
      () => new Promise<ASRResult>(() => undefined),
    ]) {
      const result = await provider({ local }).asr.transcribe(audio, "audio/mp4", allowed);
      expect(text(result)).toBe("I study um, at Anurag University.");
      expect(result).toMatchObject({ language: "unknown", modelVersion: "assemblyai-stt-3-7", hasRealTimestamps: true, pausesMeasured: false });
    }
  });

  it("says busy when both fail and the local line is full", async () => {
    const { asr } = provider({
      cloud: async () => Promise.reject(new Error("down")),
      local: async () => Promise.reject(new ASRBusyError(6)),
    });
    await expect(asr.transcribe(audio, "audio/mp4", allowed)).rejects.toBeInstanceOf(ASRBusyError);
  });
});

describe("mergeHesitations", () => {
  it("counts a sound once and keeps the order it was said in", () => {
    expect(mergeHesitations(cloudWords, localWords).map((x) => x.word)).toEqual(["I", "study", "um", "uh", "at", "Anurag", "University."]);
  });
});

describe("cleanTerms", () => {
  it("drops repeats, single letters and names over 6 words", () => {
    expect(cleanTerms(["Umesh", " umesh ", "T", "Code  Slayer", "a b c d e f g"])).toEqual(["Umesh", "Code Slayer"]);
  });
});

describe("AssemblyAIClient", () => {
  type Call = { method: string; url: string; headers: Record<string, string>; body: unknown };
  function server(statuses: Array<Record<string, unknown>>, deleteAnswers: number[] = [200]) {
    const calls: Call[] = [];
    const impl = (async (url: string, init: RequestInit) => {
      calls.push({ url, method: init.method!, headers: init.headers as Record<string, string>, body: init.body });
      if (init.signal?.aborted) throw init.signal.reason;
      const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
      if (url.endsWith("/upload")) return reply({ upload_url: "https://stt.test/upload/1" });
      if (init.method === "DELETE") return reply({}, deleteAnswers.length > 1 ? deleteAnswers.shift() : deleteAnswers[0]);
      if (init.method === "POST") return reply({ id: "t1", status: "queued" });
      return reply(statuses.length > 1 ? statuses.shift() : statuses[0]);
    }) as unknown as typeof fetch;
    const held = new Set<string>();
    const log = { created: async (id: string) => void held.add(id), deleted: async (id: string) => void held.delete(id) };
    return { calls, held, client: new AssemblyAIClient(impl, 5, log) };
  }
  const deletes = (calls: Call[]) => calls.filter((c) => c.method === "DELETE").length;

  it("uploads, asks for ums and names, waits for the text, then deletes the copy", async () => {
    const { calls, client } = server([
      { id: "t1", status: "processing" },
      { id: "t1", status: "completed", text: "Hi Arcanis", audio_duration: 12, words: [{ text: "Hi", start: 100, end: 300, confidence: 0.8 }] },
    ]);
    const result = await client.transcribe(audio, ["Arcanis", "arcanis"]);
    expect(result).toEqual({ transcript: "Hi Arcanis", durationMs: 12_000, words: [{ word: "Hi", startMs: 100, endMs: 300, confidence: 0.8 }] });
    expect(calls.every((c) => c.url.startsWith("https://stt.test/v2/") && c.headers.Authorization === "test-key")).toBe(true);
    expect(JSON.parse(calls[1]!.body as string)).toEqual({
      audio_url: "https://stt.test/upload/1",
      speech_models: ["assemblyai-stt-3-7"],
      language_code: "en",
      disfluencies: true,
      keyterms_prompt: ["Arcanis"],
    });
    await vi.waitFor(() => expect(deletes(calls)).toBe(1));
  });

  it("deletes the copy after an error too, and tries again when refused", async () => {
    const { calls, client } = server([{ id: "t1", status: "error", error: "bad audio" }], [400, 400, 200]);
    await expect(client.transcribe(audio, [])).rejects.toThrow("bad audio");
    await vi.waitFor(() => expect(deletes(calls)).toBe(3));
    await new Promise((r) => setTimeout(r, 40));
    expect(deletes(calls)).toBe(3);
  });

  it("strikes a copy off the list only when its deletion is confirmed, or when it is already gone", async () => {
    const { held, client } = server([{ id: "t1", status: "error", error: "x" }], [500]);
    await expect(client.transcribe(audio, [])).rejects.toThrow();
    expect([...held]).toEqual(["t1"]);
    expect(await client.remove("t1")).toBe(false);
    expect([...held]).toEqual(["t1"]);
    const gone = server([], [404]);
    gone.held.add("t1");
    expect(await gone.client.remove("t1")).toBe(true);
    expect([...gone.held]).toEqual([]);
  });

  it("gives up after the time limit and still deletes the copy", async () => {
    loadEnv({ ASSEMBLYAI_API_KEY: "test-key", ASSEMBLYAI_BASE_URL: "https://stt.test/v2", ASSEMBLYAI_TIMEOUT_MS: 100 });
    const { calls, client } = server([{ id: "t1", status: "processing" }]);
    await expect(client.transcribe(audio, [])).rejects.toThrow();
    await vi.waitFor(() => expect(deletes(calls)).toBe(1));
  });
});
