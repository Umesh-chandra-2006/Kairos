// Small admin tasks for the Phase 0 operator. Run on the server:
//   node apps/api/dist/admin.cjs <command>       (in the api container)
//   pnpm --filter @kairos/api admin <command>    (on a laptop with the repo)
//
// Commands:
//   report                    what happened in the last 24 hours (users, reps, held grades, AI quota, errors)
//   users                     every account: group, signup, reps, last rep, flags
//   reset-password <email>    sets a new random password and prints it; signs the user out everywhere
//   delete-account <email>    deletes the account and all its recordings, for people who ask by email; add --yes to do it
//   exclude <email>           leaves a test or team account out of the kill-gate metrics
//   include <email>           undoes exclude
//   invite-codes              the invite codes for each group and how many users each group has
import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { and, count, desc, eq, gte, inArray, lt, max, sql } from "drizzle-orm";
import { getEnv, getProjectRoot, registrationMode, splitList } from "@kairos/config";
import { closeDb, getDb } from "@kairos/db/client";
import { events, llmUsage, takes, users } from "@kairos/db/schema";
import { median } from "../src/services/metrics";
import { authService } from "../src/services/auth.service";
import { userService } from "../src/services/user.service";
import { chainTargets } from "../src/services/llm";
import { MAX_HELD_ATTEMPTS } from "../src/services/heldLimits";
import { logger } from "../src/lib/logger";

const db = getDb();

function table(rows: Array<Record<string, unknown>>): string {
  if (rows.length === 0) return "(none)\n";
  const keys = Object.keys(rows[0]!);
  const widths = keys.map((k) => Math.max(k.length, ...rows.map((r) => String(r[k] ?? "").length)));
  const line = (values: string[]) => values.map((v, i) => v.padEnd(widths[i]!)).join("  ").trimEnd();
  return [line(keys), line(widths.map((w) => "-".repeat(w))), ...rows.map((r) => line(keys.map((k) => String(r[k] ?? ""))))].join("\n") + "\n";
}

async function findUser(email: string | undefined) {
  if (!email) throw new Error("Give the account's email address");
  const [user] = await db.select().from(users).where(eq(users.email, email.trim().toLowerCase()));
  if (!user) throw new Error(`No account with the email ${email}`);
  return user;
}

async function audioOnDisk(): Promise<{ files: number; mb: number }> {
  const base = path.resolve(getEnv().AUDIO_DIR || path.join(getProjectRoot(), ".data", "audio"));
  let files = 0;
  let bytes = 0;
  for (const dir of await fs.readdir(base).catch(() => [] as string[])) {
    for (const file of await fs.readdir(path.join(base, dir)).catch(() => [] as string[])) {
      const stat = await fs.stat(path.join(base, dir, file)).catch(() => null);
      if (stat?.isFile()) {
        files++;
        bytes += stat.size;
      }
    }
  }
  return { files, mb: Math.round((bytes / 1e6) * 10) / 10 };
}

