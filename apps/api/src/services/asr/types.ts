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
  /** Words whose start and end sit closer to the real sound than those in `words`. Pauses are measured on these when given. */
  pauseWords?: ASRWord[];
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
  /** Overrides the mean of the words' own confidence in the noise check, for providers that mix two models. */
  meanConfidence?: number;
  /** False when words were not timed by the model. Pace and pauses are "not measured" then. */
  hasRealTimestamps: boolean;
  /** False when the words are timed too loosely to tell a long pause; pace can still be measured. */
  pausesMeasured?: boolean;
  /** The longest stretch of voice with no words in it (humming, a tune). Null: none. Absent: the provider does not measure it. */
  wordless?: { startMs: number; ms: number } | null;
}

/** Too many recordings are already waiting for speech-to-text. */
export class ASRBusyError extends Error {
  constructor(public readonly waiting: number) {
    super(`Speech-to-text is busy: ${waiting} recordings waiting`);
    this.name = "ASRBusyError";
  }
}

export interface TranscribeOptions {
  /** Names the speaker is likely to say (their own, college, companies, projects). */
  terms?: string[];
  /** True only when the user agreed to their recording being sent to a speech-to-text company. */
  cloudAllowed?: boolean;
}

export interface ASRProvider {
  readonly name: string;
  readonly modelVersion: string;
  /** Loads the model now, so the first rep after a restart does not wait for it. */
  warmUp?(): Promise<void>;
  /** Recordings waiting for or in speech-to-text on this server. */
  readonly queued?: number;
  transcribe(audio: Buffer, mimeType: string, options?: TranscribeOptions): Promise<ASRResult>;
}
