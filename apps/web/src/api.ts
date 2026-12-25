import { createApiClient, type Tokens, type TokenStore } from "@kairos/shared";
import { clearUnsent } from "./unsent";

const KEY = "kairos.tokens";

const tokens: TokenStore = {
  async load() {
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? (JSON.parse(raw) as Tokens) : null;
    } catch {
      return null;
    }
  },
  async save(value) {
    localStorage.setItem(KEY, JSON.stringify(value));
  },
  async clear() {
    localStorage.removeItem(KEY);
  },
};

type Listener = () => void;
const signedOutListeners = new Set<Listener>();

export function onSignedOut(listener: Listener): () => void {
  signedOutListeners.add(listener);
  return () => signedOutListeners.delete(listener);
}

// Same origin by default: the dev server proxies /api, and production serves both from one host.
export const api = createApiClient({
  baseUrl: import.meta.env.VITE_API_URL ?? "",
  tokens,
  wipeDevice: clearUnsent,
  onSignedOut: () => signedOutListeners.forEach((l) => l()),
});

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "Something went wrong";
}
