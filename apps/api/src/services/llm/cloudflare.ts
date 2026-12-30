import { OpenAICompatibleProvider } from "./openaiCompatible";

/** Cloudflare's code for "the 10,000 free neurons of today are used up". */
const DAY_USED_UP = 3036;

/**
 * Cloudflare answers errors as { errors: [{ code, message }] }; the OpenAI library reads only { error }, and
 * would lose the reason. The wait of a used-up day is left out, so the grader waits for the next UTC day.
 */
const fetchWithReadableErrors: typeof fetch = async (input, init) => {
  const res = await fetch(input, init);
  if (res.ok) return res;
  const body = (await res.json().catch(() => null)) as { error?: unknown; errors?: Array<{ code?: number; message?: string }> } | null;
  const first = body?.errors?.[0];
  const headers = new Headers({ "content-type": "application/json" });
  const retryAfter = res.headers.get("retry-after");
  if (retryAfter && first?.code !== DAY_USED_UP) headers.set("retry-after", retryAfter);
  const error = first ? { code: first.code, message: `${first.code === DAY_USED_UP ? "daily limit: " : ""}${first.message ?? ""}` } : (body?.error ?? { message: "no reason given" });
  return new Response(JSON.stringify({ error }), { status: res.status, headers });
};

/** Neurons per million tokens [in, out], from Cloudflare's pricing page (2026-12-30). A model not listed has no neuron count. */
export const NEURONS_PER_MILLION: Record<string, [number, number]> = {
  "@cf/google/gemma-4-26b-a4b-it": [9091, 27273],
  "@cf/nvidia/nemotron-3-120b-a12b": [45455, 136364],
};

/**
 * One Workers AI model, called straight at Cloudflare's own API. Not through AI Gateway: that can log
 * and cache what is sent, while Workers AI itself keeps nothing and does not train on it.
 * The free plan gives 10,000 neurons a day for the whole account, from 00:00 UTC (5:30 am in India).
 */
export function cloudflareProvider(accountId: string, apiToken: string, model: string, timeoutMs: number, thinking = true): OpenAICompatibleProvider {
  return new OpenAICompatibleProvider({
    name: "cloudflare",
    baseURL: `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1`,
    apiKey: apiToken,
    model,
    timeoutMs,
    neuronsPerMillion: NEURONS_PER_MILLION[model],
    fetch: fetchWithReadableErrors,
    // Room for the model to think first; without a limit Cloudflare may cut the answer short.
    extraBody: { max_completion_tokens: 8000, ...(thinking ? {} : { chat_template_kwargs: { enable_thinking: false } }) },
  });
}
