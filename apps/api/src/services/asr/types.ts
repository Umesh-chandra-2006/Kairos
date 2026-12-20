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
  /** False when words were not timed by the model. Delivery stats must not be computed then. */
  hasRealTimestamps: boolean;
}

export interface ASRProvider {
  readonly name: string;
  readonly modelVersion: string;
  transcribe(audio: Buffer, mimeType: string): Promise<ASRResult>;
}
