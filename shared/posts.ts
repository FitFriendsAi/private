/**
 * Feed posts. People can post text with up to 4 photos, and some posts are
 * made automatically: a finished workout (with any new bests), newly earned
 * badges, and challenge wins. Each post is seen either by everyone on Balunce
 * or only by the author's followers. Posts made before the setting existed,
 * and automatic posts unless the user changes it, are followers-only.
 */

/** Who can see a post */
export type Audience = "everyone" | "followers";
/** Which feed: people you follow (any audience), or everyone's public posts */
export type FeedScope = "following" | "everyone";

import type { WeekRecap } from "./recap";

export type PostKind = "manual" | "workout" | "badges" | "challenge" | "recap";

export interface WorkoutPostData {
  workoutId: number;
  name: string;
  durationMinutes: number | null;
  sets: number;
  volumeLbs: number;
  exercises: { name: string; sets: number; bestLbs: number; bestReps: number }[];
  /** Heaviest weight ever logged for these exercises, beaten in this workout */
  prs: { name: string; lbs: number; reps: number; previousLbs: number }[];
}
export interface BadgesPostData { badges: { id: string; label: string; description: string; tier: string; emoji: string }[] }
export interface ChallengePostData {
  challengeId: number; name: string; format: "ffa" | "duos" | "team";
  /** "won": first place; "team": the team hit its goal */
  result: "won" | "team";
  metric: string; total: string; members: number; partner: string | null;
}

export type RecapPostData = WeekRecap;
export type PostData = WorkoutPostData | BadgesPostData | ChallengePostData | RecapPostData | Record<string, never>;

export interface PostAuthor { id: number; name: string; username: string | null; avatarUrl: string | null; initials: string; color: string }

export interface FeedPost {
  id: number;
  kind: PostKind;
  body: string | null;
  data: PostData;
  createdAt: string;
  author: PostAuthor;
  photos: { url: string }[];
  likes: number;
  liked: boolean;
  comments: number;
  mine: boolean;
  audience: Audience;
}

export interface PostComment { id: number; body: string; createdAt: string; author: PostAuthor; mine: boolean }

export interface AutoPostPrefs { workouts: boolean; badges: boolean; challenges: boolean; /** for automatic posts */ audience: Audience }
export const DEFAULT_AUTO_POST: AutoPostPrefs = { workouts: true, badges: true, challenges: true, audience: "followers" };
export const isAudience = (v: unknown): v is Audience => v === "everyone" || v === "followers";

// ── Moderation ──────────────────────────────────────────────────────────────
export const REPORT_REASONS = [
  { key: "spam", label: "Spam or scam" },
  { key: "nudity", label: "Nudity or sexual content" },
  { key: "harassment", label: "Harassment or bullying" },
  { key: "hate", label: "Hate speech or symbols" },
  { key: "violence", label: "Violence or threats" },
  { key: "self_harm", label: "Self-harm or eating disorder" },
  { key: "other", label: "Something else" },
] as const;
export type ReportReason = typeof REPORT_REASONS[number]["key"];
export const reasonLabel = (k: string) => REPORT_REASONS.find(r => r.key === k)?.label ?? k;
/** Hidden for everyone but its author once this many different people report it */
export const REPORT_HIDE_AT = 3;

/** One reported post or comment, for the admin review screen */
export interface ReportItem {
  postId: number;
  commentId: number | null;
  reports: number;
  reasons: { reason: ReportReason; n: number }[];
  details: string[];
  lastAt: string;
  hidden: boolean;
  post: FeedPost;
  comment: { id: number; body: string; author: PostAuthor } | null;
}

export const MAX_PHOTOS = 4;
export const MAX_BODY = 1000;
export const MAX_COMMENT = 500;

/** One-line description of an automatic post, for previews and sharing. */
export function postHeadline(p: Pick<FeedPost, "kind" | "data" | "body">): string {
  switch (p.kind) {
    case "workout": {
      const d = p.data as WorkoutPostData;
      return d.prs.length ? `${d.name}: ${d.prs.length} new ${d.prs.length === 1 ? "best" : "bests"}` : `Finished ${d.name}`;
    }
    case "badges": {
      const d = p.data as BadgesPostData;
      return d.badges.length === 1 ? `Earned the ${d.badges[0].label} badge` : `Earned ${d.badges.length} badges`;
    }
    case "challenge": {
      const d = p.data as ChallengePostData;
      return d.result === "team" ? `Hit the team goal in ${d.name}` : `Won ${d.name}`;
    }
    case "recap": {
      const d = p.data as RecapPostData;
      return `My week: ${d.workouts} ${d.workouts === 1 ? "workout" : "workouts"}${d.newBests.length ? `, ${d.newBests.length} new ${d.newBests.length === 1 ? "best" : "bests"}` : ""}`;
    }
    default:
      return p.body ?? "";
  }
}

/** "Dec 1 – 7" */
export function weekLabel(start: string, end: string): string {
  const f = (ymd: string, month: boolean) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", month ? { month: "short", day: "numeric", timeZone: "UTC" } : { day: "numeric", timeZone: "UTC" });
  return `${f(start, true)} – ${f(end, start.slice(5, 7) !== end.slice(5, 7))}`;
}

export function timeAgo(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d}d`;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
