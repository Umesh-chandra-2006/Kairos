import path from "node:path";
import { getEnv, getProjectRoot } from "@kairos/config";
import { LocalWhisperProvider } from "./localWhisper";

/**
 * Word-for-word speech-to-text (scripts/transcribe_verbatim.py): keeps um, uh,
 * repeats and false starts, which Whisper leaves out. Same long-lived worker,
 * queue and timeout as Whisper; only the script behind it differs.
 */
export class LocalVerbatimProvider extends LocalWhisperProvider {
  override readonly name = "verbatim";
  /**
   * Provisional, from one real rep with noise added on 2026-12-25: 0.88 clean, 0.87 with light
   * noise, 0.76 to 0.78 when it began to invent words, 0.46 when all of it was invented.
   */
  protected override readonly minMeanConfidence = 0.75;
  protected override readonly modules = "faster_whisper, kaldi_native_fbank, onnxruntime";

  override get modelVersion(): string {
    return "cohere-transcribe-2.0-nano:verbatim";
  }

  protected override workerArgs(): string[] {
    const script = path.join(getProjectRoot(), "apps", "api", "scripts", "transcribe_verbatim.py");
    return [script, "--serve", "--threads", String(getEnv().STT_THREADS)];
  }
}
