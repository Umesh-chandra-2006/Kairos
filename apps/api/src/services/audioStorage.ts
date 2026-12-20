import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { getEnv, getProjectRoot } from "@kairos/config";

/**
 * Raw audio is written through this interface only, so swapping local disk
 * for object storage later is a single-implementation change.
 */
export interface AudioStorage {
  put(key: string, data: Buffer): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
  /** Removes every object under a key prefix (used for account deletion). */
  deletePrefix(prefix: string): Promise<void>;
  /**
   * Deletes every object last written before `cutoff`, referenced or not, and
   * returns how many went. A safety net for files no take row points at.
   */
  deleteOlderThan(cutoff: Date): Promise<number>;
}

export function userAudioPrefix(userId: number): string {
  return `u${userId}`;
}

/** Collision-safe storage key namespaced per user. */
export function newAudioKey(userId: number): string {
  return `${userAudioPrefix(userId)}/${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`;
}

/**
 * Local filesystem under `<repo>/.data/audio` (gitignored). Keys are treated
 * as paths and sanitized: traversal attempts are rejected.
 */
export class LocalDiskAudioStorage implements AudioStorage {
  private readonly baseDir: string;

  constructor(baseDir?: string) {
    this.baseDir = path.resolve(baseDir ?? (getEnv().AUDIO_DIR || path.join(getProjectRoot(), ".data", "audio")));
  }

  private resolve(key: string): string {
    const full = path.resolve(this.baseDir, key);
    if (!full.startsWith(this.baseDir + path.sep)) {
      throw new Error(`Invalid audio key: ${key}`);
    }
    return full;
  }

  async put(key: string, data: Buffer): Promise<void> {
    const full = this.resolve(key);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, data);
  }

  async get(key: string): Promise<Buffer | null> {
    try {
      return await fs.readFile(this.resolve(key));
    } catch {
      return null;
    }
  }

  async delete(key: string): Promise<void> {
    await fs.rm(this.resolve(key), { force: true });
  }

  async deletePrefix(prefix: string): Promise<void> {
    await fs.rm(this.resolve(prefix), { recursive: true, force: true });
  }

  async deleteOlderThan(cutoff: Date): Promise<number> {
    let deleted = 0;
    let userDirs: string[];
    try {
      userDirs = await fs.readdir(this.baseDir);
    } catch {
      return 0; // nothing stored yet
    }
    for (const dir of userDirs) {
      const full = path.join(this.baseDir, dir);
      let files: string[];
      try {
        files = await fs.readdir(full);
      } catch {
        continue; // not a directory
      }
      for (const file of files) {
        const filePath = path.join(full, file);
        const stat = await fs.stat(filePath).catch(() => null);
        if (stat?.isFile() && stat.mtime < cutoff) {
          await fs.rm(filePath, { force: true });
          deleted++;
        }
      }
    }
    return deleted;
  }
}

let defaultStorage: AudioStorage | null = null;

/** Lazily constructed process-wide storage; tests may inject their own. */
export function getAudioStorage(): AudioStorage {
  if (!defaultStorage) defaultStorage = new LocalDiskAudioStorage();
  return defaultStorage;
}

export function setAudioStorage(storage: AudioStorage | null): void {
  defaultStorage = storage;
}
