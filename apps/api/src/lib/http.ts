import type { NextFunction, Request, RequestHandler, Response } from "express";

export type ErrorCode =
  | "validation"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "too_large"
  | "rate_limited"
  | "grader_unavailable"
  | "internal";

const DEFAULT_MESSAGES: Record<ErrorCode, string> = {
  validation: "The request is not valid",
  unauthorized: "Sign in to continue",
  forbidden: "You do not have access to this",
  not_found: "Not found",
  conflict: "This already exists",
  too_large: "The upload is too large",
  rate_limited: "Too many requests. Try again in a minute",
  grader_unavailable: "Grading is not available right now. Try again in a minute",
  internal: "Something went wrong",
};

export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode,
    message?: string,
    public readonly details?: unknown,
    /** Clients may safely retry the same request. */
    public readonly retryable: boolean = false,
  ) {
    super(message ?? DEFAULT_MESSAGES[code]);
    this.name = "AppError";
  }

  /** Pass a string for a human-readable reason, or structured zod issues as details. */
  static validation(messageOrDetails?: unknown): AppError {
    return typeof messageOrDetails === "string"
      ? new AppError(400, "validation", messageOrDetails)
      : new AppError(400, "validation", undefined, messageOrDetails);
  }

  static unauthorized(message?: string): AppError {
    return new AppError(401, "unauthorized", message);
  }

  static forbidden(message?: string): AppError {
    return new AppError(403, "forbidden", message);
  }

  static notFound(message?: string): AppError {
    return new AppError(404, "not_found", message);
  }

  static conflict(message?: string): AppError {
    return new AppError(409, "conflict", message);
  }

  static tooLarge(message?: string): AppError {
    return new AppError(413, "too_large", message);
  }

  static graderUnavailable(message?: string): AppError {
    return new AppError(503, "grader_unavailable", message, undefined, true);
  }
}

/** Wraps an async handler so rejected promises flow to the error middleware. */
export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown> | unknown,
): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

/** The authenticated user id; only call behind `requireAuth`. */
export function userIdOf(req: Request): number {
  if (!req.userId) throw AppError.unauthorized();
  return req.userId;
}