async function report(): Promise<void> {
  const since = new Date(Date.now() - 86_400_000);
  const day = new Date().toISOString().slice(0, 10);

  const [userTotals] = await db
    .select({
      total: count(),
      onboarded: sql<number>`sum(${users.consentAt} is not null and ${users.cohortGroup} is not null and ${users.reminderTime} is not null)`,
      excluded: sql<number>`sum(${users.excludeFromMetrics})`,
    })
    .from(users);
  const [newUsers] = await db.select({ n: count() }).from(users).where(gte(users.createdAt, since));

  const recent = await db
    .select({ userId: takes.userId, status: takes.status, retryReason: takes.retryReason, gradeMs: takes.gradeMs, llmMs: takes.llmMs, tokensIn: takes.llmPromptTokens, tokensOut: takes.llmCompletionTokens, neurons: takes.llmNeurons })
    .from(takes)
    .where(gte(takes.createdAt, since));
  const byStatus = (s: string) => recent.filter((t) => t.status === s).length;
  const retryReasons = new Map<string, number>();
  for (const t of recent.filter((r) => r.status === "retry")) {
    retryReasons.set(t.retryReason ?? "?", (retryReasons.get(t.retryReason ?? "?") ?? 0) + 1);
  }
  const numbers = (pick: (t: (typeof recent)[number]) => number | null) => recent.map(pick).filter((v): v is number => v !== null);
  const feedbackMs = numbers((t) => (t.status === "retry" ? null : t.gradeMs));
  const gradeMs = numbers((t) => t.llmMs);
  const neurons = numbers((t) => t.neurons);
  const mean = (list: number[]) => (list.length ? Math.round(list.reduce((a, b) => a + b, 0) / list.length) : "-");
  const sorted = [...gradeMs].sort((a, b) => a - b);
  const p95 = sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(0.95 * sorted.length) - 1)]! : null;

  const [waiting] = await db
    .select({ n: count() })
    .from(takes)
    .where(and(eq(takes.status, "pending"), lt(takes.gradeAttempts, MAX_HELD_ATTEMPTS)));
  const [gaveUp] = await db
    .select({ n: count() })
    .from(takes)
    .where(and(eq(takes.status, "pending"), gte(takes.gradeAttempts, MAX_HELD_ATTEMPTS)));
  const [sttFailed] = await db
    .select({ n: count() })
    .from(events)
    .where(and(eq(events.type, "stt_failed"), gte(events.createdAt, since)));
  const [opens] = await db
    .select({ n: sql<number>`count(distinct ${events.userId})` })
    .from(events)
    .where(and(eq(events.type, "app_open"), gte(events.createdAt, since)));

  const usage = await db.select().from(llmUsage).where(eq(llmUsage.day, day));
  const limits = new Map(chainTargets().map((t) => [t.quotaKey, t.dailyLimit]));
  const disk = await audioOnDisk();

  const out = [
    `Kairos daily report, last 24 hours (UTC day ${day})`,
    "",
    `Users: ${userTotals?.total ?? 0} (onboarded ${Number(userTotals?.onboarded ?? 0)}, test accounts ${Number(userTotals?.excluded ?? 0)}), new: ${newUsers?.n ?? 0}, opened the app: ${Number(opens?.n ?? 0)}`,
    `Recordings: ${recent.length} from ${new Set(recent.map((t) => t.userId)).size} users: graded ${byStatus("graded")}, held ${byStatus("pending")}, asked to retry ${byStatus("retry")}${
      retryReasons.size ? ` (${[...retryReasons].map(([r, n]) => `${r} ${n}`).join(", ")})` : ""
    }`,
    `Delivery feedback: median ${median(feedbackMs) === null ? "-" : `${Math.round(median(feedbackMs)! / 1000)} s`}`,
    `Grading time: median ${median(gradeMs) === null ? "-" : `${Math.round(median(gradeMs)! / 1000)} s`}, slowest 5% ${p95 === null ? "-" : `${Math.round(p95 / 1000)} s`}`,
    `Per grade: ${mean(numbers((t) => t.tokensIn))} tokens in, ${mean(numbers((t) => t.tokensOut))} out, ${mean(neurons)} neurons; ${Math.round(neurons.reduce((a, b) => a + b, 0))} neurons in 24 hours (free: 10,000 a UTC day)`,
    `Held grades waiting: ${waiting?.n ?? 0}; given up after ${MAX_HELD_ATTEMPTS} bad answers: ${gaveUp?.n ?? 0}`,
    `Speech-to-text failures: ${sttFailed?.n ?? 0}`,
    `Audio on disk: ${disk.files} files, ${disk.mb} MB`,
    "",
    `AI grader requests today (UTC):`,
    table(
      usage.map((u) => ({
        quota: u.quotaKey,
        requests: u.requests,
        limit: limits.get(u.quotaKey) ?? "?",
        failures: u.failures,
      })),
    ),
  ];
  process.stdout.write(out.join("\n"));
}

