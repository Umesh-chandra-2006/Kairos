/**
 * Recordings the server has not answered for yet, kept in IndexedDB so closing
 * the tab, a lost connection or a busy server does not lose the user's answer.
 * Each is stored before it is sent and offered only to the user who made it.
 */
export interface UnsentRecording {
  userId: number;
  lessonId: number;
  /** Sent as the Idempotency-Key, so a resend can never count twice. */
  clientKey: string;
  audio: Blob;
  /** When the recording was finished. */
  savedAt: number;
}

const DB_NAME = "kairos";
const STORE = "unsent";
/** Older recordings are dropped: the moment has passed and the lesson may have changed. */
const MAX_AGE_MS = 3 * 86_400_000;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 2);
    request.onupgradeneeded = (event) => {
      if (event.oldVersion < 1) {
        request.result.createObjectStore(STORE);
        return;
      }
      // Version 1 kept a single recording under "latest".
      const store = request.transaction!.objectStore(STORE);
      const old = store.get("latest") as IDBRequest<UnsentRecording | undefined>;
      old.onsuccess = () => {
        if (old.result) store.put(old.result, old.result.clientKey);
        store.delete("latest");
      };
    };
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

/** False if the browser cannot store it (some private modes). */
export async function saveUnsent(recording: UnsentRecording): Promise<boolean> {
  return withStore("readwrite", (store) => store.put(recording, recording.clientKey)).then(
    () => true,
    () => false,
  );
}

/** The oldest recording still waiting for this user. Expired ones are deleted on the way. */
export async function loadUnsent(userId: number): Promise<UnsentRecording | null> {
  const all = await withStore<UnsentRecording[]>("readonly", (store) => store.getAll()).catch(() => []);
  const fresh: UnsentRecording[] = [];
  for (const found of all) {
    if (Date.now() - found.savedAt > MAX_AGE_MS) await removeUnsent(found.clientKey);
    else if (found.userId === userId) fresh.push(found);
  }
  return fresh.sort((a, b) => a.savedAt - b.savedAt)[0] ?? null;
}

export async function removeUnsent(clientKey: string): Promise<void> {
  await withStore("readwrite", (store) => store.delete(clientKey)).catch(() => undefined);
}

/** Deletes every waiting recording. */
export async function clearUnsent(): Promise<void> {
  await withStore("readwrite", (store) => store.clear()).catch(() => undefined);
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
