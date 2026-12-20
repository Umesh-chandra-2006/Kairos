import { MAX_TAKE_SECONDS } from "@kairos/shared";

/** Background level above this (dBFS) means the room is too noisy to grade fairly. */
export const NOISE_LIMIT_DB = -38;
const NOISE_CHECK_MS = 1_500;

const MIME_CANDIDATES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];

export function pickMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  return MIME_CANDIDATES.find((type) => MediaRecorder.isTypeSupported(type));
}

export function recordingSupported(): boolean {
  return typeof MediaRecorder !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);
}

/** Mono 16 kHz speech with the browser's noise handling switched on. */
export function openMicrophone(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, sampleRate: 16_000, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
}

/**
 * Listens to the room for 1.5 seconds before recording and returns the
 * average level in dBFS, or NaN when the browser would not let it listen (the
 * check is then skipped; the server's quality gate still catches bad audio).
 * It measures the same processed stream that gets recorded. The user stays
 * quiet during this check.
 */
export async function measureNoiseDb(stream: MediaStream): Promise<number> {
  const context = new AudioContext();
  try {
    // A context made outside a click starts suspended and hears only silence,
    // which would pass every room as quiet. The check starts from a click or
    // right after the prep countdown, so resuming is allowed.
    if (context.state === "suspended") await context.resume().catch(() => undefined);
    if (context.state !== "running") return Number.NaN;
    const analyser = context.createAnalyser();
    analyser.fftSize = 2048;
    context.createMediaStreamSource(stream).connect(analyser);
    const buffer = new Float32Array(analyser.fftSize);
    let sumSquares = 0;
    let samples = 0;
    const end = performance.now() + NOISE_CHECK_MS;
    while (performance.now() < end) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      analyser.getFloatTimeDomainData(buffer);
      for (const v of buffer) sumSquares += v * v;
      samples += buffer.length;
    }
    const rms = Math.sqrt(sumSquares / Math.max(samples, 1));
    return rms > 0 ? 20 * Math.log10(rms) : -100;
  } finally {
    await context.close();
  }
}

export interface ActiveRecording {
  /** Stops recording and resolves with the audio. Safe to call more than once. */
  stop(): Promise<Blob>;
  /** Stops and discards. */
  cancel(): void;
}

/**
 * Starts recording. `onAutoStop` fires when the 90-second cap is reached;
 * the cap is enforced here and again on the server.
 */
export function startRecording(stream: MediaStream, onAutoStop: (audio: Blob) => void): ActiveRecording {
  const mimeType = pickMimeType();
  const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 24_000 });
  const chunks: Blob[] = [];
  let stopped: Promise<Blob> | null = null;
  let cancelled = false;

  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  };

  const stop = (): Promise<Blob> => {
    if (!stopped) {
      stopped = new Promise<Blob>((resolve) => {
        recorder.onstop = () => {
          stream.getTracks().forEach((track) => track.stop());
          resolve(new Blob(chunks, { type: (recorder.mimeType || mimeType || "audio/webm").split(";")[0] }));
        };
        if (recorder.state !== "inactive") recorder.stop();
        else recorder.onstop?.(new Event("stop"));
      });
      clearTimeout(capTimer);
    }
    return stopped;
  };

  const capTimer = setTimeout(() => {
    void stop().then((audio) => {
      if (!cancelled) onAutoStop(audio);
    });
  }, MAX_TAKE_SECONDS * 1000);

  recorder.start(1000);

  return {
    stop,
    cancel() {
      cancelled = true;
      void stop();
    },
  };
}
