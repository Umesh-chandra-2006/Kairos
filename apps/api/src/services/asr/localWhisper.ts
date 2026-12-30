import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { getEnv, getProjectRoot } from "@kairos/config";
import { logger } from "../../lib/logger";
import { ASRBusyError, type ASRProvider, type ASRResult, type ASRWord } from "./types";

/** One answer from scripts/transcribe.py. */
export interface WorkerResult {
  transcript: string;
  /** The language the detector heard, and how sure it was (0..1). The words are always transcribed as English. */
  language: string;
  languageProbability: number;
  englishProbability: number;
  durationMs: number;
  words: ASRWord[];
  /** False when some words could not be timed and their times were shared out by length. */
  timed?: boolean;
  /** Only from transcribe_verbatim.py. */
  wordless?: { startMs: number; ms: number } | null;
}

export interface WorkerCommand {
  command: string;
  args: string[];
}

const SCRIPT_PATH = path.join(getProjectRoot(), "apps", "api", "scripts", "transcribe.py");
// python3 first: on Linux servers "python" may be Python 2 or missing.
const PYTHON_CANDIDATES = ["python3", "python", "py"];
/** The first start on a new server downloads the model (about 500 MB for small). */
const READY_TIMEOUT_MS = 10 * 60_000;
const STDERR_KEEP = 4_000;

function runOnce(cmd: string, args: string[], timeoutMs: number): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { windowsHide: true, stdio: "ignore" });
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.on("error", () => {
      clearTimeout(timer);
      resolve(-1);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve(code ?? -1);
    });
  });
}

/** STT_PYTHON if set, else the first Python on PATH, that can import `modules`; null when none can. */
export async function findPython(modules: string): Promise<string | null> {
  const chosen = getEnv().STT_PYTHON;
  for (const py of chosen ? [chosen] : PYTHON_CANDIDATES) {
    if ((await runOnce(py, ["-c", `import ${modules}`], 60_000)) === 0) return py;
  }
  return null;
}

/**
 * One long-lived Python process with the model loaded once. Recordings go
 * through it one at a time (it uses every CPU thread it is given). A request
 * that runs past its timeout, or a worker that crashes, gets a fresh worker
 * on the next request.
 */
export class WhisperWorker {
  private child: ChildProcessWithoutNullStreams | null = null;
  private ready: Promise<void> | null = null;
  private readonly waiting = new Map<string, { resolve: (r: WorkerResult) => void; reject: (e: Error) => void }>();
  private queue: Promise<unknown> = Promise.resolve();
  private stderrTail = "";
  /** Requests waiting or running. */
  pending = 0;

  constructor(
    private readonly launch: () => Promise<WorkerCommand>,
    private readonly readyTimeoutMs = READY_TIMEOUT_MS,
  ) {}

  /** Starts the worker if it is not running. Resolves once the model is loaded. */
  start(): Promise<void> {
    if (!this.ready) {
      const starting = this.spawnWorker();
      this.ready = starting;
      starting.catch(() => {
        if (this.ready === starting) this.ready = null;
      });
    }
    return this.ready;
  }

  private async spawnWorker(): Promise<void> {
    const { command, args } = await this.launch();
    const startedAt = Date.now();
    const child = spawn(command, args, { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    this.child = child;
    this.stderrTail = "";

    let markReady!: () => void;
    let failStart!: (err: Error) => void;
    const readyPromise = new Promise<void>((resolve, reject) => {
      markReady = resolve;
      failStart = reject;
    });
    const readyTimer = setTimeout(() => {
      failStart(new Error(`The speech-to-text worker did not start within ${Math.round(this.readyTimeoutMs / 1000)} s`));
      child.kill();
    }, this.readyTimeoutMs);

    // Kill the worker with the API, so a restart never leaves an old model in memory.
    const onExit = () => child.kill();
    process.once("exit", onExit);

    child.stdin.on("error", () => undefined); // writing to a worker that just died
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      this.stderrTail = (this.stderrTail + chunk).slice(-STDERR_KEEP);
    });

    readline.createInterface({ input: child.stdout }).on("line", (line) => {
      let msg: { ready?: boolean; model?: string; loadMs?: number; id?: string; ok?: boolean; result?: WorkerResult; error?: string };
      try {
        msg = JSON.parse(line);
      } catch {
        logger.warn({ line: line.slice(0, 200) }, "The speech-to-text worker printed a line that is not JSON");
        return;
      }
      if (msg.ready) {
        clearTimeout(readyTimer);
        logger.info({ model: msg.model, loadMs: msg.loadMs, startMs: Date.now() - startedAt }, "Speech-to-text worker ready");
        markReady();
        return;
      }
      const request = msg.id ? this.waiting.get(msg.id) : undefined;
      if (!request) return;
      this.waiting.delete(msg.id!);
      if (msg.ok && msg.result) request.resolve(msg.result);
      else request.reject(new Error(msg.error ?? "Speech-to-text failed"));
    });

    let ended = false;
    const end = (reason: string, details: Record<string, unknown>) => {
      if (ended) return;
      ended = true;
      clearTimeout(readyTimer);
      process.off("exit", onExit);
      if (this.child === child) {
        this.child = null;
        this.ready = null;
      }
      const err = new Error(`The speech-to-text worker stopped: ${reason}`);
      failStart(err); // no effect once it was ready
      for (const request of this.waiting.values()) request.reject(err);
      this.waiting.clear();
      logger.warn({ ...details, stderr: this.stderrTail.slice(-1_500) }, "Speech-to-text worker stopped");
    };
    child.on("error", (err) => end(err.message, { err }));
    child.on("close", (code, signal) => end(`exit code ${code}, signal ${signal}`, { code, signal }));

    await readyPromise;
  }

