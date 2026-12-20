import * as FileSystem from "expo-file-system/legacy";
import * as SecureStore from "expo-secure-store";

/**
 * The last recording that could not be sent (no connection, or the server was
 * busy). It is copied out of the cache so the phone does not clear it, and
 * kept for the user who made it. Only one is kept.
 */
export interface UnsentRecording {
  userId: number;
  lessonId: number;
  /** Sent as the Idempotency-Key, so a resend can never count twice. */
  clientKey: string;
  uri: string;
  savedAt: number;
}

const DIR = `${FileSystem.documentDirectory ?? ""}unsent/`;
const META = `${DIR}latest.json`;
/** Older recordings are dropped: the moment has passed. */
const MAX_AGE_MS = 3 * 86_400_000;

/** Never throws: if the phone cannot store it, nothing is kept. */
export async function saveUnsent(input: { userId: number; lessonId: number; clientKey: string; fromUri: string }): Promise<void> {
  try {
    await FileSystem.makeDirectoryAsync(DIR, { intermediates: true }).catch(() => undefined);
    const uri = `${DIR}${input.clientKey}.m4a`;
    if (input.fromUri !== uri) await FileSystem.copyAsync({ from: input.fromUri, to: uri });
    for (const name of await FileSystem.readDirectoryAsync(DIR)) {
      if (`${DIR}${name}` !== uri && name !== "latest.json") await FileSystem.deleteAsync(`${DIR}${name}`, { idempotent: true });
    }
    const record: UnsentRecording = { userId: input.userId, lessonId: input.lessonId, clientKey: input.clientKey, uri, savedAt: Date.now() };
    await FileSystem.writeAsStringAsync(META, JSON.stringify(record));
  } catch {
    // Nothing kept; the user can record again.
  }
}

export async function loadUnsent(userId: number): Promise<UnsentRecording | null> {
  try {
    const found = JSON.parse(await FileSystem.readAsStringAsync(META)) as UnsentRecording;
    if (Date.now() - found.savedAt > MAX_AGE_MS) {
      await clearUnsent();
      return null;
    }
    if (found.userId !== userId) return null;
    return (await FileSystem.getInfoAsync(found.uri)).exists ? found : null;
  } catch {
    return null;
  }
}

export async function clearUnsent(): Promise<void> {
  await FileSystem.deleteAsync(DIR, { idempotent: true }).catch(() => undefined);
}

const SEEN_KEY = "kairos.seenHeld";

/** Held takes whose late grade the user has already opened, so the "ready" card shows once. */
export async function seenHeldTakes(): Promise<Set<number>> {
  try {
    return new Set(JSON.parse((await SecureStore.getItemAsync(SEEN_KEY)) ?? "[]") as number[]);
  } catch {
    return new Set();
  }
}

export async function markHeldTakeSeen(takeId: number): Promise<void> {
  const seen = await seenHeldTakes();
  seen.add(takeId);
  await SecureStore.setItemAsync(SEEN_KEY, JSON.stringify([...seen].slice(-50))).catch(() => undefined);
}
