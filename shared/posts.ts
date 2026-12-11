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

export type PostKind = "manual" | "workout" | "badges" | "challenge";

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

export type PostData = WorkoutPostData | BadgesPostData | ChallengePostData | Record<string, never>;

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
    default:
      return p.body ?? "";
  }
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