  /** Transcribes one file. The timeout counts from when this request reaches the worker, not while it waits in line. */
  transcribe(filePath: string, timeoutMs: number): Promise<WorkerResult> {
    this.pending++;
    const run = async (): Promise<WorkerResult> => {
      await this.start();
      const child = this.child;
      if (!child) throw new Error("The speech-to-text worker is not running");
      const id = randomUUID();
      return new Promise<WorkerResult>((resolve, reject) => {
        const timer = setTimeout(() => {
          this.waiting.delete(id);
          reject(new Error(`Speech-to-text took longer than ${Math.round(timeoutMs / 1000)} s`));
          // A stuck worker would hold up every later rep: the next request starts a fresh one.
          this.stop();
        }, timeoutMs);
        this.waiting.set(id, {
          resolve: (result) => {
            clearTimeout(timer);
            resolve(result);
          },
          reject: (err) => {
            clearTimeout(timer);
            reject(err);
          },
        });
        child.stdin.write(`${JSON.stringify({ id, path: filePath })}\n`);
      });
    };
    const result = this.queue.then(run, run).finally(() => {
      this.pending--;
    });
    this.queue = result.catch(() => undefined);
    return result;
  }

  stop(): void {
    const child = this.child;
    this.child = null;
    this.ready = null;
    child?.kill();
  }
}

function extensionFor(mimeType: string): string {
  if (mimeType.includes("mp4") || mimeType.includes("m4a") || mimeType.includes("aac")) return ".m4a";
  if (mimeType.includes("wav")) return ".wav";
  if (mimeType.includes("ogg")) return ".ogg";
  if (mimeType.includes("mpeg")) return ".mp3";
  return ".webm";
}

/**
 * Local speech-to-text with faster-whisper in a long-lived Python worker.
 * Open source, no cost per rep, and no audio leaves the server.
 */
export class LocalWhisperProvider implements ASRProvider {
  readonly name: string = "localwhisper";
  /** See ASRResult.minMeanConfidence. */
  protected readonly minMeanConfidence: number | undefined = undefined;
  /** What the Python must be able to import. */
  protected readonly modules: string = "faster_whisper";
  private python: Promise<string | null> | null = null;
  private readonly worker: WhisperWorker;
  /** Recordings received and not yet answered, counted from the moment they arrive. */
  private inProgress = 0;

  /** `launch` replaces the Python command, for tests. */
  constructor(launch?: () => Promise<WorkerCommand>) {
    this.worker = new WhisperWorker(
      launch ??
        (async () => {
          const python = await this.findPython();
          if (!python) throw new Error(`No Python can import ${this.modules} (see README.md, speech-to-text)`);
          return { command: python, args: this.workerArgs() };
        }),
    );
  }

  protected workerArgs(): string[] {
    const env = getEnv();
    return [SCRIPT_PATH, "--serve", "--model", env.WHISPER_MODEL, "--threads", String(env.STT_THREADS)];
  }

  get modelVersion(): string {
    return `faster-whisper:${getEnv().WHISPER_MODEL}`;
  }

  private findPython(): Promise<string | null> {
    if (!this.python) this.python = findPython(this.modules);
    return this.python;
  }

  /** Cheap availability probe (cached): a Python that can import what the worker needs. */
  async available(): Promise<boolean> {
    return (await this.findPython()) !== null;
  }

  /** Loads the model now, so the first rep after a restart does not wait for it. */
  warmUp(): Promise<void> {
    return this.worker.start();
  }

  /** Recordings waiting for or in speech-to-text. */
  get queued(): number {
    return this.inProgress;
  }

  stop(): void {
    this.worker.stop();
  }

  async transcribe(audio: Buffer, mimeType: string): Promise<ASRResult> {
    // A long line would keep people waiting minutes, past the proxy's timeout: answer "busy" at once
    // instead, and the app keeps the recording for a later send. Checked and counted before the
    // first await, so a burst of uploads cannot all slip past the check together.
    if (this.inProgress >= getEnv().STT_MAX_QUEUE) throw new ASRBusyError(this.inProgress);
    this.inProgress++;
    const tmp = path.join(os.tmpdir(), `kairos-${randomUUID()}${extensionFor(mimeType)}`);
    try {
      await fs.writeFile(tmp, audio);
      const result = await this.worker.transcribe(tmp, getEnv().STT_TIMEOUT_MS);
      return {
        transcript: result.transcript,
        words: result.words,
        language: result.language,
        languageProbability: result.languageProbability,
        durationMs: result.durationMs,
        provider: this.name,
        modelVersion: this.modelVersion,
        minMeanConfidence: this.minMeanConfidence,
        hasRealTimestamps: result.timed !== false,
        wordless: result.wordless,
      };
    } finally {
      this.inProgress--;
      await fs.rm(tmp, { force: true });
    }
  }
}
