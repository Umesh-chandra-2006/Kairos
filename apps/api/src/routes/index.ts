import express, { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { getDb } from "@kairos/db/client";
import { COHORT_GROUPS } from "@kairos/db/schema";
import { AppError, asyncHandler, userIdOf } from "../lib/http";
import { isValidTimezone, localDateStr } from "../lib/dates";
import { requireAuth } from "../middleware/auth";
import { validate } from "../middleware/validate";
import { authService } from "../services/auth.service";
import { logEvent } from "../services/events.service";
import { pathService } from "../services/path.service";
import { takeService, toTakeView } from "../services/take.service";
import { getUser, userService } from "../services/user.service";

/** ~90 seconds of compressed 16 kHz speech is well under 1 MB; 6 MB leaves room for uncompressed fallbacks. */
export const MAX_AUDIO_BYTES = 6 * 1024 * 1024;

const registerSchema = z.object({
  email: z.string().trim().email().max(320),
  password: z.string().min(8, "Password must be at least 8 characters").max(200),
  name: z.string().trim().min(1).max(120),
});
const loginSchema = z.object({ email: z.string().trim().email().max(320), password: z.string().min(1).max(200) });
const refreshSchema = z.object({ refreshToken: z.string().min(10).max(400) });

const onboardingSchema = z.object({
  consent: z.literal(true).optional(),
  inviteCode: z.string().trim().max(64).optional(),
  cohortGroup: z.enum(COHORT_GROUPS).optional(),
  reminderTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use 24-hour HH:MM")
    .optional(),
  timezone: z.string().max(64).refine(isValidTimezone, "Unknown timezone").optional(),
});

const deleteAccountSchema = z.object({ password: z.string().min(1).max(200) });
const idParam = z.object({ id: z.coerce.number().int().positive() });
const takeQuery = z.object({ lessonId: z.coerce.number().int().positive() });
const clientEventSchema = z.object({
  type: z.enum(["app_open", "replay"]),
  meta: z.record(z.string(), z.union([z.string().max(200), z.number(), z.boolean(), z.null()])).optional(),
});
const surveySchema = z.object({
  takeId: z.number().int().positive(),
  answer: z.enum(["agree", "neutral", "disagree"]),
});

function limiter(max: number) {
  return rateLimit({
    windowMs: 60_000,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => process.env.NODE_ENV === "test",
    handler: (_req, _res, next) => next(new AppError(429, "rate_limited", undefined, undefined, true)),
  });
}

export function apiRouter(): Router {
  const router = Router();
  const json = express.json({ limit: "100kb" });

  // ---- auth ----
  const authLimit = limiter(10);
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
    limiter(30),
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
    limiter(12),
    express.raw({ type: ["audio/*", "video/webm", "application/octet-stream"], limit: MAX_AUDIO_BYTES }),
    validate(takeQuery, "query"),
    asyncHandler(async (req, res) => {
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        throw AppError.validation("Send the recording as the request body with an audio content type");
      }
      const { lessonId } = req.query as unknown as z.infer<typeof takeQuery>;
      const result = await takeService.submit(getDb(), {
        userId: userIdOf(req),
        lessonId,
        audio: req.body,
        mimeType: req.headers["content-type"] ?? "audio/webm",
      });
      res.status(result.status === "graded" ? 201 : 200).json(result);
    }),
  );
  router.get(
    "/takes/:id",
    requireAuth,
    validate(idParam, "params"),
    asyncHandler(async (req, res) => {
      const take = await takeService.getOwnTake(getDb(), userIdOf(req), Number(req.params.id));
      res.json({ take: toTakeView(take) });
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
