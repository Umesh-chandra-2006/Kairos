// API contract shared by the web and mobile clients. Mirrors apps/api responses.

export type Band = "needs_work" | "solid" | "strong";
export type CohortGroup = "A" | "B";

/** The only way a grade is ever shown: a band label. There is no numeric score. */
export const BAND_LABELS: Record<Band, string> = {
  needs_work: "Needs Work",
  solid: "Solid",
  strong: "Strong",
};

export const MAX_TAKE_SECONDS = 90;
export const PREP_SECONDS = 20;

export interface PublicUser {
  id: number;
  email: string;
  name: string;
  cohortGroup: CohortGroup | null;
  reminderTime: string | null;
  timezone: string;
  consentAt: string | null;
  onboarded: boolean;
}

export interface AuthResult {
  user: PublicUser;
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
}

export type LessonStatus = "done" | "available" | "locked";

export interface PathLesson {
  id: number;
  order: number;
  prompt: string;
  status: LessonStatus;
  latest: { contentBand: Band; structureBand: Band; deliveryBand: Band } | null;
}

export interface PathUnit {
  id: number;
  order: number;
  skill: string;
  tip: string;
  lessons: PathLesson[];
  gradedTakes: number;
}

export interface ProgressView {
  xp: number;
  streak: number;
  longestStreak: number;
  freezesRemaining: number;
}

export interface PathView {
  course: { id: number; title: string };
  units: PathUnit[];
  progress: ProgressView;
  today: { date: string; lessonId: number | null; repDone: boolean; courseComplete: boolean };
}

export interface TakeView {
  id: number;
  lessonId: number;
  unitId: number;
  date: string;
  createdAt: string;
  durationSec: number;
  wpm: number;
  fillers: number;
  pauses: number;
  contentBand: Band;
  structureBand: Band;
  deliveryBand: Band;
  actionItem: string;
  transcript: string;
  hasAudio: boolean;
}

export type RetryReason = "silent" | "too_short" | "noisy" | "non_english" | "no_timestamps";

export type SubmitTakeResult =
  | { status: "graded"; take: TakeView; xpAwarded: number; progress: ProgressView; askSurvey: boolean }
  | { status: "retry"; reason: RetryReason; message: string };

export interface ReplayView {
  first: TakeView | null;
  latest: TakeView | null;
}

export type SurveyAnswer = "agree" | "neutral" | "disagree";

export interface OnboardingInput {
  consent?: true;
  inviteCode?: string;
  cohortGroup?: CohortGroup;
  reminderTime?: string;
  timezone?: string;
}
