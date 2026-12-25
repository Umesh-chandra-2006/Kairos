import { ApiError } from "./client";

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
