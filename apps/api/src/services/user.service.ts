import { eq } from "drizzle-orm";
import { getEnv } from "@kairos/config";
import type { DB } from "@kairos/db/client";
import { users, type CohortGroup, type User } from "@kairos/db/schema";
import { AppError } from "../lib/http";
import { verifyPassword } from "../lib/passwords";
import { getAudioStorage, userAudioPrefix } from "./audioStorage";
import { toPublicUser, type PublicUser } from "./auth.service";

export interface OnboardingInput {
  /** Must be true the first time: consent to record audio and store it for 30 days. */
  consent?: boolean;
  /** Invite code that maps to a cohort group. Wins over `cohortGroup`. */
  inviteCode?: string;
  /** Answer to the one onboarding question, used when there is no invite code. */
  cohortGroup?: CohortGroup;
  reminderTime?: string;
  timezone?: string;
}

/** Invite codes come from the env (comma-separated lists); matching is case-insensitive. */
export function cohortFromInviteCode(code: string): CohortGroup | null {
  const env = getEnv();
  const normalized = code.trim().toLowerCase();
  if (!normalized) return null;
  const has = (list: string) =>
    list
      .split(",")
      .map((c) => c.trim().toLowerCase())
      .filter(Boolean)
      .includes(normalized);
  if (has(env.INVITE_CODES_A)) return "A";
  if (has(env.INVITE_CODES_B)) return "B";
  return null;
}

export async function getUser(db: DB, userId: number): Promise<User> {
  const [user] = await db.select().from(users).where(eq(users.id, userId));
  if (!user) throw AppError.unauthorized();
  return user;
}

export const userService = {
  async me(db: DB, userId: number): Promise<PublicUser> {
    return toPublicUser(await getUser(db, userId));
  },

  async updateOnboarding(db: DB, userId: number, input: OnboardingInput): Promise<PublicUser> {
    const user = await getUser(db, userId);
    const patch: Partial<typeof users.$inferInsert> = {};

    if (input.consent === true && !user.consentAt) patch.consentAt = new Date();

    if (input.inviteCode !== undefined && input.inviteCode.trim() !== "") {
      const group = cohortFromInviteCode(input.inviteCode);
      if (!group) throw AppError.validation("That invite code is not valid");
      patch.cohortGroup = group;
    } else if (input.cohortGroup && !user.cohortGroup) {
      // The cohort group is fixed once set, so the Phase 0 groups stay clean.
      patch.cohortGroup = input.cohortGroup;
    }

    if (input.reminderTime !== undefined) patch.reminderTime = input.reminderTime;
    if (input.timezone !== undefined) patch.timezone = input.timezone;

    if (Object.keys(patch).length > 0) {
      await db.update(users).set(patch).where(eq(users.id, userId));
    }
    return toPublicUser(await getUser(db, userId));
  },

  /**
   * Deletes the account and everything tied to it. Audio files go first, then
   * the user row; takes, events, progress and refresh tokens cascade.
   */
  async deleteAccount(db: DB, userId: number, password: string): Promise<void> {
    const user = await getUser(db, userId);
    if (!(await verifyPassword(password, user.passwordHash))) {
      throw AppError.forbidden("Wrong password");
    }
    await getAudioStorage().deletePrefix(userAudioPrefix(userId));
    await db.delete(users).where(eq(users.id, userId));
  },
};
