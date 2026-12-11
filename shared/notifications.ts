/**
 * In-app notifications: likes, comments, mentions, follows, challenges and
 * nudges. Shown in the bell on the Friends screen.
 */
import type { PostAuthor } from "./posts";

export type NoticeKind =
  | "like" | "comment" | "mention"
  | "follow_request" | "follow_accepted"
  | "challenge_joined" | "challenge_passed"
  | "nudge";

export interface Notice {
  id: number;
  kind: NoticeKind;
  createdAt: string;
  read: boolean;
  actor: PostAuthor | null;
  postId: number | null;
  challengeId: number | null;
  /** Comment or nudge text */
  text: string | null;
  /** Challenge name, who passed you, etc. */
  data: { challenge?: string; who?: string[] };
  /** Small picture of the post, if there is one */
  preview: { photoUrl: string | null; text: string | null } | null;
}

/** One line describing the notification (without the actor's name in front for most kinds). */
export function noticeLine(n: Pick<Notice, "kind" | "text" | "data" | "actor">): string {
  const who = n.actor?.name ?? "Someone";
  const ch = n.data.challenge ?? "a challenge";
  switch (n.kind) {
    case "like": return `${who} liked your post`;
    case "comment": return `${who} commented: ${n.text ?? ""}`;
    case "mention": return `${who} mentioned you: ${n.text ?? ""}`;
    case "follow_request": return `${who} wants to follow you`;
    case "follow_accepted": return `${who} accepted your follow request`;
    case "challenge_joined": return `${who} joined ${ch}`;
    case "challenge_passed": {
      const names = n.data.who ?? [];
      const list = names.length <= 2 ? names.join(" and ") : `${names[0]} and ${names.length - 1} others`;
      return `${list || "Someone"} passed you in ${ch}`;
    }
    case "nudge": return n.text ? `${who} nudged you: ${n.text}` : `${who} nudged you. Time to get a workout in!`;
  }
}

/** Nudge someone at most this often */
export const NUDGE_EVERY_HOURS = 24;
export const MAX_NUDGE_TEXT = 140;

/** @usernames in a text (lowercase, without the @), at most 10 */
export function mentionsIn(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/(^|[^a-z0-9._@])@([a-z0-9._]{3,20})/gi)) out.add(m[2].toLowerCase().replace(/\.+$/, ""));
  return [...out].slice(0, 10);
}
