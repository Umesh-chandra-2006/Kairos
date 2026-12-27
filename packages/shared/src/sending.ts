import { ApiError } from "./client";
import type { SentState, SubmitTakeResult } from "./types";

/**
 * No connection, a busy server, a short rate limit or a lost sign-in: the same recording can be
 * sent again later. The daily maximum and a deleted lesson are final. Anything unexpected (say, a
 * Wi-Fi login page answering in place of Kairos) counts as "later", so an answer is never thrown away.
 */
export function canSendLater(err: unknown): boolean {
  return !(err instanceof ApiError) || err.retryable || err.status === 401;
}

export type SendOutcome<R> =
  | { ok: true; result: R }
  /** `kept`: a copy is on the device and can be sent again. */
  | { ok: false; error: unknown; kept: boolean };

/**
 * Sends a finished recording. It is put away on the device first and removed only once the server
 * has answered, because the app can be closed at any moment while grading runs.
 */
export async function sendRecording<R>(steps: {
  /** Stores the recording on the device; false if that did not work. */
  keep: () => Promise<boolean>;
  send: () => Promise<R>;
  /** Removes the stored copy. */
  forget: () => Promise<void>;
}): Promise<SendOutcome<R>> {
  const kept = await steps.keep().catch(() => false);
  try {
    const result = await steps.send();
    await steps.forget().catch(() => undefined);
    return { ok: true, result };
  } catch (error) {
    if (canSendLater(error)) return { ok: false, error, kept };
    await steps.forget().catch(() => undefined);
    return { ok: false, error, kept: false };
  }
}

export type Waiting<R> =
  | { state: "clear" }
  /** Not on the server, or the server cannot be asked: the user can send it. */
  | { state: "unsent"; recording: R }
  | { state: "grading"; recording: R };

/**
 * What to say about the recordings kept on this device. The app may have been closed after the
 * server had one but before the answer came back, so the server is asked first. A recording it
 * has already dealt with is removed here and reported through `onArrived`.
 */
export async function checkWaiting<R extends { clientKey: string }>(steps: {
  /** The oldest recording kept on the device. */
  load: () => Promise<R | null>;
  ask: (clientKey: string) => Promise<SentState>;
  forget: (clientKey: string) => Promise<void>;
  onArrived: (result: SubmitTakeResult) => void;
}): Promise<Waiting<R>> {
  let last: string | null = null;
  for (;;) {
    const recording = await steps.load();
    if (!recording) return { state: "clear" };
    // Already dealt with, but the device would not delete it: do not go round for ever.
    if (recording.clientKey === last) return { state: "clear" };
    const sent = await steps.ask(recording.clientKey).catch(() => ({ state: "none" as const }));
    if (sent.state === "grading") return { state: "grading", recording };
    if (sent.state === "none") return { state: "unsent", recording };
    last = recording.clientKey;
    await steps.forget(recording.clientKey).catch(() => undefined);
    // Deleted by the user, perhaps on another device: this copy goes quietly.
    if (sent.state === "done") steps.onArrived(sent.result);
  }
}
