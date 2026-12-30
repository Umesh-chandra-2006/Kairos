/** Always the newest release (LAUNCH.md, "Sharing it"). */
export const APP_DOWNLOAD_URL = "https://github.com/Umesh-chandra-2006/Kairos/releases/latest/download/Kairos.apk";

/** The file of one release. Never "latest", so the file always belongs to the fingerprint the server gave. */
export function appFileUrl(version: string): string {
  return `https://github.com/Umesh-chandra-2006/Kairos/releases/download/v${version}/Kairos.apk`;
}

/** True when `installed` is older than `newest` ("3.0.0" and "3.1.0"). Anything unreadable is not older. */
export function isOlderVersion(installed: string | null | undefined, newest: string | null | undefined): boolean {
  const read = (v: string | null | undefined) => /^(\d+)\.(\d+)\.(\d+)$/.exec(v ?? "")?.slice(1).map(Number);
  const [a, b] = [read(installed), read(newest)];
  if (!a || !b) return false;
  const at = a.findIndex((n, i) => n !== b[i]);
  return at !== -1 && a[at]! < b[at]!;
}
