import * as FileSystem from "expo-file-system/legacy";
import * as SecureStore from "expo-secure-store";

/**
 * Recordings the server has not answered for yet. Each is copied out of the
 * cache before it is sent, so closing the app, a lost connection or a busy
 * server does not lose the user's answer. Offered only to the user who made it.
 */
export interface UnsentRecording {
  userId: number;
  lessonId: number;
  /** Sent as the Idempotency-Key, so a resend can never count twice. */
  clientKey: string;
  uri: string;
  /** When the recording was finished. */
  savedAt: number;
}

const DIR = `${FileSystem.documentDirectory ?? ""}unsent/`;
/** Older recordings are dropped: the moment has passed. */
const MAX_AGE_MS = 3 * 86_400_000;

/** Copies the recording to a safe place and returns its new address, or null if the phone cannot store it. */
export async function saveUnsent(input: {
  userId: number;
  lessonId: number;
  clientKey: string;
  fromUri: string;
  savedAt: number;
}): Promise<string | null> {
  try {
    await FileSystem.makeDirectoryAsync(DIR, { intermediates: true }).catch(() => undefined);
    const uri = `${DIR}${input.clientKey}.m4a`;
    if (input.fromUri !== uri) await FileSystem.copyAsync({ from: input.fromUri, to: uri });
    const record: UnsentRecording = {
      userId: input.userId,
      lessonId: input.lessonId,
      clientKey: input.clientKey,
      uri,
      savedAt: input.savedAt,
    };
    await FileSystem.writeAsStringAsync(`${DIR}${input.clientKey}.json`, JSON.stringify(record));
    return uri;
  } catch {
    return null;
  }
}

/** The oldest recording still waiting for this user. Expired ones are deleted on the way. */
export async function loadUnsent(userId: number): Promise<UnsentRecording | null> {
  const names = await FileSystem.readDirectoryAsync(DIR).catch(() => [] as string[]);
  const fresh: UnsentRecording[] = [];
  for (const name of names.filter((n) => n.endsWith(".json"))) {
    try {
      const found = JSON.parse(await FileSystem.readAsStringAsync(`${DIR}${name}`)) as UnsentRecording;
      if (Date.now() - found.savedAt > MAX_AGE_MS) await removeUnsent(found.clientKey);
      else if (found.userId === userId && (await FileSystem.getInfoAsync(found.uri)).exists) fresh.push(found);
    } catch {
      // Half-written when the app was closed: skip it.
    }
  }
  return fresh.sort((a, b) => a.savedAt - b.savedAt)[0] ?? null;
}

export async function removeUnsent(clientKey: string): Promise<void> {
  for (const ext of ["json", "m4a"]) {
    await FileSystem.deleteAsync(`${DIR}${clientKey}.${ext}`, { idempotent: true }).catch(() => undefined);
  }
}

/** Deletes every waiting recording. */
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
