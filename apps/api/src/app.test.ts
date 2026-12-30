import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "./app";
import { signAccessToken } from "./lib/tokens";

// Routes that need no database: health, 404, auth guard, input validation.
describe("app", () => {
  const app = createApp();

  it("GET /health returns ok", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, sttQueue: 0 });
  });

  it("GET /api/config returns the public settings without signing in", async () => {
    const res = await request(app).get("/api/config");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ registrationMode: "open", supportContact: null, audioRetentionDays: 30, maxTakesPerDay: 15, latestAppVersion: null, latestAppSha256: null });
  });

  it("unknown routes return 404 JSON", async () => {
    const res = await request(app).get("/api/nope");
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("not_found");
  });

  it("rejects protected routes without a token", async () => {
    for (const [method, path] of [
      ["get", "/api/me"],
      ["get", "/api/path"],
      ["post", "/api/takes?lessonId=1"],
      ["get", "/api/takes/1/audio"],
      ["get", "/api/units/1/replay"],
      ["post", "/api/events"],
      ["post", "/api/survey"],
      ["post", "/api/me/password"],
      ["delete", "/api/me"],
    ] as const) {
      const res = await request(app)[method](path);
      expect(res.status, `${method} ${path}`).toBe(401);
      expect(res.body.error.code).toBe("unauthorized");
    }
  });

  it("rejects a forged or malformed token", async () => {
    const res = await request(app).get("/api/me").set("Authorization", "Bearer not.a.jwt");
    expect(res.status).toBe(401);
  });

  it("validates registration input", async () => {
    const res = await request(app).post("/api/auth/register").send({ email: "nope", password: "short", name: "" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("validation");
  });

  it("returns 400 for malformed JSON", async () => {
    const res = await request(app).post("/api/auth/login").set("Content-Type", "application/json").send("{oops");
    expect(res.status).toBe(400);
  });

  it("rejects a take with no audio body or a bad lesson id", async () => {
    const { token } = await signAccessToken(1);
    const auth = { Authorization: `Bearer ${token}` };
    const noBody = await request(app).post("/api/takes?lessonId=1").set(auth).set("Content-Type", "audio/webm");
    expect(noBody.status).toBe(400);
    const badLesson = await request(app)
      .post("/api/takes?lessonId=abc")
      .set(auth)
      .set("Content-Type", "audio/webm")
      .send(Buffer.from("x"));
    expect(badLesson.status).toBe(400);
  });

  it("rejects a malformed Idempotency-Key before doing any work", async () => {
    const { token } = await signAccessToken(1);
    const res = await request(app)
      .post("/api/takes?lessonId=1")
      .set("Authorization", `Bearer ${token}`)
      .set("Content-Type", "audio/webm")
      .set("Idempotency-Key", "bad key!")
      .send(Buffer.from("x"));
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/Idempotency-Key/);
  });

  it("validates a password change before touching the database", async () => {
    const { token } = await signAccessToken(1);
    const res = await request(app)
      .post("/api/me/password")
      .set("Authorization", `Bearer ${token}`)
      .send({ currentPassword: "x", newPassword: "short" });
    expect(res.status).toBe(400);
  });

  it("rejects audio over the size cap with 413", async () => {
    const { token } = await signAccessToken(1);
    const res = await request(app)
      .post("/api/takes?lessonId=1")
      .set("Authorization", `Bearer ${token}`)
      .set("Content-Type", "audio/webm")
      .send(Buffer.alloc(7 * 1024 * 1024));
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe("too_large");
  });

  it("validates onboarding and event input before touching the database", async () => {
    const { token } = await signAccessToken(1);
    const auth = { Authorization: `Bearer ${token}` };
    const badTime = await request(app).patch("/api/me").set(auth).send({ reminderTime: "25:00" });
    expect(badTime.status).toBe(400);
    const badZone = await request(app).patch("/api/me").set(auth).send({ timezone: "Mars/Olympus" });
    expect(badZone.status).toBe(400);
    const badEvent = await request(app).post("/api/events").set(auth).send({ type: "grade" });
    expect(badEvent.status).toBe(400);
    const badSurvey = await request(app).post("/api/survey").set(auth).send({ takeId: 1, answer: "7/10" });
    expect(badSurvey.status).toBe(400);
  });
});
