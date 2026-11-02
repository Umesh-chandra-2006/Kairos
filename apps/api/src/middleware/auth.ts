import type { NextFunction, Request, Response } from "express";
import { AppError } from "../lib/http";
import { verifyAccessToken } from "../lib/tokens";

function extractBearer(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header) return null;
  const [scheme, token] = header.split(" ");
  return scheme?.toLowerCase() === "bearer" && token ? token : null;
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const token = extractBearer(req);
  if (!token) {
    next(AppError.unauthorized());
    return;
  }
  try {
    req.userId = await verifyAccessToken(token);
    next();
  } catch {
    next(AppError.unauthorized("Invalid or expired token"));
  }
}
