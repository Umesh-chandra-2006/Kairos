import express, { Router, type Request } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { getEnv, registrationMode } from "@kairos/config";
import { getDb } from "@kairos/db/client";
import { COHORT_GROUPS } from "@kairos/db/schema";
import { AppError, asyncHandler, userIdOf } from "../lib/http";
import { isValidTimezone, localDateStr } from "../lib/dates";
import { requireAuth } from "../middleware/auth";
import { validate } from "../middleware/validate";
import { authService } from "../services/auth.service";
import { logEvent } from "../services/events.service";
import { pathService } from "../services/path.service";
import { HISTORY_PAGE_MAX, takeService, toTakeView } from "../services/take.service";
import { getUser, LATEST_CONSENT, userService } from "../services/user.service";

/** ~90 seconds of compressed 16 kHz speech is well under 1 MB; 6 MB leaves room for uncompressed fallbacks. */
export const MAX_AUDIO_BYTES = 6 * 1024 * 1024;

const registerSchema = z.object({
  email: z.string().trim().email().max(320),
  password: z.string().min(8, "Password must be at least 8 characters").max(200),
  name: z.string().trim().min(1).max(120),
  inviteCode: z.string().trim().max(64).optional(),
  adult: z.literal(true, { message: "Kairos is only for people aged 18 and over. Tick the box to confirm." }),
});
const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(8, "Password must be at least 8 characters").max(200),
});
/** A client-made id for one recording, so a resent upload is recognised. */
const idempotencyKey = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/, "Idempotency-Key must be 8 to 64 letters, digits, - or _");
/** Whole seconds since the recording ended; anything else is ignored, never a reason to refuse a rep. */
function recordingAge(header: string | undefined): number | undefined {
  return header !== undefined && /^\d{1,9}$/.test(header) ? Number(header) : undefined;
}
const loginSchema = z.object({ email: z.string().trim().email().max(320), password: z.string().min(1).max(200) });
const refreshSchema = z.object({ refreshToken: z.string().min(10).max(400) });

const onboardingSchema = z.object({
  consent: z.literal(true).optional(),
  consentVersion: z.number().int().min(1).max(LATEST_CONSENT).optional(),
  speechNames: z
    .array(
      z
        .string()
        .trim()
        .min(2, "A name needs at least 2 letters")
        .max(60)
        .refine((name) => name.split(/\s+/).length <= 6, "Keep each name to 6 words or fewer, with a comma between names"),
    )
    .max(50, "That is more than 50 names")
    .optional(),
  graderReview: z.boolean().optional(),
  inviteCode: z.string().trim().max(64).optional(),
  cohortGroup: z.enum(COHORT_GROUPS).optional(),
  reminderTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use 24-hour HH:MM")
    .optional(),
  timezone: z.string().max(64).refine(isValidTimezone, "Unknown timezone").optional(),
  tourSeen: z.literal(true).optional(),
});

const deleteAccountSchema = z.object({ password: z.string().min(1).max(200) });
const idParam = z.object({ id: z.coerce.number().int().positive() });
const takeQuery = z.object({ lessonId: z.coerce.number().int().positive() });
const historyQuery = z.object({
  limit: z.coerce.number().int().min(1).max(HISTORY_PAGE_MAX).default(20),
  before: z.coerce.number().int().positive().optional(),
});
const clientEventSchema = z.object({
  type: z.enum(["app_open", "replay"]),
  meta: z.record(z.string(), z.union([z.string().max(200), z.number(), z.boolean(), z.null()])).optional(),
});
const surveySchema = z.object({
  takeId: z.number().int().positive(),
  answer: z.enum(["agree", "neutral", "disagree"]),
});

/**
 * Requests per minute. Keyed by IP for sign-in routes (a class on one college
 * network shares an IP, so these are generous) and by user once signed in.
 */
function limiter(max: number, by: "ip" | "user" = "ip") {
  return rateLimit({
    windowMs: 60_000,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    ...(by === "user" ? { keyGenerator: (req: Request) => `u${userIdOf(req)}` } : {}),
    skip: () => process.env.NODE_ENV === "test",
    handler: (_req, _res, next) => next(new AppError(429, "rate_limited", undefined, undefined, true)),
  });
}

