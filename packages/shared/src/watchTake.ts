import type { TakeView } from "./types";

export const WATCH_SOON_MS = 5_000;
export const WATCH_LATER_MS = 60_000;

/**
 * Reads a rep now and again until its grade is in (or never will be). Often while the grade is expected
 * within minutes, rarely when it has to wait. A failed read is just tried again. Returns a stop function.
 */
export function watchTake<T extends Pick<TakeView, "status" | "gradeSoon">>(options: {
  read: () => Promise<T>;
  onTake: (take: T) => void;
  onError?: (err: unknown) => void;
}): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let every = WATCH_SOON_MS;
  const look = async () => {
    try {
      const take = await options.read();
      if (stopped) return;
      options.onTake(take);
      if (take.status !== "pending") return;
      every = take.gradeSoon ? WATCH_SOON_MS : WATCH_LATER_MS;
    } catch (err) {
      if (stopped) return;
      options.onError?.(err);
    }
    timer = setTimeout(() => void look(), every);
  };
  void look();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}
