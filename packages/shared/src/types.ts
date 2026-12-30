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
  /** False until the first-time tour was finished or skipped. */
  tourSeen: boolean;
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
  /** Short name, for locked reps too. */
  name: string;
  prompt: string;
  status: LessonStatus;
  latest: { contentBand: Band; structureBand: Band; deliveryBand: Band | null } | null;
  /** The newest answer that was not deleted, graded or not. */
  latestTake: LatestTake | null;
}

export interface LatestTake {
  id: number;
  date: string;
  durationSec: number;
  hasAudio: boolean;
  /** Null while on its way, or when it was never given. */
  contentBand: Band | null;
  structureBand: Band | null;
  deliveryBand: Band | null;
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

/** A recent rep whose content and structure are graded after it was saved; "graded" once they arrived, "ungraded" if they never will. */
export interface HeldTake {
  takeId: number;
  lessonId: number;
  date: string;
  status: "pending" | "graded" | "ungraded";
  /** True while the grade can be expected within minutes. */
  soon: boolean;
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
  /** Humming or another sound without words; null when there was none. */
  wordless: { atSec: number; seconds: number } | null;
  contentBand: Band | null;
  structureBand: Band | null;
  /** Null when the pace could not be measured. */
  deliveryBand: Band | null;
  actionItem: string;
  transcript: string;
  /** False: the recording is saved, but has not been turned into text, so nothing is measured (yet, while "pending"). */
  transcribed: boolean;
  /** True while content and structure are being graded and can be expected within minutes. */
  gradeSoon: boolean;
  hasAudio: boolean;
}

/** A rep in the history list, with the question it answered. */
export interface TakeHistoryItem extends TakeView {
  name: string;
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
  /** The average of `recent`; null before the first graded rep. */
  band: Band | null;
  /** The last graded answers, at most 5, oldest first. */
  recent: Band[];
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
  /** Newest phone app to download; null when the server does not say. */
  latestAppVersion: string | null;
  /** SHA-256 (lower-case hex) of that version's file; null: the app opens the download link instead of installing by itself. */
  latestAppSha256: string | null;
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
 * 3: Cloudflare grades the text, and when the person who runs Kairos may open a recording.
 */
export const CONSENT_VERSION = 3;

/** The box to tick on the setup screen, worded once for both apps. */
export const CONSENT_LABEL = "I agree to my answers being recorded, sent to AssemblyAI to be turned into text, and graded this way.";

/** What the apps tell people about where their data goes (consent screen, settings, privacy page). */
/** The two boxes about age and reading answers, worded once for both apps. */
export const ADULT_LABEL = "I am 18 or over, and I agree to the terms of service.";
export const GRADER_REVIEW_LABEL =
  "Optional: the person who runs Kairos may read the text of my answers, only to check that the grading is fair. Kairos works the same if I leave this empty.";

/** Where people send questions and deletion requests. */
export const CONTACT_EMAIL = "thirumaniumeshchandra2006@gmail.com";

export const PRIVACY_SUMMARY = [
  "Kairos stores your voice recording on its server for 30 days, then deletes it. Other users cannot hear it. The person who runs Kairos opens a recording only to fix a problem or when you ask for help.",
  "To turn it into text, Kairos sends the recording, your name and any names you added for correct spelling to AssemblyAI's servers in Europe. AssemblyAI says it does not train on them. Kairos asks it to delete its copy as soon as the text is ready.",
  "To grade your answer, Kairos sends the question and your text, but not the audio, to an AI model at Cloudflare. This includes any personal details you say. Cloudflare says it does not train on the text and does not normally keep it.",
  "Kairos keeps your text, speaking stats and grades so you can see your progress. You can delete one recording in History, or everything in Settings. Backup copies of the text are gone after about 16 days.",
  `You must be 18 or older to use Kairos. For questions or deletion requests, write to ${CONTACT_EMAIL}.`,
] as const;

/** The question before one recording is deleted, worded once for both apps. */
export const DELETE_TAKE_TITLE = "Delete this recording?";
export const DELETE_TAKE_TEXT =
  "The audio, transcript and grade will be removed and you cannot get them back. Backup copies of the text are gone after about 16 days. Your streak and XP stay.";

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
  tourSeen?: true;
}
