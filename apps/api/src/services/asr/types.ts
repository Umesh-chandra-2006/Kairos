// ASR is replaceable speech-to-text infrastructure. Word timestamps are
// mandatory: deterministic delivery stats are computed from them, never by the LLM.

export interface ASRWord {
  word: string;
  startMs: number;
  endMs: number;
  /** Model probability for the word, 0..1. */
  confidence: number;
}

export interface ASRResult {
  transcript: string;
  words: ASRWord[];
  /** Language code detected by the model, e.g. "en", "hi". */
  language: string;
  /**
   * How sure the detector was of `language`, 0..1. Absent when the provider
   * does not say; the language check then trusts `language` as it is.
   */
  languageProbability?: number;
  durationMs: number;
  provider: string;
  modelVersion: string;
  /**
   * Mean word confidence below this means "too noisy to grade". Each model has
   * its own scale; absent means the quality gate's default (set for Whisper).
   */
  minMeanConfidence?: number;
  /** False when words were not timed by the model. Delivery stats must not be computed then. */
  hasRealTimestamps: boolean;
}

/** Too many recordings are already waiting for speech-to-text. */
export class ASRBusyError extends Error {
  constructor(public readonly waiting: number) {
    super(`Speech-to-text is busy: ${waiting} recordings waiting`);
    this.name = "ASRBusyError";
  }
}

export interface ASRProvider {
  readonly name: string;
  readonly modelVersion: string;
  transcribe(audio: Buffer, mimeType: string): Promise<ASRResult>;
}
