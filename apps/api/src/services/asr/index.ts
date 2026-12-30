import { getEnv } from "@kairos/config";
import { logger } from "../../lib/logger";
import { getDb } from "@kairos/db/client";
import { dbDeletionLog } from "../sttDeletions";
import { AssemblyAIClient, AssemblyAIProvider } from "./assemblyai";
import { LocalVerbatimProvider } from "./localVerbatim";
import { LocalWhisperProvider } from "./localWhisper";
import { MockASRProvider } from "./mock";
import type { ASRProvider } from "./types";

export * from "./types";

let cached: ASRProvider | null = null;

/** AssemblyAI with its deletions noted in the database until confirmed. */
export function assemblyAIClient(): AssemblyAIClient {
  return new AssemblyAIClient(fetch, undefined, dbDeletionLog(getDb()));
}

/**
 * Provider selection happens here only, never at call sites.
 * auto: local faster-whisper when installed; otherwise the mock in test and
 * development (with a warning). Production never falls back to the mock.
 */
export async function getASRProvider(): Promise<ASRProvider> {
  if (cached) return cached;
  const env = getEnv();
  if (env.ASR_PROVIDER === "mock" || (env.ASR_PROVIDER === "auto" && env.NODE_ENV === "test")) {
    cached = new MockASRProvider();
    return cached;
  }
  if (env.ASR_PROVIDER === "verbatim" || env.ASR_PROVIDER === "assemblyai") {
    // Chosen by name, so never swapped for another provider: the filler counts would not compare.
    const verbatim = new LocalVerbatimProvider();
    if (!(await verbatim.available())) {
      throw new Error(`ASR_PROVIDER=${env.ASR_PROVIDER}, but no Python has the local model's packages (see README.md, speech-to-text)`);
    }
    cached = env.ASR_PROVIDER === "assemblyai" ? new AssemblyAIProvider(verbatim, assemblyAIClient()) : verbatim;
    return cached;
  }
  const whisper = new LocalWhisperProvider();
  if (await whisper.available()) {
    cached = whisper;
    return cached;
  }
  if (env.ASR_PROVIDER === "auto" && env.NODE_ENV === "development") {
    logger.warn({}, "faster-whisper is not installed; using the mock ASR. Transcripts are fake. Run: pip install faster-whisper");
    cached = new MockASRProvider();
    return cached;
  }
  throw new Error("Speech-to-text is not available: faster-whisper is not installed (pip install faster-whisper)");
}

/**
 * Starts the speech-to-text worker at boot, so the first rep does not wait
 * for the model to load (or, on a new server, to download).
 */
export async function warmUpASR(): Promise<void> {
  const provider = await getASRProvider();
  await provider.warmUp?.();
}

/** Recordings waiting for or in speech-to-text, for the health check. */
export function asrQueueLength(): number {
  return cached?.queued ?? 0;
}

/** Tests may inject a provider; pass null to reset. */
export function setASRProvider(provider: ASRProvider | null): void {
  cached = provider;
}
