import { logger } from "../../lib/logger";
import { describeLLMError, isNotServedError, rateLimitOf } from "./openaiCompatible";
import { LLMUnavailableError, type ChatJSONProvider, type ChatJSONRequest, type ChatJSONResponse } from "./types";

/** Counts requests per quota per UTC day, so free-plan daily limits are never exceeded. */
export interface QuotaStore {
  /** Takes one request from the quota; false when `dailyLimit` is already reached. 0 means no limit. */
  tryTake(quotaKey: string, dailyLimit: number, day: string): Promise<boolean>;
  recordFailure(quotaKey: string, day: string): Promise<void>;
}

export interface ChainTarget {
  provider: ChatJSONProvider;
  /** What the daily limit applies to: "cloudflare" or "openrouter" for the whole account, or "groq:<model>". */
  quotaKey: string;
  dailyLimit: number;
}

export interface ChainOptions {
  /** Longest a whole grading attempt may take across all models. */
  totalBudgetMs: number;
  now?: () => number;
}

/** Below this much time left, starting another model is pointless. */
const MIN_CALL_MS = 8_000;
const DEFAULT_MINUTE_COOLDOWN_MS = 60_000;
/** A model that answers "not found" is not being served: leave it alone this long before asking again. */
export const NOT_SERVED_MS = 6 * 60 * 60_000;

export function utcDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function msUntilNextUtcDay(ms: number): number {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1) - ms + 60_000;
}

/**
 * Free models, tried in order until one gives a usable answer. A model at its
 * daily or per-minute limit is skipped (and left alone until it resets), as is
 * one that errs or returns unusable output. When none can answer, throws
 * LLMUnavailableError and the caller holds the grade for later.
 */
export class GraderChain implements ChatJSONProvider {
  readonly name = "chain";
  private readonly cooldownUntil = new Map<string, number>();
  private readonly notServedUntil = new Map<string, number>();
  /** Models whose allowance for the day is used up, and when it comes back. */
  private readonly dayLimitUntil = new Map<string, number>();
  private readonly now: () => number;

  constructor(
    private readonly targets: ChainTarget[],
    private readonly quota: QuotaStore,
    private readonly options: ChainOptions,
  ) {
    this.now = options.now ?? Date.now;
  }

  get modelVersion(): string {
    const first = this.targets[0];
    return first ? `${first.provider.name}:${first.provider.modelVersion}` : "none";
  }

  /** True when at least one model is not cooling down (its daily quota may still be used up). */
  hasAvailableTarget(): boolean {
    return this.targets.some((t) => !this.isCooling(t) && !this.isNotServed(t));
  }

  /** When the free allowance comes back, if a used-up day is all that stops grading; else null. */
  allowanceResetAt(): number | null {
    const now = this.now();
    const resets: number[] = [];
    for (const t of this.targets) {
      const until = this.dayLimitUntil.get(this.targetId(t)) ?? this.dayLimitUntil.get(`quota:${t.quotaKey}`) ?? 0;
      if (until > now) resets.push(until);
      else if (!this.isNotServed(t)) return null;
    }
    return resets.length > 0 ? Math.min(...resets) : null;
  }

  private targetId(t: ChainTarget): string {
    return `${t.provider.name}:${t.provider.modelVersion}`;
  }

  private isNotServed(t: ChainTarget): boolean {
    return (this.notServedUntil.get(this.targetId(t)) ?? 0) > this.now();
  }

  private isCooling(t: ChainTarget): boolean {
    const now = this.now();
    return (this.cooldownUntil.get(this.targetId(t)) ?? 0) > now || (this.cooldownUntil.get(`quota:${t.quotaKey}`) ?? 0) > now;
  }

  async completeJSON(req: ChatJSONRequest): Promise<ChatJSONResponse> {
    const deadline = this.now() + this.options.totalBudgetMs;
    let limited = 0;
    const failures: string[] = [];

    for (const target of this.targets) {
      const id = this.targetId(target);
      // A failure, not a limit: waiting for it would hold a rep for ever if no other model answers.
      if (this.isNotServed(target)) {
        failures.push(`${id}: not served`);
        continue;
      }
      if (this.isCooling(target)) {
        limited++;
        continue;
      }
      const remaining = deadline - this.now();
      if (remaining < MIN_CALL_MS) {
        limited++;
        break;
      }
      const day = utcDay(this.now());
      if (!(await this.quota.tryTake(target.quotaKey, target.dailyLimit, day))) {
        // The daily allowance is used up: skip it until the next UTC day.
        const until = this.now() + msUntilNextUtcDay(this.now());
        this.cooldownUntil.set(`quota:${target.quotaKey}`, until);
        this.dayLimitUntil.set(`quota:${target.quotaKey}`, until);
        limited++;
        continue;
      }

      try {
        const res = await target.provider.completeJSON({ ...req, timeoutMs: remaining });
        if (req.accept && !req.accept(res.json)) {
          failures.push(`${id}: unusable output`);
          await this.quota.recordFailure(target.quotaKey, day);
          logger.warn({ model: id }, "LLM grader output failed validation; trying the next model");
          continue;
        }
        return { ...res, model: res.model ?? id };
      } catch (err) {
        await this.quota.recordFailure(target.quotaKey, day);
        const limit = rateLimitOf(err);
        if (limit) {
          limited++;
          const wait =
            limit.retryAfterMs ?? (limit.scope === "day" ? msUntilNextUtcDay(this.now()) : DEFAULT_MINUTE_COOLDOWN_MS);
          // The free allowance of Cloudflare and OpenRouter is account-wide; Groq's is per model.
          const key = limit.scope === "day" && !target.quotaKey.startsWith("groq:") ? `quota:${target.quotaKey}` : id;
          const until = this.now() + Math.max(wait, 5_000);
          this.cooldownUntil.set(key, until);
          if (limit.scope === "day") this.dayLimitUntil.set(key, until);
        }
        if (isNotServedError(err)) this.notServedUntil.set(id, this.now() + NOT_SERVED_MS);
        failures.push(`${id}: ${describeLLMError(err)}`);
        logger.warn({ model: id, error: describeLLMError(err), rateLimited: Boolean(limit) }, "LLM grader call failed");
      }
    }

    const reason = failures.length === 0 || limited > 0 ? "capacity" : "failed";
    throw new LLMUnavailableError(reason, failures.join("; ") || "No grader model is available right now");
  }
}

/** For tests and single-process development: counts in memory. */
export class MemoryQuotaStore implements QuotaStore {
  readonly counts = new Map<string, { requests: number; failures: number }>();

  async tryTake(quotaKey: string, dailyLimit: number, day: string): Promise<boolean> {
    const key = `${day}|${quotaKey}`;
    const row = this.counts.get(key) ?? { requests: 0, failures: 0 };
    if (dailyLimit > 0 && row.requests >= dailyLimit) return false;
    row.requests++;
    this.counts.set(key, row);
    return true;
  }

  async recordFailure(quotaKey: string, day: string): Promise<void> {
    const key = `${day}|${quotaKey}`;
    const row = this.counts.get(key) ?? { requests: 0, failures: 0 };
    row.failures++;
    this.counts.set(key, row);
  }
}
