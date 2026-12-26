import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { LocalVerbatimProvider } from "./localVerbatim";
import { LocalWhisperProvider, WhisperWorker, type WorkerCommand } from "./localWhisper";
import { ASRBusyError } from "./types";

// A stand-in for scripts/transcribe.py --serve that speaks the same protocol.
// What it does with a request depends on the file's text: "ok", "slow:<ms>",
// "error", "crash" or "hang". It reports how many requests were open at once.
const FAKE_WORKER = `
const fs = require("node:fs");
const readline = require("node:readline");
if (process.argv.includes("--never-ready")) { setInterval(() => {}, 1000); return; }
let open = 0, maxOpen = 0;
const write = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
setTimeout(() => write({ ready: true, model: "fake", loadMs: 5 }), 20);
readline.createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, path } = JSON.parse(line);
  const kind = fs.readFileSync(path, "utf8");
  open++; maxOpen = Math.max(maxOpen, open);
  const answer = () => {
    open--;
    if (kind === "error") return write({ id, ok: false, error: "ValueError: bad audio" });
    write({ id, ok: true, result: {
      transcript: "hello there maxOpen=" + maxOpen, language: "hi", languageProbability: 0.42,
      englishProbability: 0.4, durationMs: 1500, ...(kind === "untimed" ? { timed: false } : {}),
      words: [{ word: "hello", startMs: 0, endMs: 400, confidence: 0.9 }, { word: "there", startMs: 500, endMs: 900, confidence: 0.9 }],
    } });
  };
  if (kind === "crash") process.exit(3);
  if (kind === "hang") return;
  if (kind.startsWith("slow:")) return void setTimeout(answer, Number(kind.slice(5)));
  answer();
});
`;

let dir: string;
let script: string;
let launches = 0;
const workers: WhisperWorker[] = [];

function launcher(...extra: string[]): () => Promise<WorkerCommand> {
  return async () => {
    launches++;
    return { command: process.execPath, args: [script, ...extra] };
  };
}

async function audioFile(kind: string): Promise<string> {
  const file = path.join(dir, `${kind.replace(/\W/g, "_")}-${Math.random().toString(36).slice(2)}.txt`);
  await fs.writeFile(file, kind);
  return file;
}

function worker(readyTimeoutMs = 10_000, ...extra: string[]): WhisperWorker {
  const w = new WhisperWorker(launcher(...extra), readyTimeoutMs);
  workers.push(w);
  return w;
}

beforeAll(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "kairos-worker-test-"));
  script = path.join(dir, "fake-worker.cjs");
  await fs.writeFile(script, FAKE_WORKER);
});

afterEach(() => {
  for (const w of workers.splice(0)) w.stop();
  launches = 0;
});