async function listUsers(): Promise<void> {
  const rows = await db
    .select({
      id: users.id,
      email: users.email,
      group: users.cohortGroup,
      signup: users.createdAt,
      tz: users.timezone,
      excluded: users.excludeFromMetrics,
      reps: sql<number>`count(distinct case when ${takes.status} in ('graded','pending') then ${takes.date} end)`,
      lastRep: max(takes.date),
    })
    .from(users)
    .leftJoin(takes, eq(takes.userId, users.id))
    .groupBy(users.id)
    .orderBy(desc(users.createdAt));
  process.stdout.write(
    table(
      rows.map((r) => ({
        id: r.id,
        email: r.email,
        group: r.group ?? "-",
        signup: r.signup.toISOString().slice(0, 10),
        timezone: r.tz,
        "rep days": Number(r.reps),
        "last rep": r.lastRep ?? "-",
        test: r.excluded ? "yes" : "",
      })),
    ),
  );
}

async function resetPassword(email: string | undefined): Promise<void> {
  const user = await findUser(email);
  const password = randomBytes(9).toString("base64url");
  await authService.resetPassword(db, user.email, password);
  console.log(`New password for ${user.email}: ${password}`);
  console.log("Send it to them privately and ask them to change it in Settings > Change password.");
}

async function deleteAccount(email: string | undefined, sure: boolean): Promise<void> {
  const user = await findUser(email);
  const [reps] = await db.select({ n: count() }).from(takes).where(eq(takes.userId, user.id));
  if (!sure) {
    console.log(`${user.email}: signed up ${user.createdAt.toISOString().slice(0, 10)}, ${reps?.n ?? 0} recordings sent. Nothing is deleted yet.`);
    console.log("First make sure the request came from this email address. Then run the same command with --yes at the end. It cannot be undone.");
    return;
  }
  await userService.removeAccount(db, user.id);
  console.log(`Deleted ${user.email} and everything they recorded. Backup copies of the text are gone after about 16 days.`);
}

async function setExcluded(email: string | undefined, excluded: boolean): Promise<void> {
  const user = await findUser(email);
  await db.update(users).set({ excludeFromMetrics: excluded }).where(eq(users.id, user.id));
  console.log(`${user.email} is ${excluded ? "now left out of" : "counted again in"} the metrics`);
}

async function inviteCodes(): Promise<void> {
  const env = getEnv();
  const groups = await db
    .select({ group: users.cohortGroup, n: count() })
    .from(users)
    .where(inArray(users.cohortGroup, ["A", "B"]))
    .groupBy(users.cohortGroup);
  const counts = new Map(groups.map((g) => [g.group, g.n]));
  console.log(`Sign-up: ${registrationMode(env) === "invite" ? "invite code required" : "open to anyone"}`);
  console.log(`Group A codes: ${splitList(env.INVITE_CODES_A).join(", ") || "(none)"}; users: ${counts.get("A") ?? 0}`);
  console.log(`Group B codes: ${splitList(env.INVITE_CODES_B).join(", ") || "(none)"}; users: ${counts.get("B") ?? 0}`);
}

async function main(): Promise<void> {
  const [command, arg, flag] = process.argv.slice(2);
  try {
    switch (command) {
      case "report":
        return await report();
      case "users":
        return await listUsers();
      case "reset-password":
        return await resetPassword(arg);
      case "delete-account":
        return await deleteAccount(arg, flag === "--yes");
      case "exclude":
        return await setExcluded(arg, true);
      case "include":
        return await setExcluded(arg, false);
      case "invite-codes":
        return await inviteCodes();
      default:
        console.log("Commands: report | users | reset-password <email> | delete-account <email> [--yes] | exclude <email> | include <email> | invite-codes");
        process.exitCode = command ? 1 : 0;
    }
  } finally {
    await closeDb();
  }
}

main().catch((err) => {
  // A database error carries the row in its message; the logger leaves that out.
  if (err instanceof Error && "query" in err) logger.error({ err }, "Admin command failed");
  else console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
