/**
 * The last recording that could not be sent (no connection, or the server was
 * busy), kept in IndexedDB so closing the tab or reloading does not lose the
 * user's answer. Only one is kept, and only for the user who made it.
 */
export interface UnsentRecording {
  userId: number;
  lessonId: number;
  /** Sent as the Idempotency-Key, so a resend can never count twice. */
  clientKey: string;
  audio: Blob;
  savedAt: number;
}

const DB_NAME = "kairos";
const STORE = "unsent";
const KEY = "latest";
/** Older recordings are dropped: the moment has passed and the lesson may have changed. */
const MAX_AGE_MS = 3 * 86_400_000;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = run(db.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

/** Never throws: a browser without IndexedDB (some private modes) just keeps nothing. */
export async function saveUnsent(recording: UnsentRecording): Promise<void> {
  await withStore("readwrite", (store) => store.put(recording, KEY)).catch(() => undefined);
}

export async function loadUnsent(userId: number): Promise<UnsentRecording | null> {
  const found = await withStore<UnsentRecording | undefined>("readonly", (store) => store.get(KEY)).catch(() => undefined);
  if (!found || found.userId !== userId || Date.now() - found.savedAt > MAX_AGE_MS) return null;
  return found;
}

export async function clearUnsent(): Promise<void> {
  await withStore("readwrite", (store) => store.delete(KEY)).catch(() => undefined);
}

const SEEN_KEY = "kairos.seenHeld";

/** Held takes whose late grade the user has already opened, so the "ready" card shows once. */
export function seenHeldTakes(): Set<number> {
  try {
    return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]") as number[]);
  } catch {
    return new Set();
  }
}

export function markHeldTakeSeen(takeId: number): void {
  const seen = seenHeldTakes();
  seen.add(takeId);
  localStorage.setItem(SEEN_KEY, JSON.stringify([...seen].slice(-50)));
}
