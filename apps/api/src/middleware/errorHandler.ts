import type { NextFunction, Request, Response } from "express";
import { logger } from "../lib/logger";
import { AppError } from "../lib/http";

export function notFoundHandler(_req: Request, res: Response) {
  res.status(404).json({ error: { code: "not_found", message: "Not found", retryable: false } });
}

interface HttpErrorLike {
  status?: number;
  statusCode?: number;
  expose?: boolean;
  type?: string;
}

/** Express-level errors (body-parser, etc.) carry status/expose; they must map to
 * real status codes (malformed JSON -> 400, oversized body -> 413) instead of 500. */
function isHttpError(err: unknown): err is HttpErrorLike {
  if (!err || typeof err !== "object") return false;
  const status = (err as HttpErrorLike).status ?? (err as HttpErrorLike).statusCode;
  return (err as HttpErrorLike).expose === true && typeof status === "number";
}

export function errorHandler(err: unknown, req: Request, res: Response, next: NextFunction) {
  if (err instanceof AppError) {
    res.status(err.status).json({
      error: {
        code: err.code,
        message: err.message,
        retryable: err.retryable,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
    });
    return;
  }

  if (isHttpError(err)) {
    const status = (err.status ?? err.statusCode)!;
    const tooLarge = err.type === "entity.too.large";
    const message = tooLarge
      ? "The upload is too large"
      : err.type === "entity.parse.failed"
        ? "Malformed JSON in request body"
        : "The request is not valid";
    res.status(status).json({ error: { code: tooLarge ? "too_large" : "validation", message, retryable: false } });
    return;
  }

  logger.error({ err, path: req.path }, "Unhandled error");

  if (res.headersSent) {
    next(err);
    return;
  }

  res.status(500).json({ error: { code: "internal", message: "Something went wrong", retryable: true } });
}
