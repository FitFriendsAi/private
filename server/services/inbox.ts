/**
 * In-app notifications (see shared/notifications.ts). The table is created on
 * first use. Notifications with a `ref` are kept once per ref: a repeat (say,
 * a re-like) moves it back to the top as unread instead of adding another.
 * Nothing is sent between people who have blocked each other.
 *
 * Takes the drizzle db as a parameter so it can be tested against a scratch Postgres.
 */
import { sql, type SQL } from "drizzle-orm";
import type { PostAuthor } from "../../shared/posts.js";
import type { Notice, NoticeKind } from "../../shared/notifications.js";
import type { AuthorRow } from "./posts.js";

const rowsOf = (r: any): any[] => r?.rows ?? [];

export interface NewNotice {
  postId?: number | null;
  commentId?: number | null;
  challengeId?: number | null;
  text?: string | null;
  data?: Notice["data"];
  /** Keep one notification per ref */
  ref?: string | null;
}

/** `ready` makes sure the posts and blocks tables exist first. */
export function inboxOps(db: any, toAuthor: (u: AuthorRow) => PostAuthor, ready: () => Promise<void>) {
  let made: Promise<void> | null = null;
  const ensure = (): Promise<void> => {
    made ??= (async () => {
      await ready();
      await db.execute(sql`CREATE TABLE IF NOT EXISTS "notifications" (
        "id" serial PRIMARY KEY NOT NULL,
        "user_id" integer NOT NULL REFERENCES "users"("id"),
        "actor_id" integer REFERENCES "users"("id"),
        "kind" text NOT NULL,
        "post_id" integer,
        "comment_id" integer,
        "challenge_id" integer,
        "text" text,
        "data" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "ref" text,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "read_at" timestamp
      )`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS "notifications_user_idx" ON "notifications" ("user_id", "id")`);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS "notifications_ref_idx" ON "notifications" ("user_id", "ref") WHERE "ref" IS NOT NULL`);
    })().catch((err) => { made = null; throw err; });
    return made;
  };
  const one = async (q: SQL) => rowsOf(await db.execute(q))[0] as any;
  const blocked = (a: number, b: SQL) => sql`EXISTS (SELECT 1 FROM "user_blocks" x
    WHERE (x."blocker_id" = ${a} AND x."blocked_id" = ${b}) OR (x."blocker_id" = ${b} AND x."blocked_id" = ${a}))`;

  /** Adds a notification for `userId`, unless it's their own action or they've blocked each other. */
  async function notify(userId: number, actorId: number | null, kind: NoticeKind, n: NewNotice = {}): Promise<boolean> {
    await ensure();
    if (actorId === userId) return false;
    if (actorId && (await one(sql`SELECT ${blocked(userId, sql`${actorId}::int`)} AS b`))?.b) return false;
    const vals = sql`${userId}, ${actorId}, ${kind}, ${n.postId ?? null}, ${n.commentId ?? null}, ${n.challengeId ?? null},
      ${n.text?.slice(0, 200) ?? null}, ${JSON.stringify(n.data ?? {})}::jsonb, ${n.ref ?? null}`;
    if (n.ref) {
      await db.execute(sql`INSERT INTO "notifications" ("user_id", "actor_id", "kind", "post_id", "comment_id", "challenge_id", "text", "data", "ref")
        VALUES (${vals}) ON CONFLICT ("user_id", "ref") WHERE "ref" IS NOT NULL
        DO UPDATE SET "created_at" = now(), "read_at" = NULL, "actor_id" = EXCLUDED."actor_id", "text" = EXCLUDED."text", "data" = EXCLUDED."data"`);
    } else {
      await db.execute(sql`INSERT INTO "notifications" ("user_id", "actor_id", "kind", "post_id", "comment_id", "challenge_id", "text", "data", "ref") VALUES (${vals})`);
    }
    return true;
  }

  /** Takes back a notification (an unlike, a cancelled request). */
  async function retract(userId: number, ref: string): Promise<void> {
    await ensure();
    await db.execute(sql`DELETE FROM "notifications" WHERE "user_id" = ${userId} AND "ref" = ${ref}`);
  }

  /** Newest first, skipping people who've been blocked and posts that are gone. */
  async function list(userId: number, limit = 60): Promise<Notice[]> {
    await ensure();
    const r = await db.execute(sql`SELECT n.*, a."name", a."username", a."avatar_updated_at",
        p."id" AS p_id, p."kind" AS p_kind, p."body" AS p_body,
        (SELECT f."id" || '?k=' || f."key" FROM "post_photos" f WHERE f."post_id" = p."id" ORDER BY f."idx" LIMIT 1) AS p_photo
      FROM "notifications" n
      LEFT JOIN "users" a ON a."id" = n."actor_id"
      LEFT JOIN "posts" p ON p."id" = n."post_id"
      WHERE n."user_id" = ${userId}
        AND (n."actor_id" IS NULL OR NOT ${blocked(userId, sql`n."actor_id"`)})
        AND (n."post_id" IS NULL OR p."id" IS NOT NULL)
      ORDER BY n."created_at" DESC, n."id" DESC LIMIT ${limit}`);
    return rowsOf(r).map(x => ({
      id: Number(x.id), kind: x.kind, createdAt: new Date(x.created_at).toISOString(), read: !!x.read_at,
      actor: x.actor_id ? toAuthor({ id: Number(x.actor_id), name: x.name, username: x.username ?? null, avatarUpdatedAt: x.avatar_updated_at ? new Date(x.avatar_updated_at) : null }) : null,
      postId: x.post_id == null ? null : Number(x.post_id),
      challengeId: x.challenge_id == null ? null : Number(x.challenge_id),
      text: x.text ?? null, data: x.data ?? {},
      preview: x.p_id ? { photoUrl: x.p_photo ? `/api/post-photos/${x.p_photo}` : null, text: x.p_kind === "manual" ? x.p_body ?? null : null } : null,
    }));
  }

  async function unread(userId: number): Promise<number> {
    await ensure();
    const r = await one(sql`SELECT count(*)::int AS n FROM "notifications" n
      WHERE n."user_id" = ${userId} AND n."read_at" IS NULL AND (n."actor_id" IS NULL OR NOT ${blocked(userId, sql`n."actor_id"`)})`);
    return Number(r?.n ?? 0);
  }

  async function markRead(userId: number): Promise<void> {
    await ensure();
    await db.execute(sql`UPDATE "notifications" SET "read_at" = now() WHERE "user_id" = ${userId} AND "read_at" IS NULL`);
  }

  /** When `from` last nudged `to`, or null. */
  async function lastNudge(from: number, to: number): Promise<Date | null> {
    await ensure();
    const r = await one(sql`SELECT max("created_at") AS t FROM "notifications" WHERE "user_id" = ${to} AND "actor_id" = ${from} AND "kind" = 'nudge'`);
    return r?.t ? new Date(r.t) : null;
  }

  return { ensure, notify, retract, list, unread, markRead, lastNudge };
}
