import * as SecureStore from "expo-secure-store";
import * as FileSystem from "expo-file-system/legacy";
import { ApiError, createApiClient, recordingAge, type SubmitTakeResult, type Tokens, type TokenStore } from "@kairos/shared";
import { clearUnsent } from "./unsent";

const KEY = "kairos.tokens";

const tokens: TokenStore = {
  async load() {
    try {
      const raw = await SecureStore.getItemAsync(KEY);
      return raw ? (JSON.parse(raw) as Tokens) : null;
    } catch {
      return null;
    }
  },
  async save(value) {
    await SecureStore.setItemAsync(KEY, JSON.stringify(value));
  },
  async clear() {
    await SecureStore.deleteItemAsync(KEY);
  },
};

type Listener = () => void;
const signedOutListeners = new Set<Listener>();

export function onSignedOut(listener: Listener): () => void {
  signedOutListeners.add(listener);
  return () => {
    signedOutListeners.delete(listener);
  };
}

// On a phone this must be the server's LAN IP or public URL, not localhost. The APK gets it
// from the "preview" profile in eas.json (see LAUNCH.md).
const baseUrl = (process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:4000").replace(/\/$/, "");
/** The full privacy notice, served by the web app. */
export const PRIVACY_URL = `${baseUrl}/privacy`;
export const TERMS_URL = `${baseUrl}/terms`;

/** True for a release build made without a real server address: the sign-in screen says so. */
export const serverAddressMissing = !__DEV__ && /localhost|SET-THE-SERVER-ADDRESS/.test(baseUrl);

export const api = createApiClient({
  baseUrl,
  tokens,
  wipeDevice: async () => {
    await clearUnsent();
    await clearAudioCache();
  },
  onSignedOut: () => signedOutListeners.forEach((l) => l()),
});

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "Something went wrong";
}

function errorFromBody(status: number, body: string): ApiError {
  try {
    const parsed = JSON.parse(body) as { error?: { code?: string; message?: string; retryable?: boolean } };
    return new ApiError(
      status,
      parsed.error?.code ?? "internal",
      parsed.error?.message ?? "Something went wrong",
      parsed.error?.retryable ?? false,
    );
  } catch {
    return new ApiError(status, "internal", "Something went wrong", status >= 500);
  }
}

/**
 * Uploads the recorded file as the raw request body, straight from disk.
 * `clientKey` identifies the recording: sending it again returns the first result, never a second rep.
 */
export async function submitTake(lessonId: number, fileUri: string, clientKey: string, finishedAt: number): Promise<SubmitTakeResult> {
  const res = await api
    .withAuth(
      (authorization) =>
        FileSystem.uploadAsync(`${baseUrl}/api/takes?lessonId=${lessonId}`, fileUri, {
          httpMethod: "POST",
          uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
          headers: { Authorization: authorization, "Content-Type": "audio/mp4", "Idempotency-Key": clientKey, "Recording-Age": recordingAge(finishedAt) },
        }),
      (r) => r.status === 401,
    )
    .catch((err: unknown) => {
      if (err instanceof ApiError) throw err;
      throw new ApiError(0, "network", "Cannot reach the server. Check your connection and try again.", true);
    });
  if (res.status < 200 || res.status >= 300) throw errorFromBody(res.status, res.body);
  return JSON.parse(res.body) as SubmitTakeResult;
}

/** Downloads a take's audio to the cache (the request needs the auth header) and returns the local file URI. */
export async function downloadTakeAudio(takeId: number): Promise<string> {
  const target = `${FileSystem.cacheDirectory}take-${takeId}.m4a`;
  const res = await api.withAuth(
    (authorization) =>
      FileSystem.downloadAsync(`${baseUrl}${api.takeAudioPath(takeId)}`, target, { headers: { Authorization: authorization } }),
    (r) => r.status === 401,
  );
  if (res.status !== 200) {
    await FileSystem.deleteAsync(target, { idempotent: true });
    throw new ApiError(res.status, "not_found", "This recording is not available");
  }
  return res.uri;
}

/** Deletes the recording on the server, then any copy this phone downloaded to play it. */
export async function deleteTake(takeId: number): Promise<void> {
  await api.deleteTake(takeId);
  await deleteFile(`${FileSystem.cacheDirectory}take-${takeId}.m4a`);
}

/** Deletes a recording file that is no longer needed. Never throws. */
export async function deleteFile(uri: string | null | undefined): Promise<void> {
  if (uri) await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
}

/**
 * Replay downloads are only needed while the replay screen is open, and the recorder's own folder
 * ("Audio") only until a recording has been put away: remove both. Never call this while recording.
 */
export async function clearAudioCache(): Promise<void> {
  const dir = FileSystem.cacheDirectory;
  if (!dir) return;
  await deleteFile(`${dir}Audio/`);
  const names = await FileSystem.readDirectoryAsync(dir).catch(() => [] as string[]);
  await Promise.all(names.filter((name) => /^take-\d+\.m4a$/.test(name)).map((name) => deleteFile(`${dir}${name}`)));
}
