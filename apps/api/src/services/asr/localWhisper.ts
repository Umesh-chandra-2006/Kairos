import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { getEnv, getProjectRoot } from "@kairos/config";
import { logger } from "../../lib/logger";
import type { ASRProvider, ASRResult, ASRWord } from "./types";

interface WhisperOutputJson {
  transcript: string;
  language: string;
  durationMs: number;
  words: ASRWord[];
}

const PYTHON_CANDIDATES = ["python", "python3", "py"];
const SCRIPT_PATH = path.join(getProjectRoot(), "apps", "api", "scripts", "transcribe.py");

function runOnce(cmd: string, args: string[], timeoutMs: number): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { windowsHide: true });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", () => {
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stdout, stderr });
    });
  });
}

function extensionFor(mimeType: string): string {
  if (mimeType.includes("mp4") || mimeType.includes("m4a") || mimeType.includes("aac")) return ".m4a";
  if (mimeType.includes("wav")) return ".wav";
  if (mimeType.includes("ogg")) return ".ogg";
  if (mimeType.includes("mpeg")) return ".mp3";
  return ".webm";
}

/**
 * Local speech-to-text via faster-whisper through a Python subprocess.
 * Open source, zero marginal cost, and no audio leaves the server.
 */
export class LocalWhisperProvider implements ASRProvider {
  readonly name = "localwhisper";

  private probePromise: Promise<boolean> | null = null;

  get modelVersion(): string {
    return `faster-whisper:${getEnv().WHISPER_MODEL}`;
  }

  /** Cheap availability probe (cached): a python that can import faster_whisper. */
  async available(): Promise<boolean> {
    if (!this.probePromise) {
      this.probePromise = (async () => {
        for (const py of PYTHON_CANDIDATES) {
          const res = await runOnce(py, ["-c", "import faster_whisper"], 15_000);
          if (res.code === 0) return true;
        }
        return false;
      })();
    }
    return this.probePromise;
  }

  async transcribe(audio: Buffer, mimeType: string): Promise<ASRResult> {
    const env = getEnv();
    const tmp = path.join(
      os.tmpdir(),
      `kairos-${Date.now()}-${Math.random().toString(36).slice(2)}${extensionFor(mimeType)}`,
    );
    await fs.writeFile(tmp, audio);
    try {
      for (const py of PYTHON_CANDIDATES) {
        const res = await runOnce(py, [SCRIPT_PATH, tmp, "--model", env.WHISPER_MODEL], 180_000);
        if (res.code !== 0) {
          logger.warn({ python: py, code: res.code, stderr: res.stderr.slice(0, 500) }, "faster-whisper transcribe failed");
          continue;
        }
        const parsed = JSON.parse(res.stdout.trim()) as WhisperOutputJson;
        return {
          transcript: parsed.transcript,
          words: parsed.words,
          language: parsed.language,
          durationMs: parsed.durationMs,
          provider: this.name,
          modelVersion: this.modelVersion,
          hasRealTimestamps: true,
        };
      }
      throw new Error("Local whisper unavailable");
    } finally {
      await fs.rm(tmp, { force: true });
    }
  }
}
