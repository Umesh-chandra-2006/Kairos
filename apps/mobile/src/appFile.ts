import { File } from "expo-file-system";
import * as FileSystem from "expo-file-system/legacy";
import * as IntentLauncher from "expo-intent-launcher";
import { CryptoDigestAlgorithm, digest } from "expo-crypto";
import { appFileUrl } from "@kairos/shared";
import { deleteFile } from "./api";

const NAME = /^update-(.+)\.apk(\.part)?$/;
const dir = FileSystem.cacheDirectory ?? "";
const fileOf = (version: string) => `${dir}update-${version}.apk`;

export interface AppRelease {
  version: string;
  sha256: string;
}

/** Deletes downloaded versions other than `keep`: each is about 30 MB. Never throws. */
export async function clearAppFiles(keep: string | null): Promise<void> {
  const names = await FileSystem.readDirectoryAsync(dir).catch(() => [] as string[]);
  await Promise.all(names.filter((name) => NAME.test(name) && NAME.exec(name)?.[1] !== keep).map((name) => deleteFile(`${dir}${name}`)));
}

async function matches(uri: string, sha256: string): Promise<boolean> {
  const hash = new Uint8Array(await digest(CryptoDigestAlgorithm.SHA256, await new File(uri).bytes()));
  return Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("") === sha256;
}

/**
 * Downloads a release and gives back its file, only if it is exactly the file the server named.
 * A file that is already on the phone is used again. `onProgress` gets 0 to 1.
 */
export async function fetchAppFile({ version, sha256 }: AppRelease, onProgress: (share: number) => void): Promise<string> {
  const uri = fileOf(version);
  if ((await FileSystem.getInfoAsync(uri)).exists) {
    if (await matches(uri, sha256)) return uri;
    await deleteFile(uri);
  }
  const part = `${uri}.part`;
  const task = FileSystem.createDownloadResumable(appFileUrl(version), part, {}, (p) => {
    if (p.totalBytesExpectedToWrite > 0) onProgress(p.totalBytesWritten / p.totalBytesExpectedToWrite);
  });
  try {
    const done = await task.downloadAsync();
    if (done?.status !== 200 || !(await matches(part, sha256))) throw new Error("not the expected file");
    await FileSystem.moveAsync({ from: part, to: uri });
    return uri;
  } catch (err) {
    await deleteFile(part);
    throw err;
  }
}

/** Opens Android's own install window. Comes back when that window closes; after an install, the app restarts instead. */
export async function openInstaller(uri: string): Promise<void> {
  await IntentLauncher.startActivityAsync("android.intent.action.VIEW", {
    data: await FileSystem.getContentUriAsync(uri),
    type: "application/vnd.android.package-archive",
    flags: 1, // lets the install window read this one file
  });
}
