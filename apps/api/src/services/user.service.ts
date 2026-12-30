import { and, eq, inArray } from "drizzle-orm";
import { getEnv, splitList } from "@kairos/config";
import type { DB } from "@kairos/db/client";
import { deletedAccounts, takes, users, type CohortGroup, type User } from "@kairos/db/schema";
import { AppError } from "../lib/http";
import { verifyPassword } from "../lib/passwords";
import { getAudioStorage, userAudioPrefix } from "./audioStorage";
import { toPublicUser, type PublicUser } from "./auth.service";

/** From this consent wording on, a recording may be sent to AssemblyAI. Earlier users' recordings stay on the server. */
export const CLOUD_SPEECH_CONSENT = 2;
/** The newest wording the apps can show (CONSENT_VERSION in packages/shared). */
export const LATEST_CONSENT = 3;

export function cloudSpeechAllowed(user: User): boolean {
  return user.consentAt !== null && user.consentVersion >= CLOUD_SPEECH_CONSENT;
}

/** What speech-to-text should listen for. First and last name go separately: as one term it adds middle names. */
export function speechTerms(user: User): string[] {
  return [...user.name.split(/\s+/), ...(user.speechNames ?? [])];
}

export interface OnboardingInput {
  /** Must be true the first time: consent to record audio and store it for 30 days. */
  consent?: boolean;
  /** The wording that was on screen. Absent (older apps) means the first one. */
  consentVersion?: number;
  /** Replaces the whole list. */
  speechNames?: string[];
  /** Optional and separate: lets the pilot team read answers to check the grader. False takes it back. */
  graderReview?: boolean;
  /** Invite code that maps to a cohort group. Wins over `cohortGroup`. */
  inviteCode?: string;
  /** Answer to the one onboarding question, used when there is no invite code. */
  cohortGroup?: CohortGroup;
  reminderTime?: string;
  timezone?: string;
  /** The first-time tour was finished or skipped. */
  tourSeen?: true;
}

/** Invite codes come from the env (comma-separated lists); matching is case-insensitive. */
export function cohortFromInviteCode(code: string): CohortGroup | null {
  const env = getEnv();
  const normalized = code.trim().toLowerCase();
  if (!normalized) return null;
  const has = (list: string) => splitList(list.toLowerCase()).includes(normalized);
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
    if (input.consent === true && (input.consentVersion ?? 1) > user.consentVersion) {
      patch.consentVersion = input.consentVersion;
      patch.consentAt = new Date();
    }
    if (input.speechNames !== undefined) patch.speechNames = input.speechNames;
    if (input.graderReview === true && !user.graderReviewAt) patch.graderReviewAt = new Date();
    if (input.graderReview === false) patch.graderReviewAt = null;

    // The cohort group is fixed once set (by invite code or by the onboarding
    // question), so the Phase 0 groups stay clean. A later code is checked but never moves anyone.
    if (input.inviteCode !== undefined && input.inviteCode.trim() !== "") {
      const group = cohortFromInviteCode(input.inviteCode);
      if (!group) throw AppError.validation("That invite code is not valid");
      if (!user.cohortGroup) patch.cohortGroup = group;
    } else if (input.cohortGroup && !user.cohortGroup) {
      patch.cohortGroup = input.cohortGroup;
    }

    if (input.reminderTime !== undefined) patch.reminderTime = input.reminderTime;
    if (input.tourSeen && !user.tourSeenAt) patch.tourSeenAt = new Date();
    if (input.timezone !== undefined) patch.timezone = input.timezone;

    if (Object.keys(patch).length > 0) {
      await db.update(users).set(patch).where(eq(users.id, userId));
    }
    return toPublicUser(await getUser(db, userId));
  },

  /**
   * Deletes the account and everything tied to it. Audio files go first, then
   * the user row; takes, events, progress and refresh tokens cascade. What the
   * kill-gate metrics need (cohort, timezone, signup time and the dates of
   * reps) is kept in deleted_accounts with nothing that identifies the person,
   * so a deletion does not quietly raise or lower retention.
   */
  async deleteAccount(db: DB, userId: number, password: string): Promise<void> {
    const user = await getUser(db, userId);
    if (!(await verifyPassword(password, user.passwordHash))) {
      throw AppError.forbidden("Wrong password");
    }
    await this.removeAccount(db, userId);
  },

  /** Removes an account and all it recorded. Also for people who ask by email (admin.ts, delete-account). */
  async removeAccount(db: DB, userId: number): Promise<void> {
    const user = await getUser(db, userId);
    const reps = await db
      .selectDistinct({ date: takes.date })
      .from(takes)
      .where(and(eq(takes.userId, userId), inArray(takes.status, ["graded", "pending"])));
    await getAudioStorage().deletePrefix(userAudioPrefix(userId));
    await db.transaction(async (tx) => {
      await tx.insert(deletedAccounts).values({
        cohortGroup: user.cohortGroup,
        timezone: user.timezone,
        signupAt: user.createdAt,
        repDates: reps.map((r) => r.date).sort(),
        excludeFromMetrics: user.excludeFromMetrics,
      });
      await tx.delete(users).where(eq(users.id, userId));
    });
  },
};
