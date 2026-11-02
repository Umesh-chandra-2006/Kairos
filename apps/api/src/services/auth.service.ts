import { and, eq, gt, isNull } from "drizzle-orm";
import type { DB } from "@kairos/db/client";
import { refreshTokens, users, type User } from "@kairos/db/schema";
import { AppError } from "../lib/http";
import { generateOpaqueToken, hashToken } from "../lib/ids";
import { hashPassword, verifyPassword } from "../lib/passwords";
import { refreshTokenTtlMs, signAccessToken } from "../lib/tokens";

export interface PublicUser {
  id: number;
  email: string;
  name: string;
  cohortGroup: "A" | "B" | null;
  reminderTime: string | null;
  timezone: string;
  consentAt: string | null;
  /** True once consent, cohort group and reminder time are all set. */
  onboarded: boolean;
}

export interface AuthResult {
  user: PublicUser;
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
}

export function toPublicUser(user: User): PublicUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    cohortGroup: user.cohortGroup,
    reminderTime: user.reminderTime,
    timezone: user.timezone,
    consentAt: user.consentAt ? user.consentAt.toISOString() : null,
    onboarded: Boolean(user.consentAt && user.cohortGroup && user.reminderTime),
  };
}

async function issueTokens(db: DB, user: User): Promise<AuthResult> {
  const refreshToken = generateOpaqueToken();
  await db.insert(refreshTokens).values({
    userId: user.id,
    tokenHash: hashToken(refreshToken),
    expiresAt: new Date(Date.now() + refreshTokenTtlMs()),
  });
  const access = await signAccessToken(user.id);
  return { user: toPublicUser(user), accessToken: access.token, expiresIn: access.expiresIn, refreshToken };
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export const authService = {
  async register(db: DB, input: { email: string; password: string; name: string }): Promise<AuthResult> {
    const email = normalizeEmail(input.email);
    const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
    if (existing) throw AppError.conflict("An account with this email already exists");

    const passwordHash = await hashPassword(input.password);
    const [inserted] = await db.insert(users).values({ email, passwordHash, name: input.name.trim() }).$returningId();
    const [user] = await db.select().from(users).where(eq(users.id, inserted!.id));
    return issueTokens(db, user!);
  },

  async login(db: DB, input: { email: string; password: string }): Promise<AuthResult> {
    const [user] = await db.select().from(users).where(eq(users.email, normalizeEmail(input.email)));
    // Same message for unknown email and wrong password, so emails cannot be probed.
    if (!user || !(await verifyPassword(input.password, user.passwordHash))) {
      throw AppError.unauthorized("Wrong email or password");
    }
    return issueTokens(db, user);
  },

  /** Rotates the refresh token: the old one is revoked and a new pair is issued. */
  async refresh(db: DB, refreshToken: string): Promise<AuthResult> {
    const [row] = await db
      .select()
      .from(refreshTokens)
      .where(
        and(
          eq(refreshTokens.tokenHash, hashToken(refreshToken)),
          isNull(refreshTokens.revokedAt),
          gt(refreshTokens.expiresAt, new Date()),
        ),
      );
    if (!row) throw AppError.unauthorized("Invalid refresh token");
    const [user] = await db.select().from(users).where(eq(users.id, row.userId));
    if (!user) throw AppError.unauthorized("Invalid refresh token");

    await db.update(refreshTokens).set({ revokedAt: new Date() }).where(eq(refreshTokens.id, row.id));
    return issueTokens(db, user);
  },

  async logout(db: DB, refreshToken: string): Promise<void> {
    await db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(refreshTokens.tokenHash, hashToken(refreshToken)), isNull(refreshTokens.revokedAt)));
  },
};
