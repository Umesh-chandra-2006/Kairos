import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { eq, sql } from "drizzle-orm";
import { closeDb, getDb, getPool } from "@kairos/db/client";
import { runMigrations } from "@kairos/db";
import { deletedAccounts, events, lessons, llmUsage, progress, refreshTokens, sttDeletions, takes, users } from "@kairos/db/schema";
import { seedCourse1 } from "@kairos/db";
import { OpsAlerts } from "../services/opsAlerts";
import { transcribeHeldTakes } from "../services/heldRecordings";
import { dbDeletionLog, retryDeletions } from "../services/sttDeletions";
import { createApp } from "../app";
import { addDaysStr, localDateStr } from "../lib/dates";
import { setASRProvider, type TranscribeOptions } from "../services/asr";
import { MockASRProvider, wordsFromText } from "../services/asr/mock";
import { LocalDiskAudioStorage, setAudioStorage } from "../services/audioStorage";
import { deleteExpiredAudio } from "../services/audioRetention";
import { backgroundGradingDone, CLAIM_MS, gradeHeldTakes, gradeTake } from "../services/heldGrades";
import { setLLMProvider } from "../services/llm";
import { MockLLMProvider } from "../services/llm/mock";
import { LLMUnavailableError, type ChatJSONProvider } from "../services/llm/types";
import { DbQuotaStore } from "../services/llmUsage";
import { pathService } from "../services/path.service";
import { takeService } from "../services/take.service";

/**
 * End-to-end API tests against a real MySQL database. They only run when
 * DATABASE_URL points at a reachable database whose name ends in "_test"
 * (the suite truncates tables). Otherwise the whole suite is skipped.
 */
async function testDbReady(): Promise<boolean> {
  const url = process.env.DATABASE_URL ?? "";
  if (!/_test(\?|$)/.test(url)) return false;
  try {
    await getPool().query("SELECT 1");
    return true;
  } catch {
    await closeDb();
    return false;
  }
}

const ready = await testDbReady();
if (!ready) {
  console.warn("[integration] SKIPPED: no reachable *_test MySQL database at DATABASE_URL");
}

const GOOD_ANSWER =
  "I am a final year computer science student. First I built a food delivery app with two friends, where I wrote the order " +
  "tracking service. Then I did an internship and fixed bugs in a billing system because I enjoy backend work. So next I want " +
  "a role where I can build services that many people use, and that is why this role fits me well.";

function audio(fixture: Record<string, unknown>): Buffer {
  return Buffer.from(JSON.stringify({ mockAsr: fixture }));
}
const goodAudio = () => audio({ transcript: GOOD_ANSWER, durationMs: 30_000 });