afterAll(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe("WhisperWorker", () => {
  it("loads once and answers many requests", async () => {
    const w = worker();
    const first = await w.transcribe(await audioFile("ok"), 5_000);
    const second = await w.transcribe(await audioFile("ok"), 5_000);
    expect(first.words).toHaveLength(2);
    expect(first.languageProbability).toBe(0.42);
    expect(second.transcript).toContain("hello there");
    expect(launches).toBe(1);
  });

  it("sends one request at a time, in order", async () => {
    const w = worker();
    const files = await Promise.all(["slow:150", "slow:50", "ok"].map(audioFile));
    const done: number[] = [];
    const results = await Promise.all(files.map((f, i) => w.transcribe(f, 5_000).then((r) => (done.push(i), r))));
    expect(done).toEqual([0, 1, 2]);
    for (const r of results) expect(r.transcript).toContain("maxOpen=1");
    expect(w.pending).toBe(0);
  });

  it("rejects one bad file and keeps the worker", async () => {
    const w = worker();
    await expect(w.transcribe(await audioFile("error"), 5_000)).rejects.toThrow(/bad audio/);
    await expect(w.transcribe(await audioFile("ok"), 5_000)).resolves.toMatchObject({ durationMs: 1500 });
    expect(launches).toBe(1);
  });

  it("restarts after a request runs past its timeout", async () => {
    const w = worker();
    await expect(w.transcribe(await audioFile("hang"), 300)).rejects.toThrow(/longer than/);
    await expect(w.transcribe(await audioFile("ok"), 5_000)).resolves.toMatchObject({ durationMs: 1500 });
    expect(launches).toBe(2);
  });

  it("restarts after the worker crashes", async () => {
    const w = worker();
    await expect(w.transcribe(await audioFile("crash"), 5_000)).rejects.toThrow(/stopped/);
    await expect(w.transcribe(await audioFile("ok"), 5_000)).resolves.toMatchObject({ durationMs: 1500 });
    expect(launches).toBe(2);
  });

  it("gives up on a worker that never gets ready, and tries again next time", async () => {
    const w = worker(300, "--never-ready");
    await expect(w.transcribe(await audioFile("ok"), 5_000)).rejects.toThrow(/did not start/);
    await expect(w.start()).rejects.toThrow(/did not start/);
    expect(launches).toBe(2);
  });

  it("fails cleanly when the command does not exist", async () => {
    const w = new WhisperWorker(async () => ({ command: path.join(dir, "no-such-python"), args: [] }), 5_000);
    workers.push(w);
    await expect(w.transcribe(await audioFile("ok"), 5_000)).rejects.toThrow(/stopped/);
  });
});

describe("LocalWhisperProvider", () => {
  it("turns a recording away at once when the line is full", async () => {
    const provider = new LocalWhisperProvider(launcher());
    // STT_MAX_QUEUE defaults to 6: six slow recordings fill the line.
    const slow = Array.from({ length: 6 }, () => provider.transcribe(Buffer.from("slow:300"), "audio/webm"));
    try {
      expect(provider.queued).toBe(6);
      await expect(provider.transcribe(Buffer.from("ok"), "audio/webm")).rejects.toBeInstanceOf(ASRBusyError);
      for (const result of await Promise.allSettled(slow)) expect(result.status).toBe("fulfilled");
      expect(provider.queued).toBe(0);
      await expect(provider.transcribe(Buffer.from("ok"), "audio/webm")).resolves.toMatchObject({ durationMs: 1500 });
    } finally {
      provider.stop();
      await Promise.allSettled(slow);
    }
  });

  it("names the word-for-word provider on its own results", async () => {
    const provider = new LocalVerbatimProvider(launcher());
    try {
      await expect(provider.transcribe(Buffer.from("ok"), "audio/webm")).resolves.toMatchObject({
        provider: "verbatim",
        modelVersion: "cohere-transcribe-2.0-nano:verbatim",
        languageProbability: 0.42,
      });
    } finally {
      provider.stop();
    }
  });

  it("says so when the worker could not time the words", async () => {
    const provider = new LocalVerbatimProvider(launcher());
    try {
      await expect(provider.transcribe(Buffer.from("untimed"), "audio/webm")).resolves.toMatchObject({ hasRealTimestamps: false });
    } finally {
      provider.stop();
    }
  });

  it("returns an ASR result with the detector's certainty and deletes its temp file", async () => {
    const provider = new LocalWhisperProvider(launcher());
    try {
      const before = (await fs.readdir(os.tmpdir())).filter((f) => f.startsWith("kairos-")).length;
      // The fake worker reads the file as text: "ok" makes it answer normally.
      const result = await provider.transcribe(Buffer.from("ok"), "audio/webm");
      expect(result).toMatchObject({ provider: "localwhisper", language: "hi", languageProbability: 0.42, hasRealTimestamps: true });
      const after = (await fs.readdir(os.tmpdir())).filter((f) => f.startsWith("kairos-")).length;
      expect(after).toBeLessThanOrEqual(before);
      expect(provider.queued).toBe(0);
    } finally {
      provider.stop();
    }
  });
});
