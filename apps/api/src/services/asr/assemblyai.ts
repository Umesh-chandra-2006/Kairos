import { getEnv } from "@kairos/config";
import { logger } from "../../lib/logger";
import { isHesitation } from "../delivery";
import { ASRBusyError, type ASRProvider, type ASRResult, type ASRWord, type TranscribeOptions } from "./types";

/** The model that got every name right in the comparison of 2026-12-26 (progress.md). */
export const ASSEMBLYAI_MODEL = "assemblyai-stt-3-7";
const POLL_MS = 500;
/** AssemblyAI allows 1,000 words in the list; 6 words to a name. */
const MAX_TERMS = 100;
const MAX_TERM_WORDS = 6;
/** A copy left at AssemblyAI is asked to be deleted this many times, this far apart. */
const DELETE_TRIES = 12;
const DELETE_RETRY_MS = 10_000;

interface Transcript {
  id: string;
  status: "queued" | "processing" | "completed" | "error";
  text?: string | null;
  error?: string;
  audio_duration?: number | null;
  words?: Array<{ text: string; start: number; end: number; confidence: number }> | null;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Keeps count of the copies AssemblyAI still holds. */
export interface DeletionLog {
  created(transcriptId: string): Promise<void>;
  deleted(transcriptId: string): Promise<void>;
}

/** Names worth listening for: no blanks, no repeats, nothing AssemblyAI would refuse. */
export function cleanTerms(terms: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of terms) {
    const term = raw.trim().replace(/\s+/g, " ");
    const key = term.toLowerCase();
    if (term.length < 2 || term.split(" ").length > MAX_TERM_WORDS || seen.has(key)) continue;
    seen.add(key);
    out.push(term);
  }
  return out.slice(0, MAX_TERMS);
}

/**
 * AssemblyAI over its European servers, where files are not used to train models.
 * The recording and its text are deleted there as soon as the text is back.
 */
export class AssemblyAIClient {
  constructor(
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly deleteRetryMs = DELETE_RETRY_MS,
    private readonly log?: DeletionLog,
  ) {}

  private async call<T>(path: string, init: RequestInit, signal?: AbortSignal): Promise<T> {
    const env = getEnv();
    const res = await this.fetchImpl(`${env.ASSEMBLYAI_BASE_URL}${path}`, {
      ...init,
      headers: { ...(init.headers as Record<string, string>), Authorization: env.ASSEMBLYAI_API_KEY ?? "" },
      signal,
    });
    // A copy that is not there any more is what a delete is for.
    if (init.method === "DELETE" && res.status === 404) return {} as T;
    if (!res.ok) throw new Error(`AssemblyAI ${init.method} ${path.split("/")[1]} answered HTTP ${res.status}`);
    return (await res.json()) as T;
  }

  /** Never throws. True when AssemblyAI confirmed the deletion; only then is the copy struck off the list. */
  async remove(id: string, tries = 1): Promise<boolean> {
    for (let attempt = 1; attempt <= tries; attempt++) {
      try {
        await this.call(`/transcript/${id}`, { method: "DELETE" }, AbortSignal.timeout(15_000));
        await this.log?.deleted(id);
        return true;
      } catch (err) {
        if (attempt === tries) logger.error({ err, transcriptId: id }, "AssemblyAI has not deleted a transcript yet; asking again later");
        else await sleep(this.deleteRetryMs);
      }
    }
    return false;
  }

  async transcribe(audio: Buffer, terms: string[]): Promise<{ words: ASRWord[]; transcript: string; durationMs: number }> {
    const signal = AbortSignal.timeout(getEnv().ASSEMBLYAI_TIMEOUT_MS);
    const { upload_url } = await this.call<{ upload_url: string }>(
      "/upload",
      { method: "POST", body: new Uint8Array(audio), headers: { "Content-Type": "application/octet-stream" } },
      signal,
    );
    const keyterms = cleanTerms(terms);
    let job = await this.call<Transcript>(
      "/transcript",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          audio_url: upload_url,
          speech_models: [ASSEMBLYAI_MODEL],
          language_code: "en",
          disfluencies: true,
          ...(keyterms.length > 0 ? { keyterms_prompt: keyterms } : {}),
        }),
      },
      signal,
    );
    const { id } = job;
    // Written down before anything else, so a crash from here on cannot lose the copy.
    await this.log?.created(id).catch((err) => logger.error({ err, transcriptId: id }, "Could not note a transcript to delete"));
    try {
      while (job.status !== "completed") {
        if (job.status === "error") throw new Error(`AssemblyAI could not transcribe: ${job.error ?? "no reason given"}`);
        await sleep(POLL_MS);
        job = await this.call<Transcript>(`/transcript/${id}`, { method: "GET" }, signal);
      }
      const words = (job.words ?? []).map((w) => ({ word: w.text, startMs: w.start, endMs: w.end, confidence: w.confidence }));
      const durationMs = Math.max((job.audio_duration ?? 0) * 1000, words.at(-1)?.endMs ?? 0);
      return { words, transcript: job.text ?? "", durationMs };
    } finally {
      // Not awaited: the user should not wait for the clean-up.
      // A transcript still being made may refuse, so this tries for a while; then the job goes on asking.
      void this.remove(id, DELETE_TRIES);
    }
  }
}