describe.skipIf(!ready)("API with database", () => {
  const app = createApp();
  let audioDir: string;
  let lessonIds: number[] = [];
  let unitIds: number[] = [];

  async function register(email = "asha@example.com") {
    const res = await request(app).post("/api/auth/register").send({ email, password: "correct-horse", name: "Asha", adult: true });
    expect(res.status).toBe(201);
    return { token: res.body.accessToken as string, refreshToken: res.body.refreshToken as string, id: res.body.user.id as number };
  }
  async function onboard(token: string, cohortGroup: "A" | "B" = "A") {
    const res = await request(app)
      .patch("/api/me")
      .set("Authorization", `Bearer ${token}`)
      .send({ consent: true, cohortGroup, reminderTime: "19:30", timezone: "Asia/Kolkata" });
    expect(res.status).toBe(200);
    return res.body.user;
  }
  function postRaw(token: string, lessonId: number, body: Buffer = goodAudio(), clientKey?: string) {
    const req = request(app)
      .post(`/api/takes?lessonId=${lessonId}`)
      .set("Authorization", `Bearer ${token}`)
      .set("Content-Type", "audio/webm");
    if (clientKey) req.set("Idempotency-Key", clientKey);
    return req.send(body);
  }
  /** Sends a recording and waits for the background grade, as someone who stays on the result screen does. */
  async function postTake(token: string, lessonId: number, body: Buffer = goodAudio(), clientKey?: string) {
    const res = await postRaw(token, lessonId, body, clientKey);
    await backgroundGradingDone();
    if (res.body.take?.status !== "pending") return res;
    const seen = await request(app).get(`/api/takes/${res.body.take.id}`).set("Authorization", `Bearer ${token}`);
    if (seen.body.take.status === "graded") res.body = { ...res.body, status: "graded", ...seen.body };
    return res;
  }
  const submitAndGrade: typeof takeService.submit = async (...args) => {
    const result = await takeService.submit(...args);
    await backgroundGradingDone();
    return result;
  };
  /** An AI grader that is out of capacity, as when every free model is at its limit. */
  const busyGrader: ChatJSONProvider = {
    name: "busy",
    modelVersion: "busy@1",
    async completeJSON() {
      throw new LLMUnavailableError("capacity", "every model is at its limit");
    },
  };

  beforeAll(async () => {
    const db = getDb();
    await runMigrations(db);
    await seedCourse1(db);
    audioDir = await fs.mkdtemp(path.join(os.tmpdir(), "kairos-audio-"));
    setAudioStorage(new LocalDiskAudioStorage(audioDir));
    const view = await db.execute(sql`SELECT l.id AS id, l.unitId AS unitId FROM lessons l JOIN units u ON u.id = l.unitId ORDER BY u.\`order\`, l.\`order\``);
    const rows = (view as unknown as [Array<{ id: number; unitId: number }>])[0];
    lessonIds = rows.map((r) => r.id);
    unitIds = [...new Set(rows.map((r) => r.unitId))];
  });

  beforeEach(async () => {
    await backgroundGradingDone();
    const db = getDb();
    // Deleting users cascades to takes, events, progress and refresh tokens.
    await db.delete(users);
    await db.delete(deletedAccounts);
    await db.delete(llmUsage);
    setLLMProvider(null);
  });

  afterAll(async () => {
    setLLMProvider(null);
    setAudioStorage(null);
    await fs.rm(audioDir, { recursive: true, force: true });
    await closeDb();
  });

  it("registers, logs in, rotates refresh tokens and logs out", async () => {
    const first = await register();
    const dup = await request(app).post("/api/auth/register").send({ email: "ASHA@example.com", password: "correct-horse", name: "A", adult: true });
    expect(dup.status).toBe(409);

    const badLogin = await request(app).post("/api/auth/login").send({ email: "asha@example.com", password: "wrong-password" });
    expect(badLogin.status).toBe(401);
    const login = await request(app).post("/api/auth/login").send({ email: "asha@example.com", password: "correct-horse" });
    expect(login.status).toBe(200);
    expect(login.body.user).not.toHaveProperty("passwordHash");

    const refreshed = await request(app).post("/api/auth/refresh").send({ refreshToken: first.refreshToken });
    expect(refreshed.status).toBe(200);
    // A second use right away (two tabs, or a lost response) still works...
    const again = await request(app).post("/api/auth/refresh").send({ refreshToken: first.refreshToken });
    expect(again.status).toBe(200);
    // ...but not once the grace period is over.
    await getDb()
      .update(refreshTokens)
      .set({ rotatedAt: new Date(Date.now() - 5 * 60_000) })
      .where(eq(refreshTokens.userId, first.id));
    const reused = await request(app).post("/api/auth/refresh").send({ refreshToken: first.refreshToken });
    expect(reused.status).toBe(401);

    const latest = await request(app).post("/api/auth/login").send({ email: "asha@example.com", password: "correct-horse" });
    await request(app).post("/api/auth/logout").send({ refreshToken: latest.body.refreshToken }).expect(204);
    await request(app).post("/api/auth/refresh").send({ refreshToken: latest.body.refreshToken }).expect(401);

    const [stored] = await getDb().select().from(refreshTokens).limit(1);
    expect(stored!.tokenHash).not.toBe(first.refreshToken);
  });

  it("onboards with consent, cohort group and reminder time; the group is fixed once set", async () => {
    const { token } = await register();
    const me = await request(app).get("/api/me").set("Authorization", `Bearer ${token}`);
    expect(me.body.user.onboarded).toBe(false);

    const user = await onboard(token, "B");
    expect(user).toMatchObject({ cohortGroup: "B", reminderTime: "19:30", timezone: "Asia/Kolkata", onboarded: true });
    expect(user.consentAt).toBeTruthy();

    const again = await request(app).patch("/api/me").set("Authorization", `Bearer ${token}`).send({ cohortGroup: "A" });
    expect(again.body.user.cohortGroup).toBe("B");

    const badCode = await request(app).patch("/api/me").set("Authorization", `Bearer ${token}`).send({ inviteCode: "nope" });
    expect(badCode.status).toBe(400);
  });

  it("shows the path: 4 units, 25 lessons, only the first lesson available", async () => {
    const { token } = await register();
    await onboard(token);
    const res = await request(app).get("/api/path").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.units).toHaveLength(4);
    const all = res.body.units.flatMap((u: { lessons: Array<{ status: string }> }) => u.lessons);
    expect(all).toHaveLength(25);
    expect(all.filter((l: { status: string }) => l.status === "available")).toHaveLength(1);
    expect(all[0].status).toBe("available");
    expect(res.body.today).toMatchObject({ lessonId: lessonIds[0], repDone: false });
    expect(res.body.progress).toEqual({ xp: 0, streak: 0, longestStreak: 0, freezesRemaining: 1 });
  });

  it("needs the 18-or-over confirmation, and keeps reading answers a separate, optional choice", async () => {
    const refused = await request(app)
      .post("/api/auth/register")
      .send({ email: "young@example.com", password: "correct-horse", name: "Y" });
    expect(refused.status).toBe(400);
    expect(JSON.stringify(refused.body)).toContain("18 and over");

    const { token, id } = await register();
    const row = async () => (await getDb().select().from(users).where(eq(users.id, id)))[0]!;
    expect((await row()).adultConfirmedAt).not.toBeNull();
    // Agreeing to be recorded does not agree to being read.
    expect(await onboard(token)).toMatchObject({ onboarded: true, graderReview: false });

    const set = (graderReview: boolean) => request(app).patch("/api/me").set("Authorization", `Bearer ${token}`).send({ graderReview });
    expect((await set(true)).body.user.graderReview).toBe(true);
    expect((await row()).graderReviewAt).not.toBeNull();
    expect((await set(false)).body.user.graderReview).toBe(false);
    expect((await row()).graderReviewAt).toBeNull();
  });

  it("refuses to record before consent", async () => {
    const { token } = await register();
    const res = await postTake(token, lessonIds[0]!);
    expect(res.status).toBe(403);
  });

  it("grades a take: 3 bands, one action item, delivery stats, XP, streak, events; no numeric score", async () => {
    const { token, id } = await register();
    await onboard(token);
    const res = await postTake(token, lessonIds[0]!);
    expect(res.status).toBe(201);
    expect(res.body.status).toBe("graded");

    const take = res.body.take;
    for (const band of [take.contentBand, take.structureBand, take.deliveryBand]) {
      expect(["needs_work", "solid", "strong"]).toContain(band);
    }
    expect(typeof take.actionItem).toBe("string");
    expect(take.actionItem.length).toBeGreaterThan(10);
    expect(take.durationSec).toBe(30);
    expect(take.wpm).toBeGreaterThan(100);
    expect(take.fillers).toBe(0);
    expect(take.pauses).toBe(0);
    expect(take.hasAudio).toBe(true);
    // Database timestamps are UTC regardless of the server's own time zone.
    expect(Math.abs(Date.parse(take.createdAt) - Date.now())).toBeLessThan(60_000);
    expect(JSON.stringify(res.body)).not.toMatch(/"(score|rating|points|overall)"/i);

    expect(res.body.xpAwarded).toBe(10);
    expect(res.body.progress).toMatchObject({ xp: 10, streak: 1, longestStreak: 1 });
    expect(res.body.askSurvey).toBe(false);

    const logged = await getDb().select().from(events).where(eq(events.userId, id));
    expect(logged.map((e) => e.type).sort()).toEqual(["grade", "record"]);

    const pathRes = await request(app).get("/api/path").set("Authorization", `Bearer ${token}`);
    expect(pathRes.body.today.repDone).toBe(true);
    expect(pathRes.body.units[0].lessons[0].status).toBe("done");
    // One new lesson per day: the second lesson stays locked today.
    expect(pathRes.body.units[0].lessons[1].status).toBe("locked");
  });

  it("measures delivery from timestamps: fillers and pauses over 2 seconds", async () => {
    const { token } = await register();
    await onboard(token);
    const words = wordsFromText(`um ${GOOD_ANSWER} you know, basically`, 30_000);
    // Open a 3-second gap after the 10th word by shifting everything after it.
    const shifted = words.map((w, i) => (i > 10 ? { ...w, startMs: w.startMs + 3_000, endMs: w.endMs + 3_000 } : w));
    const res = await postTake(token, lessonIds[0]!, audio({ words: shifted, durationMs: 33_000 }));
    expect(res.status).toBe(201);
    expect(res.body.take.fillers).toBe(3);
    expect(res.body.take.pauses).toBe(1);
  });

  it("notices humming: a note with its place, and delivery Solid at most", async () => {
    const { token } = await register();
    await onboard(token);
    const hum = await postTake(token, lessonIds[0]!, audio({ transcript: GOOD_ANSWER, durationMs: 30_000, wordless: { startMs: 2_130, ms: 2_050 } }));
    expect(hum.body.take).toMatchObject({ deliveryBand: "solid", wordless: { atSec: 2, seconds: 2 } });
    const um = await postTake(token, lessonIds[0]!, audio({ transcript: GOOD_ANSWER, durationMs: 30_000, wordless: { startMs: 2_130, ms: 700 } }));
    expect(um.body.take).toMatchObject({ deliveryBand: "strong", wordless: null });
  });

  it("gives each rep a name and its newest answer, and remembers that the tour was seen", async () => {
    const { token } = await register();
    expect((await onboard(token)).tourSeen).toBe(false);
    const auth = { Authorization: `Bearer ${token}` };
    const first = async () => (await request(app).get("/api/path").set(auth)).body.units[0].lessons;
    expect((await first())[3]).toMatchObject({ name: "Match the company", status: "locked", latestTake: null });
    await postTake(token, lessonIds[0]!);
    const newest = (await postTake(token, lessonIds[0]!)).body.take;
    expect((await first())[0].latestTake).toMatchObject({ id: newest.id, hasAudio: true, contentBand: newest.contentBand });
    const history = await request(app).get("/api/takes").set(auth);
    expect(history.body.takes[0].name).toBe("Three-sentence introduction");
    await request(app).delete(`/api/takes/${newest.id}`).set(auth);
    expect((await first())[0].latestTake.id).toBeLessThan(newest.id);
    const seen = await request(app).patch("/api/me").set(auth).send({ tourSeen: true });
    expect(seen.body.user.tourSeen).toBe(true);
  });

  it("returns retry, not a grade, for noisy, silent, short or non-English audio", async () => {
    const { token, id } = await register();
    await onboard(token);
    const noisyWords = wordsFromText(GOOD_ANSWER, 30_000).map((w) => ({ ...w, confidence: 0.2 }));
    const cases: Array<[Buffer, string]> = [
      [audio({ words: noisyWords, durationMs: 30_000 }), "noisy"],
      [audio({ words: [], transcript: "", durationMs: 20_000 }), "silent"],
      [audio({ transcript: "hello there", durationMs: 3_000 }), "too_short"],
      [audio({ transcript: GOOD_ANSWER, durationMs: 30_000, language: "hi" }), "non_english"],
    ];
    for (const [body, reason] of cases) {
      const res = await postTake(token, lessonIds[0]!, body);
      expect(res.status).toBe(200);
      expect(res.body.status).toBe("retry");
      expect(res.body.reason).toBe(reason);
      expect(res.body.message.length).toBeGreaterThan(10);
      expect(res.body).not.toHaveProperty("take");
    }
    const rows = await getDb().select().from(takes).where(eq(takes.userId, id));
    expect(rows.every((t) => t.status === "retry" && t.contentBand === null && t.audioKey === null && t.xpAwarded === 0)).toBe(true);
    // Such a recording is not in History, so nothing the user said may stay.
    expect(rows.every((t) => t.transcript === "")).toBe(true);
    const [prog] = await getDb().select().from(progress).where(eq(progress.userId, id));
    expect(prog?.xp ?? 0).toBe(0);
    expect(await fs.readdir(audioDir).then((d) => d.includes(`u${id}`))).toBe(false);
  });

  it("locks future lessons, allows retakes, and unlocks one new lesson the next day", async () => {
    const { token, id } = await register();
    await onboard(token);
    const db = getDb();

    expect((await postTake(token, lessonIds[1]!)).status).toBe(403);

    const day1 = new Date("2026-10-05T06:00:00Z");
    const submit = (lessonId: number, now: Date) =>
      submitAndGrade(db, { userId: id, lessonId, audio: goodAudio(), mimeType: "audio/webm" }, now);

    await submit(lessonIds[0]!, day1);
    await expect(submit(lessonIds[1]!, day1)).rejects.toMatchObject({ status: 403 });
    await submit(lessonIds[0]!, day1); // retake of a done lesson is allowed

    const day2 = new Date("2026-10-06T06:00:00Z");
    const view = await pathService.getPath(db, id, day2);
    expect(view.today).toMatchObject({ lessonId: lessonIds[1], repDone: false });
    const second = await submit(lessonIds[1]!, day2);
    expect(second.status).not.toBe("retry");
    if (second.status === "graded") {
      expect(second.progress).toMatchObject({ xp: 30, streak: 2, longestStreak: 2 });
    }
  });

  it("keeps the streak with the weekly freeze and resets it after a longer gap", async () => {
    const { token, id } = await register();
    await onboard(token);
    const db = getDb();
    const at = (day: string) => new Date(`${day}T06:00:00Z`);
    const submit = async (lessonId: number, day: string) => {
      const r = await submitAndGrade(db, { userId: id, lessonId, audio: goodAudio(), mimeType: "audio/webm" }, at(day));
      if (r.status === "retry") throw new Error("expected a counted rep");
      return r.progress;
    };
    expect(await submit(lessonIds[0]!, "2026-10-05")).toMatchObject({ streak: 1 });
    expect(await submit(lessonIds[1]!, "2026-10-07")).toMatchObject({ streak: 2, freezesRemaining: 0 });
    expect(await submit(lessonIds[2]!, "2026-10-10")).toMatchObject({ streak: 1, longestStreak: 2 });
    const view = await pathService.getPath(db, id, at("2026-10-13"));
    expect(view.progress.streak).toBe(0);
  });

  it("serves replay: first and latest take on a unit, with audio only for the owner", async () => {
    const owner = await register();
    await onboard(owner.token);
    const other = await register("ravi@example.com");
    await onboard(other.token);
    const auth = { Authorization: `Bearer ${owner.token}` };

    const empty = await request(app).get(`/api/units/${unitIds[0]}/replay`).set(auth);
    expect(empty.body).toEqual({ first: null, latest: null });

    const first = await postTake(owner.token, lessonIds[0]!);
    const one = await request(app).get(`/api/units/${unitIds[0]}/replay`).set(auth);
    expect(one.body.first.id).toBe(first.body.take.id);
    expect(one.body.latest).toBeNull();

    const latest = await postTake(owner.token, lessonIds[0]!);
    const both = await request(app).get(`/api/units/${unitIds[0]}/replay`).set(auth);
    expect(both.body.first.id).toBe(first.body.take.id);
    expect(both.body.latest.id).toBe(latest.body.take.id);

    const audioRes = await request(app).get(`/api/takes/${first.body.take.id}/audio`).set(auth);
    expect(audioRes.status).toBe(200);
    expect(audioRes.headers["content-type"]).toMatch(/audio\/webm/);
    expect(audioRes.headers["cache-control"]).toMatch(/no-store/);

    const stolen = await request(app).get(`/api/takes/${first.body.take.id}/audio`).set("Authorization", `Bearer ${other.token}`);
    expect(stolen.status).toBe(404);
    const peek = await request(app).get(`/api/takes/${first.body.take.id}`).set("Authorization", `Bearer ${other.token}`);
    expect(peek.status).toBe(404);
  });

  it("logs app_open and replay events and the grade-trust survey answer", async () => {
    const { token, id } = await register();
    await onboard(token);
    const auth = { Authorization: `Bearer ${token}` };
    await request(app).post("/api/events").set(auth).send({ type: "app_open" }).expect(204);
    await request(app).post("/api/events").set(auth).send({ type: "replay", meta: { unitId: unitIds[0] } }).expect(204);
    const take = await postTake(token, lessonIds[0]!);
    await request(app).post("/api/survey").set(auth).send({ takeId: take.body.take.id, answer: "agree" }).expect(204);
    await request(app).post("/api/survey").set(auth).send({ takeId: 999_999, answer: "agree" }).expect(404);

    const logged = await getDb().select().from(events).where(eq(events.userId, id));
    expect(logged.map((e) => e.type).sort()).toEqual(["app_open", "grade", "record", "replay", "survey_answer"]);
    const today = localDateStr("Asia/Kolkata");
    expect(logged.every((e) => e.date === today)).toBe(true);
    const survey = logged.find((e) => e.type === "survey_answer")!;
    expect(survey.meta).toMatchObject({ question: "grade_felt_fair", answer: "agree" });
  });

  it("asks the survey after the 3rd graded rep and not again within 7 days of an answer", async () => {
    const { token, id } = await register();
    await onboard(token);
    const first = await postTake(token, lessonIds[0]!);
    const second = await postTake(token, lessonIds[0]!);
    const third = await postTake(token, lessonIds[0]!);
    expect([first.body.askSurvey, second.body.askSurvey, third.body.askSurvey]).toEqual([false, false, true]);
    await request(app)
      .post("/api/survey")
      .set("Authorization", `Bearer ${token}`)
      .send({ takeId: third.body.take.id, answer: "neutral" })
      .expect(204);
    const fourth = await postTake(token, lessonIds[0]!);
    expect(fourth.body.askSurvey).toBe(false);

    // Move the answer 7 days back: the survey is due again.
    await getDb()
      .update(events)
      .set({ date: addDaysStr(localDateStr("Asia/Kolkata"), -7) })
      .where(eq(events.userId, id));
    const fifth = await postTake(token, lessonIds[0]!);
    expect(fifth.body.askSurvey).toBe(true);
  });

  it("deletes raw audio after 30 days and keeps the transcript and stats", async () => {
    const { token, id } = await register();
    await onboard(token);
    const res = await postTake(token, lessonIds[0]!);
    const takeId = res.body.take.id as number;
    const db = getDb();

    expect((await deleteExpiredAudio(db)).deleted).toBe(0);
    expect((await deleteExpiredAudio(db, new Date(Date.now() + 29 * 86_400_000))).deleted).toBe(0);
    expect((await deleteExpiredAudio(db, new Date(Date.now() + 31 * 86_400_000))).deleted).toBe(1);

    const [row] = await db.select().from(takes).where(eq(takes.id, takeId));
    expect(row!.audioKey).toBeNull();
    expect(row!.audioDeletedAt).toBeTruthy();
    expect(row!.transcript.length).toBeGreaterThan(50);
    expect(row!.wpm).toBeGreaterThan(0);
    expect(row!.contentBand).toBeTruthy();
    expect(await fs.readdir(path.join(audioDir, `u${id}`))).toEqual([]);

    const audioRes = await request(app).get(`/api/takes/${takeId}/audio`).set("Authorization", `Bearer ${token}`);
    expect(audioRes.status).toBe(404);
    const view = await request(app).get(`/api/takes/${takeId}`).set("Authorization", `Bearer ${token}`);
    expect(view.body.take.hasAudio).toBe(false);
  });

  it("changes the password, signs out other sessions and keeps this one", async () => {
    const { token, refreshToken } = await register();
    const auth = { Authorization: `Bearer ${token}` };
    await request(app).post("/api/me/password").set(auth).send({ currentPassword: "nope-nope", newPassword: "new-horse-1" }).expect(403);
    const changed = await request(app).post("/api/me/password").set(auth).send({ currentPassword: "correct-horse", newPassword: "new-horse-1" });
    expect(changed.status).toBe(200);
    expect(changed.body.refreshToken).toBeTruthy();
    await request(app).post("/api/auth/refresh").send({ refreshToken }).expect(401);
    await request(app).post("/api/auth/refresh").send({ refreshToken: changed.body.refreshToken }).expect(200);
    await request(app).post("/api/auth/login").send({ email: "asha@example.com", password: "correct-horse" }).expect(401);
    await request(app).post("/api/auth/login").send({ email: "asha@example.com", password: "new-horse-1" }).expect(200);
  });

  it("rejects an unknown invite code at sign-up", async () => {
    const res = await request(app)
      .post("/api/auth/register")
      .send({ email: "x@example.com", password: "correct-horse", name: "X", inviteCode: "NOPE", adult: true });
    expect(res.status).toBe(400);
  });

  /** A grader that answers only when told to, and counts how many requests run at the same time. */
  function slowGrader(neurons?: number) {
    const state = { calls: 0, running: 0, most: 0, finish: () => {}, provider: null as unknown as ChatJSONProvider };
    const gate = new Promise<void>((resolve) => (state.finish = resolve));
    state.provider = {
      name: "cloudflare",
      modelVersion: "slow",
      async completeJSON() {
        state.calls++;
        state.most = Math.max(state.most, ++state.running);
        await gate;
        state.running--;
        return {
          json: { contentBand: "strong", structureBand: "solid", actionItem: "Say which year you are in when you open." },
          usage: { promptTokens: 1129, completionTokens: 2482, costUsd: null, neurons },
          model: "cloudflare:slow",
        };
      },
    };
    return state;
  }

  it("shows delivery at once and has the grade ready when the user comes back, with what it used", async () => {
    const { token } = await register();
    await onboard(token);
    const auth = { Authorization: `Bearer ${token}` };
    const grader = slowGrader(78);
    setLLMProvider(grader.provider);
    const res = await postRaw(token, lessonIds[0]!); // answered while the grader is still thinking
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: "held", xpAwarded: 10, progress: { streak: 1 }, take: { status: "pending", gradeSoon: true, contentBand: null } });
    expect(["needs_work", "solid", "strong"]).toContain(res.body.take.deliveryBand);
    const id = res.body.take.id;
    expect((await request(app).get("/api/path").set(auth)).body.heldTakes[0]).toMatchObject({ status: "pending", soon: true });
    grader.finish();
    await backgroundGradingDone();
    expect((await request(app).get("/api/path").set(auth)).body.heldTakes[0]).toMatchObject({ takeId: id, status: "graded", soon: false });
    expect((await request(app).get(`/api/takes/${id}`).set(auth)).body.take).toMatchObject({ status: "graded", contentBand: "strong", structureBand: "solid", gradeSoon: false });
    const [row] = await getDb().select().from(takes).where(eq(takes.id, id));
    expect(row).toMatchObject({ llmModel: "cloudflare:slow", llmPromptTokens: 1129, llmCompletionTokens: 2482, llmNeurons: 78, gradingStartedAt: null });
    expect(row!.llmMs).toBeGreaterThanOrEqual(0);
  });

  it("never runs two grading requests for one rep", async () => {
    const { token } = await register();
    await onboard(token);
    const db = getDb();
    const grader = slowGrader();
    setLLMProvider(grader.provider);
    const id = (await postRaw(token, lessonIds[0]!, goodAudio(), "recording-0002")).body.take.id;
    await vi.waitFor(() => expect(grader.calls).toBe(1));
    // Sent again, the job runs, and two more ask directly: all while the first request is out.
    await postRaw(token, lessonIds[0]!, goodAudio(), "recording-0002");
    expect(await gradeHeldTakes(db)).toEqual({ graded: 0, remaining: 1 });
    expect(await Promise.all([gradeTake(db, id), gradeTake(db, id)])).toEqual(["skipped", "skipped"]);
    expect(grader.calls).toBe(1);
    grader.finish();
    await backgroundGradingDone();
    expect(await gradeTake(db, id)).toBe("skipped");
    expect(grader).toMatchObject({ calls: 1, most: 1 });
  });

  it("grades a rep whose server stopped half-way, but only once that request must be over", async () => {
    const { token } = await register();
    await onboard(token);
    const db = getDb();
    setLLMProvider(busyGrader);
    const id = (await postTake(token, lessonIds[0]!)).body.take.id;
    await db.update(takes).set({ gradingStartedAt: new Date() }).where(eq(takes.id, id)); // what a crash leaves
    setLLMProvider(null);
    const at = (ms: number) => () => new Date(Date.now() + ms);
    expect((await gradeHeldTakes(db, at(CLAIM_MS - 10_000))).graded).toBe(0);
    expect((await gradeHeldTakes(db, at(CLAIM_MS + 2_000))).graded).toBe(1);
  });

  it("throws the grade away when the user deleted the recording while it was being graded", async () => {
    const { token } = await register();
    await onboard(token);
    const grader = slowGrader();
    setLLMProvider(grader.provider);
    const id = (await postRaw(token, lessonIds[0]!)).body.take.id;
    await vi.waitFor(() => expect(grader.calls).toBe(1));
    await request(app).delete(`/api/takes/${id}`).set("Authorization", `Bearer ${token}`).expect(204);
    grader.finish();
    await backgroundGradingDone();
    const [row] = await getDb().select().from(takes).where(eq(takes.id, id));
    expect(row).toMatchObject({ transcript: "", contentBand: null, llmModel: null, llmNeurons: null });
  });

  it("holds the grade when no AI grader is free: the rep counts now, content follows later", async () => {
    const { token, id } = await register();
    await onboard(token);
    setLLMProvider(busyGrader);

    const res = await postTake(token, lessonIds[0]!);
    expect(res.status).toBe(201);
    expect(res.body.status).toBe("held");
    expect(res.body.take).toMatchObject({ status: "pending", contentBand: null, structureBand: null });
    expect(["needs_work", "solid", "strong"]).toContain(res.body.take.deliveryBand);
    expect(res.body.take.actionItem.length).toBeGreaterThan(15);
    expect(res.body.progress).toMatchObject({ xp: 10, streak: 1 });
    expect(res.body.askSurvey).toBe(false);

    const pathRes = await request(app).get("/api/path").set("Authorization", `Bearer ${token}`);
    expect(pathRes.body.today.repDone).toBe(true);
    expect(pathRes.body.units[0].lessons[0].status).toBe("done");
    expect(pathRes.body.units[0].gradedTakes).toBe(0);
    expect(pathRes.body.heldTakes).toEqual([
      { takeId: res.body.take.id, lessonId: lessonIds[0], date: res.body.take.date, status: "pending", soon: true },
    ]);
    // A held take cannot be rated yet.
    await request(app).post("/api/survey").set("Authorization", `Bearer ${token}`).send({ takeId: res.body.take.id, answer: "agree" }).expect(400);

    // Still busy: nothing changes and no attempt is used up.
    expect(await gradeHeldTakes(getDb())).toEqual({ graded: 0, remaining: 1 });
    const [stillHeld] = await getDb().select().from(takes).where(eq(takes.id, res.body.take.id));
    expect(stillHeld).toMatchObject({ status: "pending", gradeAttempts: 0 });

    // A grader is free again: the held take gets its full grade.
    setLLMProvider(null);
    expect(await gradeHeldTakes(getDb())).toEqual({ graded: 1, remaining: 0 });
    const view = await request(app).get(`/api/takes/${res.body.take.id}`).set("Authorization", `Bearer ${token}`);
    expect(view.body.take.status).toBe("graded");
    expect(["needs_work", "solid", "strong"]).toContain(view.body.take.contentBand);
    const after = await request(app).get("/api/path").set("Authorization", `Bearer ${token}`);
    expect(after.body.heldTakes[0].status).toBe("graded");
    expect(after.body.progress.xp).toBe(10);

    const logged = await getDb().select().from(events).where(eq(events.userId, id));
    expect(logged.map((e) => e.type).sort()).toEqual(["grade", "grade_held", "record"]);
    expect(logged.find((e) => e.type === "grade")!.meta).toMatchObject({ held: true });
  });

  it("spreads the tries at a held grade over two days, then says it has no grade", async () => {
    const { token } = await register();
    await onboard(token);
    let tries = 0;
    setLLMProvider({
      ...busyGrader,
      async completeJSON() {
        tries++;
        throw new LLMUnavailableError("failed", "every answer was unusable");
      },
    });
    const { body } = await postTake(token, lessonIds[0]!);
    expect(tries).toBe(1);
    const after = (minutes: number) => gradeHeldTakes(getDb(), () => new Date(Date.now() + minutes * 60_000));
    await after(1); // too soon for the second try
    expect(tries).toBe(1);
    for (const minutes of [11, 12, 61, 6 * 60 + 1, 24 * 60 + 1]) await after(minutes);
    expect(tries).toBe(5);
    const view = async () => (await request(app).get(`/api/takes/${body.take.id}`).set("Authorization", `Bearer ${token}`)).body.take;
    expect((await view()).status).toBe("pending");
    expect(await after(48 * 60 + 1)).toEqual({ graded: 0, remaining: 0 });
    expect(await view()).toMatchObject({ status: "ungraded", contentBand: null });
    const home = await request(app).get("/api/path").set("Authorization", `Bearer ${token}`);
    expect(home.body.heldTakes[0].status).toBe("ungraded");
    expect(home.body.progress.xp).toBe(10);
    await after(72 * 60);
    expect(tries).toBe(6);
  });

  it("counts a rep sent late for the day it was spoken, once a day for the streak", async () => {
    const { token, id } = await register();
    await onboard(token);
    const db = getDb();
    const DAY = 86_400;
    const submit = (lesson: number, at: string, ageSeconds?: number) =>
      submitAndGrade(db, { userId: id, lessonId: lessonIds[lesson]!, audio: goodAudio(), mimeType: "audio/webm", ageSeconds }, new Date(at));
    const dates = async () => (await db.select({ date: takes.date }).from(takes).where(eq(takes.userId, id)).orderBy(takes.id)).map((t) => t.date);

    await submit(0, "2026-10-05T06:00:00Z");
    // 7 October first, then the rep of the 6th that had no connection, sent twice over.
    await submit(1, "2026-10-07T06:00:00Z");
    const late = await submit(1, "2026-10-07T06:05:00Z", DAY);
    await submit(1, "2026-10-07T06:06:00Z", DAY);
    expect(await dates()).toEqual(["2026-10-05", "2026-10-07", "2026-10-06", "2026-10-06"]);
    // Three days in a row, and the freeze the gap had used is back.
    expect(late.status !== "retry" && late.progress).toMatchObject({ streak: 3, longestStreak: 3, freezesRemaining: 1 });
    // Lesson 2 was done on the 6th, so the next one is open on the 7th.
    expect((await pathService.getPath(db, id, new Date("2026-10-07T07:00:00Z"))).today.lessonId).toBe(lessonIds[2]);

    // Older than 3 days, or not a real age: counts for the day it arrives.
    await submit(2, "2026-10-07T08:00:00Z", 3 * DAY + 60);
    await submit(2, "2026-10-07T08:01:00Z", -DAY);
    expect((await dates()).slice(4)).toEqual(["2026-10-07", "2026-10-07"]);
  });

  it("reads the age of a recording from the upload", async () => {
    const { token } = await register();
    await onboard(token);
    const send = (age: string) =>
      postRaw(token, lessonIds[0]!).set("Recording-Age", age).then((r) => r.body.take.date as string);
    const today = localDateStr("Asia/Kolkata");
    expect(await send(String(86_400))).toBe(addDaysStr(today, -1));
    expect(await send("tomorrow")).toBe(today);
  });

  it("grades an answer whose words could not be timed, with pace and pauses not measured", async () => {
    const { token } = await register();
    await onboard(token);
    const res = await postTake(token, lessonIds[0]!, Buffer.from(JSON.stringify({ mockAsr: { hasRealTimestamps: false } })));
    expect(res.body.status).toBe("graded");
    expect(res.body.take).toMatchObject({ wpm: null, pauses: null, deliveryBand: null, fillers: 0 });
    expect(res.body.take.contentBand).toBeTruthy();
    const home = await request(app).get("/api/path").set("Authorization", `Bearer ${token}`);
    expect(home.body.units[0].lessons[0].latest).toMatchObject({ deliveryBand: null });
  });

  it("treats the same recording sent twice as one take", async () => {
    const { token, id } = await register();
    await onboard(token);
    const key = "rec-0123456789abcdef";
    const [a, b] = await Promise.all([postTake(token, lessonIds[0]!, goodAudio(), key), postTake(token, lessonIds[0]!, goodAudio(), key)]);
    const c = await postTake(token, lessonIds[0]!, goodAudio(), key);
    expect([a.status, b.status, c.status]).toEqual([201, 201, 201]);
    expect(new Set([a.body.take.id, b.body.take.id, c.body.take.id]).size).toBe(1);
    expect(await getDb().select().from(takes).where(eq(takes.userId, id))).toHaveLength(1);
    const [prog] = await getDb().select().from(progress).where(eq(progress.userId, id));
    expect(prog!.xp).toBe(10);
    // A new recording gets a new key and a new take.
    const d = await postTake(token, lessonIds[0]!, goodAudio(), "rec-another-recording");
    expect(d.body.take.id).not.toBe(a.body.take.id);
  });

  it("gives the user the text of their own answer, after the rep and in the history", async () => {
    const { token } = await register();
    await onboard(token);
    const auth = { Authorization: `Bearer ${token}` };
    const res = await postTake(token, lessonIds[0]!);
    expect(res.body.take.transcript).toBe(GOOD_ANSWER);
    expect((await request(app).get(`/api/takes/${res.body.take.id}`).set(auth)).body.take.transcript).toBe(GOOD_ANSWER);
  });

  it("tells the phone whether a recording has arrived", async () => {
    const owner = await register();
    const other = await register("ravi@example.com");
    await onboard(owner.token);
    const key = "rec-closed-while-grading";
    const ask = async (token: string) =>
      (await request(app).get(`/api/takes/sent/${key}`).set("Authorization", `Bearer ${token}`).expect(200)).body;
    expect(await ask(owner.token)).toEqual({ state: "none" });

    // The grader is still busy with it: the phone was closed and opened again.
    const grader: { finish?: () => void } = {};
    const mock = new MockLLMProvider();
    setLLMProvider({
      name: "slow",
      modelVersion: "slow@1",
      completeJSON: async (req) => {
        await new Promise<void>((resolve) => (grader.finish = resolve));
        return mock.completeJSON(req);
      },
    });
    const sending = postTake(owner.token, lessonIds[0]!, goodAudio(), key).then((r) => r);
    await vi.waitFor(async () => expect(await ask(owner.token)).toEqual({ state: "grading" }));
    await vi.waitFor(() => expect(grader.finish).toBeDefined());
    grader.finish!();
    const sent = await sending;

    const done = await ask(owner.token);
    expect(done).toMatchObject({ state: "done", result: { status: "graded", take: { id: sent.body.take.id }, xpAwarded: 10 } });
    expect(await ask(other.token)).toEqual({ state: "none" });
  });

  it("stops at the daily maximum of recordings", async () => {
    const { token, id } = await register();
    await onboard(token);
    const today = localDateStr("Asia/Kolkata");
    await getDb()
      .insert(takes)
      .values(
        Array.from({ length: 15 }, () => ({
          userId: id,
          lessonId: lessonIds[0]!,
          unitId: unitIds[0]!,
          date: today,
          status: "retry" as const,
          retryReason: "too_short",
          transcript: "",
          durationSec: 2,
        })),
      );
    const res = await postTake(token, lessonIds[0]!);
    expect(res.status).toBe(429);
    expect(res.body.error.message).toMatch(/daily maximum/);
  });

  it("counts AI grader requests per quota and day, and stops at the limit", async () => {
    const store = new DbQuotaStore(getDb());
    expect(await store.tryTake("groq:m", 2, "2026-12-20")).toBe(true);
    expect(await store.tryTake("groq:m", 2, "2026-12-20")).toBe(true);
    expect(await store.tryTake("groq:m", 2, "2026-12-20")).toBe(false);
    expect(await store.tryTake("groq:m", 2, "2026-12-21")).toBe(true);
    expect(await store.tryTake("openrouter", 0, "2026-12-20")).toBe(true);
    await store.recordFailure("groq:m", "2026-12-20");
    const rows = await getDb().select().from(llmUsage).where(eq(llmUsage.quotaKey, "groq:m"));
    expect(rows.find((r) => r.day === "2026-12-20")).toMatchObject({ requests: 2, failures: 1 });
  });

  it("updates edited course text in place when the seed runs again", async () => {
    const db = getDb();
    await db.update(lessons).set({ promptTemplate: "An old prompt" }).where(eq(lessons.id, lessonIds[0]!));
    const result = await seedCourse1(db);
    expect(result).toMatchObject({ created: false, updated: 1, added: 0 });
    const [lesson] = await db.select().from(lessons).where(eq(lessons.id, lessonIds[0]!));
    expect(lesson!.promptTemplate).not.toBe("An old prompt");
    expect((await seedCourse1(db)).updated).toBe(0);
  });

  it("tells the operator once when a grade waits too long, again after 6 hours, and when it is over", async () => {
    const { token } = await register();
    await onboard(token);
    setLLMProvider(busyGrader);
    const take = (await postTake(token, lessonIds[0]!)).body.take;
    expect(take.status).toBe("pending");
    const sent: string[] = [];
    let down = true;
    const alert = new OpsAlerts(getDb(), async (text) => {
      if (down) throw new Error("no connection");
      sent.push(text);
    }, 90);
    const at = (minutes: number) => new Date(Date.now() + minutes * 60_000);
    await alert.check(at(60));
    expect(sent).toHaveLength(0);
    await expect(alert.check(at(95))).rejects.toThrow("no connection");
    down = false;
    await alert.check(at(100)); // the message that failed is not lost
    await alert.check(at(110));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatch(/^Kairos: 1 rep waited over 90 minutes for a grade, the oldest for (99|100) minutes/);
    expect(sent[0]).not.toMatch(/asha/i);
    await alert.check(at(100 + 6 * 60));
    expect(sent).toHaveLength(2);
    await getDb().update(takes).set({ status: "graded" }).where(eq(takes.id, take.id));
    await alert.check(at(500));
    await alert.check(at(510));
    expect(sent.slice(2)).toEqual(["Kairos: no grades are waiting too long any more."]);
  });

  it("tells the operator once that the free allowance is used up, and does not call that a failure", async () => {
    const { token } = await register();
    await onboard(token);
    setLLMProvider(busyGrader);
    await postTake(token, lessonIds[0]!);
    await postTake(token, lessonIds[0]!);
    const start = Date.now();
    const at = (minutes: number) => new Date(start + minutes * 60_000);
    const reset = start + 300 * 60_000;
    let resetAt: number | null = reset;
    const sent: string[] = [];
    const alerts = new OpsAlerts(getDb(), async (text) => void sent.push(text), 90, () => resetAt);
    await alerts.check(at(5));
    await alerts.check(at(100));
    await alerts.check(at(290));
    const time = new Date(reset + 330 * 60_000).toISOString().slice(11, 16); // India's clock
    const [h, m] = time.split(":").map(Number) as [number, number];
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain("2 reps waiting for a grade");
    expect(sent[0]).toContain(`${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"} IST`);
    resetAt = null;
    await alerts.check(at(320)); // being worked off
    expect(sent).toHaveLength(1);
    await alerts.check(at(395)); // still there 90 minutes after the reset: now it is a failure
    expect(sent[1]).toMatch(/2 reps waited over 90 minutes for a grade/);
  });

  it("keeps a recording that speech-to-text cannot handle, counts the rep, and gives the feedback later", async () => {
    const { token } = await register();
    await onboard(token);
    const auth = { Authorization: `Bearer ${token}` };
    const db = getDb();
    const mock = new MockASRProvider();
    let down = true;
    setASRProvider({
      name: "flaky",
      modelVersion: "flaky@1",
      transcribe: async (body, mime) => {
        if (down) throw new Error("AssemblyAI POST transcript answered HTTP 402");
        return mock.transcribe(body, mime);
      },
    });
    try {
      const res = await postTake(token, lessonIds[0]!, goodAudio(), "recording-0001");
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ status: "held", xpAwarded: 10, progress: { streak: 1, xp: 10 }, take: { status: "pending", transcribed: false, hasAudio: true, deliveryBand: null } });
      // Sent again: the same rep, counted once.
      const again = await postTake(token, lessonIds[0]!, goodAudio(), "recording-0001");
      expect(again.body.take.id).toBe(res.body.take.id);
      expect(again.body.progress.xp).toBe(10);
      const noise = await postTake(token, lessonIds[0]!, audio({ transcript: "hello there", durationMs: 3_000 }));
      expect(noise.body.status).toBe("held");

      // A rep with no text must never reach the grader.
      expect(await gradeHeldTakes(db)).toEqual({ graded: 0, remaining: 0 });
      const at = (minutes: number) => () => new Date(Date.now() + minutes * 60_000);
      expect(await transcribeHeldTakes(db, at(0))).toEqual({ transcribed: 0, remaining: 2 });
      const sent: string[] = [];
      await new OpsAlerts(db, async (text) => void sent.push(text), 90).check(at(95)());
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatch(/2 reps waited over 90 minutes for speech-to-text/);

      down = false;
      expect(await transcribeHeldTakes(db, at(5))).toEqual({ transcribed: 0, remaining: 2 }); // waits 10 minutes between tries
      expect(await transcribeHeldTakes(db, at(11))).toEqual({ transcribed: 1, remaining: 0 });
      expect((await gradeHeldTakes(db)).graded).toBe(1);
      const list = (await request(app).get("/api/takes").set(auth)).body.takes;
      const good = list.find((t: { id: number }) => t.id === res.body.take.id);
      expect(good).toMatchObject({ status: "graded", transcribed: true });
      expect(good.contentBand).not.toBeNull();
      expect(good.deliveryBand).not.toBeNull();
      expect(good.transcript).toContain("computer science student");
      // Too short to grade: explained, still counted, nobody is asked to record again.
      const short = list.find((t: { id: number }) => t.id === noise.body.take.id);
      expect(short).toMatchObject({ status: "ungraded", contentBand: null });
      expect(short.actionItem).toMatch(/Your rep still counts/);
      const [prog] = await db.select().from(progress);
      expect(prog!.xp).toBe(20);
    } finally {
      setASRProvider(null);
    }
  });

  it("leaves a recording alone once the user deleted it, and gives up when the audio is gone", async () => {
    const { token } = await register();
    await onboard(token);
    const db = getDb();
    setASRProvider({ name: "down", modelVersion: "down@1", transcribe: async () => Promise.reject(new Error("no credit")) });
    try {
      const deleted = (await postTake(token, lessonIds[0]!)).body.take.id;
      const lost = (await postTake(token, lessonIds[0]!)).body.take.id;
      await request(app).delete(`/api/takes/${deleted}`).set("Authorization", `Bearer ${token}`);
      await db.update(takes).set({ audioKey: null }).where(eq(takes.id, lost));
      expect(await transcribeHeldTakes(db)).toEqual({ transcribed: 0, remaining: 0 });
      const [row] = await db.select().from(takes).where(eq(takes.id, lost));
      expect(row!.actionItem).toMatch(/your rep still counts/);
    } finally {
      setASRProvider(null);
    }
  });

  it("asks again until AssemblyAI confirms a deletion, and tells the operator after 24 hours", async () => {
    const db = getDb();
    await db.delete(sttDeletions);
    const log = dbDeletionLog(db);
    await log.created("t-1");
    await log.created("t-2");
    await log.deleted("t-2");
    const at = (hours: number) => new Date(Date.now() + hours * 3_600_000);
    const asked: string[] = [];
    const refuse = async (id: string) => (asked.push(id), false);
    await retryDeletions(db, refuse, at(0)); // too fresh
    expect(asked).toEqual([]);
    await retryDeletions(db, refuse, at(1));
    expect(asked).toEqual(["t-1"]);
    const sent: string[] = [];
    const alerts = new OpsAlerts(db, async (text) => void sent.push(text), 90);
    await alerts.check(at(23));
    expect(sent).toEqual([]);
    await alerts.check(at(25));
    await alerts.check(at(26));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatch(/has not confirmed deleting 1 transcript after 24 hours/);
    await retryDeletions(db, async (id) => (await log.deleted(id), true), at(27));
    await alerts.check(at(28));
    expect(sent[1]).toMatch(/confirmed every late deletion/);
  });

  it("lists past reps newest first, in pages, and only the user's own", async () => {
    const { token, id } = await register();
    await onboard(token);
    const other = await register("ravi@example.com");
    await onboard(other.token);
    const auth = { Authorization: `Bearer ${token}` };
    const get = (query = "") => request(app).get(`/api/takes${query}`).set(auth);
    expect((await get()).body).toEqual({ takes: [], nextBefore: null });

    await postTake(token, lessonIds[0]!);
    await postTake(token, lessonIds[0]!, audio({ transcript: "hello there", durationMs: 3_000 })); // a retry never shows
    await postTake(token, lessonIds[0]!);
    setLLMProvider(busyGrader);
    await postTake(token, lessonIds[0]!);
    await postTake(other.token, lessonIds[0]!);

    const first = await get("?limit=2");
    expect(first.body.takes).toHaveLength(2);
    expect(first.body.takes[0]).toMatchObject({ status: "pending", contentBand: null });
    expect(first.body.takes[0].prompt.length).toBeGreaterThan(10);
    expect(first.body.takes[0].unitSkill.length).toBeGreaterThan(2);
    expect(first.body.nextBefore).toBe(first.body.takes[1].id);
    const second = await get(`?limit=2&before=${first.body.nextBefore}`);
    expect(second.body.takes).toHaveLength(1);
    expect(second.body.nextBefore).toBeNull();
    expect(second.body.takes[0].id).toBeLessThan(first.body.takes[1].id);
    const own = await getDb().select({ id: takes.id }).from(takes).where(eq(takes.userId, id));
    const ids = own.map((t) => t.id);
    expect([...first.body.takes, ...second.body.takes].every((t: { id: number }) => ids.includes(t.id))).toBe(true);
    await request(app).get("/api/takes").expect(401);
  });

  it("sums up progress: practice days, reps and a band per skill, never a number", async () => {
    const { token, id } = await register();
    await onboard(token);
    const db = getDb();
    const none = await takeService.overview(db, id, new Date("2026-10-07T06:00:00Z"));
    expect(none).toMatchObject({ activeDates: [], today: "2026-10-07", totalReps: 0, skills: { gradedTakes: 0, content: { band: null } } });

    const submit = (lessonId: number, day: string) =>
      submitAndGrade(db, { userId: id, lessonId, audio: goodAudio(), mimeType: "audio/webm" }, new Date(`${day}T06:00:00Z`));
    await submit(lessonIds[0]!, "2026-05-01"); // more than 18 weeks before the last day
    await submit(lessonIds[0]!, "2026-10-05");
    await submit(lessonIds[0]!, "2026-10-05");
    await submit(lessonIds[1]!, "2026-10-07");
    const view = await takeService.overview(db, id, new Date("2026-10-07T06:00:00Z"));
    expect(view.activeDates).toEqual(["2026-10-05", "2026-10-07"]);
    expect(view.totalReps).toBe(4);
    expect(view.skills.gradedTakes).toBe(4);
    for (const skill of [view.skills.content, view.skills.structure, view.skills.delivery]) {
      expect(["needs_work", "solid", "strong"]).toContain(skill.band);
    }
    const res = await request(app).get("/api/progress").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.totalReps).toBe(4);
  });

  it("gives speech-to-text the user's names, and lets a recording out only after the newer consent", async () => {
    const heard: Array<TranscribeOptions | undefined> = [];
    const mock = new MockASRProvider();
    setASRProvider({
      name: "spy",
      modelVersion: "spy@1",
      transcribe: (body, mime, options) => {
        heard.push(options);
        return mock.transcribe(body, mime);
      },
    });
    try {
      const { token } = await register();
      expect((await onboard(token)).consentVersion).toBe(1);
      const patch = (body: Record<string, unknown>) => request(app).patch("/api/me").set("Authorization", `Bearer ${token}`).send(body);
      const saved = await patch({ speechNames: [" Anurag University ", "Arcanis"] });
      expect(saved.body.user.speechNames).toEqual(["Anurag University", "Arcanis"]);
      expect((await patch({ speechNames: ["one two three four five six seven"] })).status).toBe(400);
      expect((await patch({ consent: true, consentVersion: 4 })).status).toBe(400);

      await postTake(token, lessonIds[0]!);
      expect(heard[0]).toEqual({ terms: ["Asha", "Anurag University", "Arcanis"], cloudAllowed: false });
      expect((await patch({ consent: true, consentVersion: 2 })).body.user.consentVersion).toBe(2);
      await postTake(token, lessonIds[0]!);
      expect(heard[1]!.cloudAllowed).toBe(true);
      // An older app agreeing to the older text does not undo it.
      expect((await patch({ consent: true })).body.user.consentVersion).toBe(2);
    } finally {
      setASRProvider(null);
    }
  });

  it("deletes one recording: audio, text, stats and grade go; the day, streak and XP stay", async () => {
    const { token, id } = await register();
    await onboard(token);
    const auth = { Authorization: `Bearer ${token}` };
    const keep = (await postTake(token, lessonIds[0]!)).body.take.id as number;
    const gone = (await postTake(token, lessonIds[0]!, goodAudio(), "rep-to-delete")).body.take.id as number;
    const db = getDb();
    const before = (await request(app).get("/api/path").set(auth)).body;
    expect(await fs.readdir(path.join(audioDir, `u${id}`))).toHaveLength(2);

    await request(app).delete(`/api/takes/${gone}`).set(auth).expect(204);

    expect(await fs.readdir(path.join(audioDir, `u${id}`))).toHaveLength(1);
    const [row] = await db.select().from(takes).where(eq(takes.id, gone));
    expect(row).toMatchObject({
      transcript: "",
      durationSec: 0,
      wpm: null,
      fillers: null,
      pauses: null,
      contentBand: null,
      structureBand: null,
      deliveryBand: null,
      actionItem: null,
      audioKey: null,
      gradeMs: null,
      date: localDateStr("Asia/Kolkata"),
    });
    expect(row!.deletedAt).toBeTruthy();
    const grades = await db.select().from(events).where(eq(events.takeId, gone));
    expect(grades.map((e) => [e.type, e.meta])).toEqual([["grade", null]]);

    // It is gone everywhere the user could meet it, and deleting it again finds nothing.
    await request(app).get(`/api/takes/${gone}`).set(auth).expect(404);
    await request(app).get(`/api/takes/${gone}/audio`).set(auth).expect(404);
    await request(app).delete(`/api/takes/${gone}`).set(auth).expect(404);
    await request(app).post("/api/survey").set(auth).send({ takeId: gone, answer: "agree" }).expect(404);
    const history = (await request(app).get("/api/takes").set(auth)).body.takes as Array<{ id: number }>;
    expect(history.map((t) => t.id)).toEqual([keep]);
    const replay = (await request(app).get(`/api/units/${unitIds[0]}/replay`).set(auth)).body;
    expect(replay.first.id).toBe(keep);
    expect(replay.latest).toBeNull();

    // A copy left on a device cannot bring it back.
    expect((await request(app).get("/api/takes/sent/rep-to-delete").set(auth)).body).toEqual({ state: "deleted" });
    expect((await postTake(token, lessonIds[0]!, goodAudio(), "rep-to-delete")).status).toBe(404);
    expect(await db.select().from(takes).where(eq(takes.userId, id))).toHaveLength(2);

    // Even with every recording deleted, the day still counts.
    await request(app).delete(`/api/takes/${keep}`).set(auth).expect(204);
    const after = (await request(app).get("/api/path").set(auth)).body;
    expect(after.progress).toEqual(before.progress);
    expect(after.today).toEqual(before.today);
    expect(after.units[0].lessons[0]).toMatchObject({ status: "done", latest: null });
    expect(after.units[0].gradedTakes).toBe(0);
    const overview = (await request(app).get("/api/progress").set(auth)).body;
    expect(overview.activeDates).toEqual([localDateStr("Asia/Kolkata")]);
    expect(overview.skills.content.band).toBeNull();
    // The next rep works the streak out again from the rows: the deleted day must still be in it.
    const next = await postTake(token, lessonIds[0]!);
    expect(next.body.progress).toMatchObject({ xp: before.progress.xp + 10, streak: 1 });
  });

  it("lets nobody delete another user's recording", async () => {
    const owner = await register();
    await onboard(owner.token);
    const other = await register("ravi@example.com");
    await onboard(other.token);
    const takeId = (await postTake(owner.token, lessonIds[0]!)).body.take.id as number;
    const db = getDb();
    const [before] = await db.select().from(takes).where(eq(takes.id, takeId));

    // The same answer as for a recording that does not exist, so ids cannot be probed.
    const theirs = await request(app).delete(`/api/takes/${takeId}`).set("Authorization", `Bearer ${other.token}`);
    const missing = await request(app).delete("/api/takes/999999999").set("Authorization", `Bearer ${other.token}`);
    expect(theirs.status).toBe(404);
    expect(theirs.body).toEqual(missing.body);
    await request(app).delete(`/api/takes/${takeId}`).expect(401);
    await request(app).delete("/api/takes/abc").set("Authorization", `Bearer ${owner.token}`).expect(400);

    const [after] = await db.select().from(takes).where(eq(takes.id, takeId));
    expect(after).toEqual(before);
    expect(await fs.readdir(path.join(audioDir, `u${owner.id}`))).toHaveLength(1);
    await request(app).get(`/api/takes/${takeId}/audio`).set("Authorization", `Bearer ${owner.token}`).expect(200);
  });

  it("still deletes an answer's text and grade after its audio is gone", async () => {
    const { token } = await register();
    await onboard(token);
    const auth = { Authorization: `Bearer ${token}` };
    const takeId = (await postTake(token, lessonIds[0]!)).body.take.id as number;
    expect((await deleteExpiredAudio(getDb(), new Date(Date.now() + 31 * 86_400_000))).deleted).toBe(1);
    const history = async () => (await request(app).get("/api/takes").set(auth)).body.takes;
    expect(await history()).toMatchObject([{ id: takeId, hasAudio: false }]);
    await request(app).delete(`/api/takes/${takeId}`).set(auth).expect(204);
    expect(await history()).toEqual([]);
    const [row] = await getDb().select().from(takes).where(eq(takes.id, takeId));
    expect(row).toMatchObject({ transcript: "", contentBand: null, structureBand: null, deliveryBand: null, actionItem: null, wpm: null });
  });

  it("never grades a held recording after it was deleted", async () => {
    const { token } = await register();
    await onboard(token);
    setLLMProvider(busyGrader);
    const takeId = (await postTake(token, lessonIds[0]!)).body.take.id as number;
    const auth = { Authorization: `Bearer ${token}` };
    await request(app).delete(`/api/takes/${takeId}`).set(auth).expect(204);
    setLLMProvider(null);
    expect(await gradeHeldTakes(getDb())).toEqual({ graded: 0, remaining: 0 });
    expect((await request(app).get("/api/path").set(auth)).body.heldTakes).toEqual([]);
  });

  it("deletes an account with its audio, takes, events and tokens", async () => {
    const { token, id } = await register();
    await onboard(token);
    await postTake(token, lessonIds[0]!);
    const auth = { Authorization: `Bearer ${token}` };

    await request(app).delete("/api/me").set(auth).send({ password: "wrong-password" }).expect(403);
    await request(app).delete("/api/me").set(auth).send({ password: "correct-horse" }).expect(204);

    const db = getDb();
    expect(await db.select().from(users).where(eq(users.id, id))).toHaveLength(0);
    expect(await db.select().from(takes).where(eq(takes.userId, id))).toHaveLength(0);
    expect(await db.select().from(events).where(eq(events.userId, id))).toHaveLength(0);
    expect(await db.select().from(progress).where(eq(progress.userId, id))).toHaveLength(0);
    expect(await db.select().from(refreshTokens).where(eq(refreshTokens.userId, id))).toHaveLength(0);
    expect(await fs.readdir(audioDir).then((d) => d.includes(`u${id}`))).toBe(false);
    await request(app).get("/api/me").set(auth).expect(401);

    // The metrics keep the rep dates, cohort and signup time, and nothing that names the person.
    const tombstones = await db.select().from(deletedAccounts);
    expect(tombstones).toHaveLength(1);
    expect(tombstones[0]).toMatchObject({ cohortGroup: "A", timezone: "Asia/Kolkata", repDates: [localDateStr("Asia/Kolkata")] });
    expect(JSON.stringify(tombstones[0])).not.toMatch(/asha|example\.com/i);
  });
});
