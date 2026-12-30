import { and, eq, gt, isNull } from "drizzle-orm";
import { getEnv, registrationMode } from "@kairos/config";
import type { DB } from "@kairos/db/client";
import { refreshTokens, users, type CohortGroup, type User } from "@kairos/db/schema";
import { AppError } from "../lib/http";
import { generateOpaqueToken, hashToken } from "../lib/ids";
import { hashPassword, verifyPassword } from "../lib/passwords";
import { refreshTokenTtlMs, signAccessToken } from "../lib/tokens";
import { cohortFromInviteCode } from "./user.service";

/**
 * A refresh token keeps working for this long after its first use, so two
 * tabs refreshing at once, or a response lost on a bad connection, do not
 * sign the user out. After that it is dead.
 */
export const REFRESH_GRACE_MS = 60_000;

/** Wrong passwords allowed per email before that email is paused, and for how long. */
const MAX_FAILED_LOGINS = 8;
const FAILED_LOGIN_WINDOW_MS = 15 * 60_000;
const failedLogins = new Map<string, { count: number; first: number }>();

function checkLoginAllowed(email: string, now: number): void {
  const entry = failedLogins.get(email);
  if (!entry) return;
  if (now - entry.first > FAILED_LOGIN_WINDOW_MS) {
    failedLogins.delete(email);
    return;
  }
  if (entry.count >= MAX_FAILED_LOGINS) {
    throw new AppError(429, "rate_limited", "Too many wrong passwords for this email. Wait 15 minutes, or ask for a password reset.");
  }
}

function noteFailedLogin(email: string, now: number): void {
  if (failedLogins.size > 10_000) failedLogins.clear(); // bounded memory under a flood
  const entry = failedLogins.get(email);
  if (!entry || now - entry.first > FAILED_LOGIN_WINDOW_MS) failedLogins.set(email, { count: 1, first: now });
  else entry.count++;
}

export interface PublicUser {
  id: number;
  email: string;
  name: string;
  cohortGroup: "A" | "B" | null;
  reminderTime: string | null;
  timezone: string;
  consentAt: string | null;
  /** The consent wording they accepted; the apps ask again when a newer one exists. */
  consentVersion: number;
  /** Names they say in answers, for speech-to-text. */
  speechNames: string[];
  /** The user lets the pilot team read their answers to check the grader. */
  graderReview: boolean;
  /** True once consent, cohort group and reminder time are all set. */
  onboarded: boolean;
  tourSeen: boolean;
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
    consentVersion: user.consentVersion,
    speechNames: user.speechNames ?? [],
    graderReview: user.graderReviewAt !== null,
    onboarded: Boolean(user.consentAt && user.cohortGroup && user.reminderTime),
    tourSeen: user.tourSeenAt !== null,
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
  /**
   * Creates an account. In invite mode (the Phase 0 default once invite codes
   * exist) a valid invite code is required, and it fixes the cohort group.
   */
  async register(
    db: DB,
    input: { email: string; password: string; name: string; inviteCode?: string; adult: true },
  ): Promise<AuthResult> {
    const email = normalizeEmail(input.email);
    let cohortGroup: CohortGroup | null = null;
    if (input.inviteCode && input.inviteCode.trim() !== "") {
      cohortGroup = cohortFromInviteCode(input.inviteCode);
      if (!cohortGroup) throw AppError.validation("That invite code is not valid. Check it with the person who invited you.");
    } else if (registrationMode(getEnv()) === "invite") {
      throw AppError.validation("Kairos is invite-only right now. Enter the invite code you were given.");
    }

    const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
    if (existing) throw AppError.conflict("An account with this email already exists");

    const passwordHash = await hashPassword(input.password);
    const [inserted] = await db
      .insert(users)
      .values({ email, passwordHash, name: input.name.trim(), cohortGroup, adultConfirmedAt: new Date() })
      .$returningId();
    const [user] = await db.select().from(users).where(eq(users.id, inserted!.id));
    return issueTokens(db, user!);
  },

  async login(db: DB, input: { email: string; password: string }): Promise<AuthResult> {
    const email = normalizeEmail(input.email);
    checkLoginAllowed(email, Date.now());
    const [user] = await db.select().from(users).where(eq(users.email, email));
    // Same message for unknown email and wrong password, so emails cannot be probed.
    if (!user || !(await verifyPassword(input.password, user.passwordHash))) {
      noteFailedLogin(email, Date.now());
      throw AppError.unauthorized("Wrong email or password");
    }
    failedLogins.delete(email);
    return issueTokens(db, user);
  },

  /**
   * Rotates the refresh token: a new pair is issued, and the old token stops
   * working REFRESH_GRACE_MS after its first use.
   */
  async refresh(db: DB, refreshToken: string, now: Date = new Date()): Promise<AuthResult> {
    const [row] = await db
      .select()
      .from(refreshTokens)
      .where(
        and(
          eq(refreshTokens.tokenHash, hashToken(refreshToken)),
          isNull(refreshTokens.revokedAt),
          gt(refreshTokens.expiresAt, now),
        ),
      );
    if (!row) throw AppError.unauthorized("Invalid refresh token");
    if (row.rotatedAt && now.getTime() - row.rotatedAt.getTime() > REFRESH_GRACE_MS) {
      throw AppError.unauthorized("Invalid refresh token");
    }
    const [user] = await db.select().from(users).where(eq(users.id, row.userId));
    if (!user) throw AppError.unauthorized("Invalid refresh token");

    if (!row.rotatedAt) {
      await db
        .update(refreshTokens)
        .set({ rotatedAt: now })
        .where(and(eq(refreshTokens.id, row.id), isNull(refreshTokens.rotatedAt)));
    }
    return issueTokens(db, user);
  },

  /** Changes the password, signs out every device, and signs this one back in. */
  async changePassword(db: DB, userId: number, input: { currentPassword: string; newPassword: string }): Promise<AuthResult> {
    const [user] = await db.select().from(users).where(eq(users.id, userId));
    if (!user) throw AppError.unauthorized();
    if (!(await verifyPassword(input.currentPassword, user.passwordHash))) {
      throw AppError.forbidden("Your current password is not right");
    }
    await db.update(users).set({ passwordHash: await hashPassword(input.newPassword) }).where(eq(users.id, userId));
    await db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(refreshTokens.userId, userId), isNull(refreshTokens.revokedAt)));
    return issueTokens(db, user);
  },

  /** Sets a new password for a user who forgot theirs (admin script only) and signs out every device. */
  async resetPassword(db: DB, email: string, newPassword: string): Promise<void> {
    const [user] = await db.select().from(users).where(eq(users.email, normalizeEmail(email)));
    if (!user) throw AppError.notFound("No account with that email");
    await db.update(users).set({ passwordHash: await hashPassword(newPassword) }).where(eq(users.id, user.id));
    await db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(refreshTokens.userId, user.id), isNull(refreshTokens.revokedAt)));
    failedLogins.delete(user.email);
  },

  async logout(db: DB, refreshToken: string): Promise<void> {
    await db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(refreshTokens.tokenHash, hashToken(refreshToken)), isNull(refreshTokens.revokedAt)));
  },
};
