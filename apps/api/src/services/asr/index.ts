import { getEnv } from "@kairos/config";
import { logger } from "../../lib/logger";
import { LocalWhisperProvider } from "./localWhisper";
import { MockASRProvider } from "./mock";
import type { ASRProvider } from "./types";

export * from "./types";

let cached: ASRProvider | null = null;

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

/** Tests may inject a provider; pass null to reset. */
export function setASRProvider(provider: ASRProvider | null): void {
  cached = provider;
}
