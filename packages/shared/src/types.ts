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
  /** The consent wording they accepted. Below CONSENT_VERSION, the apps ask again. */
  consentVersion: number;
  /** Names they say in answers (college, companies, projects), so they are spelled right. */
  speechNames: string[];
  graderReview: boolean;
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
  latest: { contentBand: Band; structureBand: Band; deliveryBand: Band | null } | null;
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

/** A rep that was held because no AI grader was free; "graded" once its content grade arrived, "ungraded" if it never will. */
export interface HeldTake {
  takeId: number;
  lessonId: number;
  date: string;
  status: "pending" | "graded" | "ungraded";
}

export interface PathView {
  course: { id: number; title: string };
  units: PathUnit[];
  progress: ProgressView;
  today: { date: string; lessonId: number | null; repDone: boolean; courseComplete: boolean };
  /** Held reps from the last 3 days, newest first. */
  heldTakes: HeldTake[];
}

export interface TakeView {
  id: number;
  lessonId: number;
  unitId: number;
  date: string;
  createdAt: string;
  /** "pending": the rep counted and delivery is in; content and structure are still being graded. "ungraded": grading them failed for good. */
  status: "graded" | "pending" | "ungraded";
  durationSec: number;
  /** Null: not measured. */
  wpm: number | null;
  fillers: number;
  pauses: number | null;
  contentBand: Band | null;
  structureBand: Band | null;
  /** Null when the pace could not be measured. */
  deliveryBand: Band | null;
  actionItem: string;
  transcript: string;
  /** False: the recording is saved, but has not been turned into text, so nothing is measured (yet, while "pending"). */
  transcribed: boolean;
  hasAudio: boolean;
}

/** A rep in the history list, with the question it answered. */
export interface TakeHistoryItem extends TakeView {
  prompt: string;
  unitSkill: string;
}

export interface HistoryPage {
  takes: TakeHistoryItem[];
  /** Pass as `before` for the next page; null on the last one. */
  nextBefore: number | null;
}

export const SKILLS = ["content", "structure", "delivery"] as const;
export type Skill = (typeof SKILLS)[number];

export interface SkillView {
  /** The middle band of the last 5 graded reps; null before the first. */
  band: Band | null;
  /** Null until there are enough earlier reps to compare with. */
  trend: "up" | "steady" | "down" | null;
}

export interface ProgressOverview {
  /** Local dates (YYYY-MM-DD) with a rep, for the last 18 weeks. */
  activeDates: string[];
  today: string;
  totalReps: number;
  skills: Record<Skill, SkillView> & { gradedTakes: number };
}

export type RetryReason = "silent" | "too_short" | "noisy" | "non_english" | "no_timestamps";

export type SubmitTakeResult =
  /** graded: all three bands are in. held: the rep counted; content and structure follow later. */
  | { status: "graded" | "held"; take: TakeView; xpAwarded: number; progress: ProgressView; askSurvey: boolean }
  | { status: "retry"; reason: RetryReason; message: string };

/** Public settings, readable before sign-in. */
export interface AppConfig {
  registrationMode: "invite" | "open";
  /** Who to contact for a password reset or a question; null when not set. */
  supportContact: string | null;
  audioRetentionDays: number;
  maxTakesPerDay: number;
}

/** Whether the server has a recording this device sent. */
export type SentState = { state: "none" } | { state: "grading" } | { state: "deleted" } | { state: "done"; result: SubmitTakeResult };

export interface ReplayView {
  first: TakeView | null;
  latest: TakeView | null;
}

export type SurveyAnswer = "agree" | "neutral" | "disagree";

/**
 * The wording of PRIVACY_SUMMARY that people agree to. Raise it when what happens to a recording
 * changes: the apps then ask again. The server sends recordings to AssemblyAI only from version 2 on.
 */
export const CONSENT_VERSION = 2;

/** The box to tick on the setup screen, worded once for both apps. */
export const CONSENT_LABEL = "I agree to my answers being recorded, sent to AssemblyAI to be turned into text, and graded this way.";

/** What the apps tell people about where their data goes (consent screen, settings, privacy page). */
/** The two boxes about age and reading answers, worded once for both apps. */
export const ADULT_LABEL = "I am 18 or over, and I agree to the terms of service.";
export const GRADER_REVIEW_LABEL =
  "Optional: the person who runs Kairos may read the text of my answers, only to check that the grading is fair. Kairos works the same if I leave this empty.";

export const PRIVACY_SUMMARY = [
  "Your voice recording is sent to the Kairos server and stored there. In the app, only you can play it. It is deleted after 30 days.",
  "To turn it into text, Kairos sends a copy of the recording, your name and the names you list to AssemblyAI, a speech-to-text company. It goes to their European servers, where AssemblyAI says files are not used to train its models. Kairos asks AssemblyAI to delete the copy as soon as the text is ready.",
  "To grade content and structure, the text of your answer (not the audio) is sent to an AI model through OpenRouter or Groq. That includes your name if you say it. Their free services may keep the text and use it to improve their models, so do not say anything private in a rep.",
  "We keep your transcripts, delivery stats and grades so you can see your progress. You can delete one recording from History, or everything with Settings, Delete my account. Backup copies of the text are gone after about 16 days.",
] as const;

/** The question before one recording is deleted, worded once for both apps. */
export const DELETE_TAKE_TITLE = "Delete this recording?";
export const DELETE_TAKE_TEXT =
  "The audio, transcript and grade will be removed and you cannot get them back. Backup copies of the text are gone after about 16 days. Text already sent to the AI grading services cannot be taken back; they may keep it. Your streak and XP stay.";

/** Required by the licence of the model that times the words. Shown in the settings of both apps. */
export const SPEECH_CREDIT = {
  text: "Word timing uses STT En FastConformer Hybrid Large PC by NVIDIA, under the CC BY 4.0 licence.",
  changes:
    "The model was changed: Kairos uses a copy converted by the sherpa-onnx project, which keeps only its CTC part and stores it in a smaller 8-bit form. NVIDIA does not endorse Kairos.",
  modelUrl: "https://huggingface.co/nvidia/stt_en_fastconformer_hybrid_large_pc",
  licenceUrl: "https://creativecommons.org/licenses/by/4.0/",
} as const;

export interface OnboardingInput {
  consent?: true;
  consentVersion?: number;
  speechNames?: string[];
  graderReview?: boolean;
  inviteCode?: string;
  cohortGroup?: CohortGroup;
  reminderTime?: string;
  timezone?: string;
}