export function apiRouter(): Router {
  const router = Router();
  const json = express.json({ limit: "100kb" });

  // ---- public settings the apps need before sign-in ----
  router.get("/config", (_req, res) => {
    const env = getEnv();
    res.json({
      registrationMode: registrationMode(env),
      supportContact: env.SUPPORT_CONTACT || null,
      audioRetentionDays: env.AUDIO_RETENTION_DAYS,
      maxTakesPerDay: env.MAX_TAKES_PER_DAY,
      latestAppVersion: env.LATEST_APP_VERSION || null,
      latestAppSha256: env.LATEST_APP_SHA256.toLowerCase() || null,
    });
  });

  // ---- auth ----
  const authLimit = limiter(30);
  router.post(
    "/auth/register",
    authLimit,
    json,
    validate(registerSchema),
    asyncHandler(async (req, res) => {
      res.status(201).json(await authService.register(getDb(), req.body));
    }),
  );
  router.post(
    "/auth/login",
    authLimit,
    json,
    validate(loginSchema),
    asyncHandler(async (req, res) => {
      res.json(await authService.login(getDb(), req.body));
    }),
  );
  router.post(
    "/auth/refresh",
    limiter(60),
    json,
    validate(refreshSchema),
    asyncHandler(async (req, res) => {
      res.json(await authService.refresh(getDb(), req.body.refreshToken));
    }),
  );
  router.post(
    "/auth/logout",
    json,
    validate(refreshSchema),
    asyncHandler(async (req, res) => {
      await authService.logout(getDb(), req.body.refreshToken);
      res.status(204).end();
    }),
  );

  // ---- account ----
  router.get(
    "/me",
    requireAuth,
    asyncHandler(async (req, res) => {
      res.json({ user: await userService.me(getDb(), userIdOf(req)) });
    }),
  );
  router.patch(
    "/me",
    requireAuth,
    json,
    validate(onboardingSchema),
    asyncHandler(async (req, res) => {
      res.json({ user: await userService.updateOnboarding(getDb(), userIdOf(req), req.body) });
    }),
  );
  router.post(
    "/me/password",
    requireAuth,
    limiter(10, "user"),
    json,
    validate(changePasswordSchema),
    asyncHandler(async (req, res) => {
      res.json(await authService.changePassword(getDb(), userIdOf(req), req.body));
    }),
  );
  router.delete(
    "/me",
    requireAuth,
    json,
    validate(deleteAccountSchema),
    asyncHandler(async (req, res) => {
      await userService.deleteAccount(getDb(), userIdOf(req), req.body.password);
      res.status(204).end();
    }),
  );

  // ---- path ----
  router.get(
    "/path",
    requireAuth,
    asyncHandler(async (req, res) => {
      res.json(await pathService.getPath(getDb(), userIdOf(req)));
    }),
  );

  // ---- takes ----
  // The audio is the raw request body: POST /api/takes?lessonId=12 with Content-Type: audio/*.
  router.post(
    "/takes",
    requireAuth,
    limiter(6, "user"),
    express.raw({ type: ["audio/*", "video/webm", "application/octet-stream"], limit: MAX_AUDIO_BYTES }),
    validate(takeQuery, "query"),
    asyncHandler(async (req, res) => {
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        throw AppError.validation("Send the recording as the request body with an audio content type");
      }
      const { lessonId } = req.query as unknown as z.infer<typeof takeQuery>;
      const rawKey = req.get("Idempotency-Key");
      let clientKey: string | undefined;
      if (rawKey !== undefined) {
        const parsed = idempotencyKey.safeParse(rawKey);
        if (!parsed.success) throw AppError.validation(parsed.error.issues[0]?.message);
        clientKey = parsed.data;
      }
      const result = await takeService.submit(getDb(), {
        userId: userIdOf(req),
        lessonId,
        audio: req.body,
        mimeType: req.headers["content-type"] ?? "audio/webm",
        clientKey,
        ageSeconds: recordingAge(req.get("Recording-Age")),
      });
      res.status(result.status === "retry" ? 200 : 201).json(result);
    }),
  );
  router.get(
    "/takes",
    requireAuth,
    validate(historyQuery, "query"),
    asyncHandler(async (req, res) => {
      res.json(await takeService.history(getDb(), userIdOf(req), historyQuery.parse(req.query)));
    }),
  );
  router.get(
    "/progress",
    requireAuth,
    asyncHandler(async (req, res) => {
      res.json(await takeService.overview(getDb(), userIdOf(req)));
    }),
  );
  router.get(
    "/takes/sent/:clientKey",
    requireAuth,
    asyncHandler(async (req, res) => {
      const key = idempotencyKey.safeParse(req.params.clientKey);
      if (!key.success) throw AppError.validation(key.error.issues[0]?.message);
      res.json(await takeService.sent(getDb(), userIdOf(req), key.data));
    }),
  );
  router.get(
    "/takes/:id",
    requireAuth,
    validate(idParam, "params"),
    asyncHandler(async (req, res) => {
      const take = await takeService.getOwnTake(getDb(), userIdOf(req), Number(req.params.id));
      res.json({ take: toTakeView(take), askSurvey: await takeService.surveyDue(getDb(), take) });
    }),
  );
  router.delete(
    "/takes/:id",
    requireAuth,
    validate(idParam, "params"),
    asyncHandler(async (req, res) => {
      await takeService.deleteOwnTake(getDb(), userIdOf(req), Number(req.params.id));
      res.status(204).end();
    }),
  );
  router.get(
    "/takes/:id/audio",
    requireAuth,
    validate(idParam, "params"),
    asyncHandler(async (req, res) => {
      const audio = await takeService.getAudio(getDb(), userIdOf(req), Number(req.params.id));
      res.setHeader("Content-Type", audio.mimeType);
      res.setHeader("Cache-Control", "private, no-store");
      res.send(audio.data);
    }),
  );
  router.get(
    "/units/:id/replay",
    requireAuth,
    validate(idParam, "params"),
    asyncHandler(async (req, res) => {
      res.json(await takeService.replayForUnit(getDb(), userIdOf(req), Number(req.params.id)));
    }),
  );

  // ---- measurement ----
  router.post(
    "/events",
    requireAuth,
    json,
    validate(clientEventSchema),
    asyncHandler(async (req, res) => {
      const db = getDb();
      const user = await getUser(db, userIdOf(req));
      await logEvent(db, { userId: user.id, type: req.body.type, date: localDateStr(user.timezone), meta: req.body.meta });
      res.status(204).end();
    }),
  );
  router.post(
    "/survey",
    requireAuth,
    json,
    validate(surveySchema),
    asyncHandler(async (req, res) => {
      await takeService.answerSurvey(getDb(), userIdOf(req), req.body);
      res.status(204).end();
    }),
  );

  return router;
}
