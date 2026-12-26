import { ApiError, type ApiClient } from "./client";
import type { PublicUser } from "./types";

export type Restored =
  | { state: "signed_in"; user: PublicUser }
  | { state: "signed_out" }
  /** Still signed in on this device, but Kairos did not answer. */
  | { state: "unreachable"; message: string };

/**
 * What to show when the app opens. Only a clear "no" from Kairos means signed out: with no
 * connection, a server that is restarting or a Wi-Fi login page in between, the user is still
 * signed in and should be asked to try again, not for a password.
 */
export async function restoreSession(api: Pick<ApiClient, "hasSession" | "me">): Promise<Restored> {
  if (!(await api.hasSession().catch(() => false))) return { state: "signed_out" };
  try {
    return { state: "signed_in", user: await api.me() };
  } catch (err) {
    if (err instanceof ApiError && [401, 403, 404].includes(err.status)) return { state: "signed_out" };
    const offline = err instanceof ApiError && err.status === 0;
    return {
      state: "unreachable",
      message: offline
        ? "You seem to be offline. You are still signed in: connect to the internet and try again."
        : "Kairos is not reachable right now. You are still signed in: try again in a minute.",
    };
  }
}