/** The cloud's words with the hesitation sounds the local model heard, in the order they were said. */
export function mergeHesitations(cloud: ASRWord[], local: ASRWord[]): ASRWord[] {
  return [...cloud.filter((w) => !isHesitation(w.word)), ...local.filter((w) => isHesitation(w.word))].sort((a, b) => a.startMs - b.startMs);
}

type LocalProvider = ASRProvider & { warmUp?: () => Promise<void>; readonly queued?: number };
type Settled<T> = { ok: true; value: T } | { ok: false; error: unknown };

const settle = <T>(promise: Promise<T>): Promise<Settled<T>> =>
  promise.then(
    (value) => ({ ok: true as const, value }),
    (error: unknown) => ({ ok: false as const, error }),
  );

/**
 * Two listeners on every rep. AssemblyAI writes the words, because it gets names right. The
 * model on this server hears the ums (AssemblyAI drops some), the pauses, the language and the noise, and
 * stands in for the words when AssemblyAI fails or is slow. If the local one fails or its line is
 * long, AssemblyAI's own result is used. Without the user's consent nothing leaves the server.
 */
export class AssemblyAIProvider implements ASRProvider {
  readonly name = "assemblyai";

  constructor(
    private readonly local: LocalProvider,
    private readonly client: Pick<AssemblyAIClient, "transcribe"> = new AssemblyAIClient(),
  ) {}

  get modelVersion(): string {
    return `${ASSEMBLYAI_MODEL} + ${this.local.modelVersion}`;
  }

  async warmUp(): Promise<void> {
    await this.local.warmUp?.();
  }

  get queued(): number {
    return this.local.queued ?? 0;
  }

  async transcribe(audio: Buffer, mimeType: string, options: TranscribeOptions = {}): Promise<ASRResult> {
    if (!options.cloudAllowed) return this.local.transcribe(audio, mimeType);

    const localRun = settle(this.local.transcribe(audio, mimeType));
    const cloud = await settle(this.client.transcribe(audio, options.terms ?? []));

    if (!cloud.ok || cloud.value.words.length === 0) {
      if (!cloud.ok) logger.warn({ err: cloud.error }, "AssemblyAI failed; using the words from the local model");
      const local = await localRun;
      if (local.ok) return local.value;
      if (cloud.ok) return this.cloudOnly(cloud.value);
      throw local.error instanceof ASRBusyError ? local.error : cloud.error;
    }

    const local = await this.within(localRun, getEnv().STT_LOCAL_WAIT_MS);
    if (!local?.ok) {
      logger.warn({ err: local?.error ?? "too slow" }, "The local model did not answer; ums are AssemblyAI's count");
      return this.cloudOnly(cloud.value);
    }

    const words = mergeHesitations(cloud.value.words, local.value.words);
    return {
      ...local.value,
      transcript: words.map((w) => w.word).join(" "),
      words,
      // AssemblyAI's word edges are loose: on a real rep they made 3 long pauses out of shorter gaps.
      pauseWords: local.value.words,
      pausesMeasured: local.value.hasRealTimestamps,
      hasRealTimestamps: true, // AssemblyAI's own, good enough for the pace
      // The noise limit was set on the local model's scale, so its confidence is what is compared.
      meanConfidence: meanConfidence(local.value.words),
      provider: this.name,
      modelVersion: this.modelVersion,
    };
  }

  private async within<T>(promise: Promise<T>, ms: number): Promise<T | null> {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), ms);
    });
    return Promise.race([promise, late]).finally(() => clearTimeout(timer));
  }

  private cloudOnly(cloud: { words: ASRWord[]; transcript: string; durationMs: number }): ASRResult {
    // AssemblyAI was told the answer is English, so it cannot say what language it heard.
    // Its loose word edges make up long pauses, so those are not measured.
    return { ...cloud, pausesMeasured: false, language: "unknown", provider: this.name, modelVersion: ASSEMBLYAI_MODEL, hasRealTimestamps: true };
  }
}

function meanConfidence(words: ASRWord[]): number | undefined {
  return words.length === 0 ? undefined : words.reduce((sum, w) => sum + w.confidence, 0) / words.length;
}
