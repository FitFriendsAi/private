/**
 * Feed posts (see shared/posts.ts). Tables are created on first use. Photos
 * are stored as resized JPEG data URLs, like profile photos, and served from
 * an address with a random key so only people shown the post can load them.
 *
 * Takes the drizzle db as a parameter so it can be tested against a scratch
 * Postgres.
 */
import { sql, type SQL } from "drizzle-orm";
import { randomBytes } from "crypto";
import {
  DEFAULT_AUTO_POST, MAX_BODY, MAX_COMMENT, MAX_PHOTOS,
  REPORT_HIDE_AT, REPORT_REASONS,
  type Audience, type AutoPostPrefs, type FeedPost, type FeedScope, type ReportItem, type ReportReason, type PostAuthor, type PostComment, type PostData, type PostKind, type WorkoutPostData, type RecapPostData,
} from "../../shared/posts.js";

const rowsOf = (r: any): any[] => r?.rows ?? [];
const LBS_PER_GRAM = 1 / 453.59237;
const PHOTO_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_PHOTO_CHARS = 3_000_000;

export interface AuthorRow { id: number; name: string; username: string | null; avatarUpdatedAt: Date | null }
export class PostError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export function postOps(db: any, toAuthor: (u: AuthorRow) => PostAuthor) {
  let ready: Promise<void> | null = null;
  const ensure = (): Promise<void> => {
    ready ??= (async () => {
      await db.execute(sql`CREATE TABLE IF NOT EXISTS "posts" (
        "id" serial PRIMARY KEY NOT NULL,
        "user_id" integer NOT NULL REFERENCES "users"("id"),
        "kind" text NOT NULL,
        "body" text,
        "data" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "ref" text,
        "created_at" timestamp DEFAULT now() NOT NULL
      )`);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS "posts_ref_idx" ON "posts" ("ref")`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS "posts_user_idx" ON "posts" ("user_id", "id")`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS "post_photos" (
        "id" serial PRIMARY KEY NOT NULL,
        "post_id" integer NOT NULL REFERENCES "posts"("id") ON DELETE CASCADE,
        "idx" integer NOT NULL,
        "key" text NOT NULL,
        "data" text NOT NULL
      )`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS "post_photos_post_idx" ON "post_photos" ("post_id")`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS "post_likes" (
        "post_id" integer NOT NULL REFERENCES "posts"("id") ON DELETE CASCADE,
        "user_id" integer NOT NULL REFERENCES "users"("id"),
        "created_at" timestamp DEFAULT now() NOT NULL,
        PRIMARY KEY ("post_id", "user_id")
      )`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS "post_comments" (
        "id" serial PRIMARY KEY NOT NULL,
        "post_id" integer NOT NULL REFERENCES "posts"("id") ON DELETE CASCADE,
        "user_id" integer NOT NULL REFERENCES "users"("id"),
        "body" text NOT NULL,
        "created_at" timestamp DEFAULT now() NOT NULL
      )`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS "post_comments_post_idx" ON "post_comments" ("post_id", "id")`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS "post_prefs" (
        "user_id" integer PRIMARY KEY NOT NULL REFERENCES "users"("id"),
        "workouts" boolean NOT NULL DEFAULT true,
        "badges" boolean NOT NULL DEFAULT true,
        "challenges" boolean NOT NULL DEFAULT true
      )`);
      // Who can see a post. Older posts were followers-only, so that's the default.
      await db.execute(sql`ALTER TABLE "posts" ADD COLUMN IF NOT EXISTS "audience" text NOT NULL DEFAULT 'followers'`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS "posts_public_idx" ON "posts" ("id") WHERE "audience" = 'everyone'`);
      await db.execute(sql`ALTER TABLE "post_prefs" ADD COLUMN IF NOT EXISTS "audience" text NOT NULL DEFAULT 'followers'`);
      // Moderation: hidden after enough reports (or by an admin), blocks, reports
      await db.execute(sql`ALTER TABLE "posts" ADD COLUMN IF NOT EXISTS "hidden_at" timestamp`);
      await db.execute(sql`ALTER TABLE "post_comments" ADD COLUMN IF NOT EXISTS "hidden_at" timestamp`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS "user_blocks" (
        "blocker_id" integer NOT NULL REFERENCES "users"("id"),
        "blocked_id" integer NOT NULL REFERENCES "users"("id"),
        "created_at" timestamp DEFAULT now() NOT NULL,
        PRIMARY KEY ("blocker_id", "blocked_id")
      )`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS "user_blocks_blocked_idx" ON "user_blocks" ("blocked_id")`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS "content_reports" (
        "id" serial PRIMARY KEY NOT NULL,
        "reporter_id" integer NOT NULL REFERENCES "users"("id"),
        "post_id" integer NOT NULL REFERENCES "posts"("id") ON DELETE CASCADE,
        "comment_id" integer REFERENCES "post_comments"("id") ON DELETE CASCADE,
        "reason" text NOT NULL,
        "details" text,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "resolved_at" timestamp,
        "resolution" text
      )`);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS "content_reports_post_idx" ON "content_reports" ("reporter_id", "post_id") WHERE "comment_id" IS NULL`);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS "content_reports_comment_idx" ON "content_reports" ("reporter_id", "comment_id") WHERE "comment_id" IS NOT NULL`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS "content_reports_open_idx" ON "content_reports" ("created_at") WHERE "resolved_at" IS NULL`);
    })().catch((err) => { ready = null; throw err; });
    return ready;
  };
  const one = async (q: SQL, tx: any = db) => rowsOf(await tx.execute(q))[0] as any;

  /** The viewer and everyone they follow. */
  const visibleAuthors = (viewerId: number) => sql`(SELECT ${viewerId}::int UNION SELECT "friend_id" FROM "friendships" WHERE "user_id" = ${viewerId} AND "status" = 'accepted')`;
  /** Either person has blocked the other. `col` is the other person's id column. */
  const blockedWith = (viewerId: number, col: SQL) => sql`EXISTS (SELECT 1 FROM "user_blocks" b
    WHERE (b."blocker_id" = ${viewerId} AND b."blocked_id" = ${col}) OR (b."blocker_id" = ${col} AND b."blocked_id" = ${viewerId}))`;
  /** Post `p` isn't hidden, blocked or reported by the viewer (their own posts always show). */
  const safe = (viewerId: number) => sql`(p."user_id" = ${viewerId} OR (p."hidden_at" IS NULL
    AND NOT ${blockedWith(viewerId, sql`p."user_id"`)}
    AND NOT EXISTS (SELECT 1 FROM "content_reports" r WHERE r."post_id" = p."id" AND r."comment_id" IS NULL AND r."reporter_id" = ${viewerId})))`;
  /** Post `p` is the viewer's own, public, or by someone they follow, and safe to show. */
  const canView = (viewerId: number) => sql`((p."audience" = 'everyone' OR p."user_id" IN ${visibleAuthors(viewerId)}) AND ${safe(viewerId)})`;

  async function canSee(viewerId: number, postId: number): Promise<boolean> {
    await ensure();
    return !!(await one(sql`SELECT 1 AS x FROM "posts" p WHERE p."id" = ${postId} AND ${canView(viewerId)}`));
  }

  async function hydrate(viewerId: number, rows: any[]): Promise<FeedPost[]> {
    if (!rows.length) return [];
    const ids = sql.join(rows.map(r => sql`${Number(r.id)}`), sql`, `);
    const [photos, likes, mine, comments] = await Promise.all([
      db.execute(sql`SELECT "id", "post_id", "key" FROM "post_photos" WHERE "post_id" IN (${ids}) ORDER BY "post_id", "idx"`),
      db.execute(sql`SELECT "post_id", count(*)::int AS n FROM "post_likes" WHERE "post_id" IN (${ids}) GROUP BY 1`),
      db.execute(sql`SELECT "post_id" FROM "post_likes" WHERE "post_id" IN (${ids}) AND "user_id" = ${viewerId}`),
      db.execute(sql`SELECT "post_id", count(*)::int AS n FROM "post_comments" WHERE "post_id" IN (${ids}) AND "hidden_at" IS NULL GROUP BY 1`),
    ]);
    const photoMap = new Map<number, { url: string }[]>();
    for (const p of rowsOf(photos)) {
      const list = photoMap.get(Number(p.post_id)) ?? [];
      list.push({ url: `/api/post-photos/${p.id}?k=${p.key}` });
      photoMap.set(Number(p.post_id), list);
    }
    const count = (r: any) => new Map(rowsOf(r).map(x => [Number(x.post_id), Number(x.n)]));
    const likeN = count(likes), commentN = count(comments);
    const liked = new Set(rowsOf(mine).map(x => Number(x.post_id)));
    return rows.map(r => ({
      id: Number(r.id), kind: r.kind, body: r.body ?? null, data: r.data ?? {},
      createdAt: new Date(r.created_at).toISOString(),
      author: toAuthor({ id: Number(r.user_id), name: r.name, username: r.username ?? null, avatarUpdatedAt: r.avatar_updated_at ? new Date(r.avatar_updated_at) : null }),
      photos: photoMap.get(Number(r.id)) ?? [],
      likes: likeN.get(Number(r.id)) ?? 0, liked: liked.has(Number(r.id)),
      comments: commentN.get(Number(r.id)) ?? 0, mine: Number(r.user_id) === viewerId,
      audience: r.audience === "everyone" ? "everyone" : "followers",
    }));
  }

  const POST_COLS = sql`p."id", p."user_id", p."kind", p."body", p."data", p."audience", p."created_at", u."name", u."username", u."avatar_updated_at"`;

  /**
   * Newest first. `before` is the last post id already shown. With `authorId`:
   * that person's posts the viewer may see. Otherwise `scope` "following" is
   * the viewer's and followed people's posts; "everyone" is all public posts.
   */
  async function feed(viewerId: number, before: number | null, limit: number,
    opts: { authorId?: number; scope?: FeedScope } = {}): Promise<FeedPost[]> {
    await ensure();
    const where = opts.authorId ? sql`p."user_id" = ${opts.authorId} AND ${canView(viewerId)}`
      : opts.scope === "everyone" ? sql`p."audience" = 'everyone' AND ${safe(viewerId)}`
      : sql`p."user_id" IN ${visibleAuthors(viewerId)} AND ${safe(viewerId)}`;
    const r = await db.execute(sql`SELECT ${POST_COLS} FROM "posts" p JOIN "users" u ON u."id" = p."user_id"
      WHERE ${where}
        ${before ? sql`AND p."id" < ${before}` : sql``}
      ORDER BY p."id" DESC LIMIT ${limit}`);
    return hydrate(viewerId, rowsOf(r));
  }

  async function get(viewerId: number, postId: number): Promise<FeedPost | null> {
    if (!(await canSee(viewerId, postId))) return null;
    const r = await db.execute(sql`SELECT ${POST_COLS} FROM "posts" p JOIN "users" u ON u."id" = p."user_id" WHERE p."id" = ${postId}`);
    return (await hydrate(viewerId, rowsOf(r)))[0] ?? null;
  }

  async function create(userId: number, body: string | null, photos: string[], audience: Audience = "followers"): Promise<number> {
    await ensure();
    const text = body?.trim().slice(0, MAX_BODY) || null;
    if (!text && !photos.length) throw new PostError("Write something or add a photo.");
    if (photos.length > MAX_PHOTOS) throw new PostError(`Up to ${MAX_PHOTOS} photos per post.`);
    for (const p of photos) {
      if (typeof p !== "string" || p.length > MAX_PHOTO_CHARS || !PHOTO_RE.test(p)) throw new PostError("One of the photos couldn't be read. Try a different one.");
    }
    return db.transaction(async (tx: any) => {
      const r = await one(sql`INSERT INTO "posts" ("user_id", "kind", "body", "audience") VALUES (${userId}, 'manual', ${text}, ${audience}) RETURNING "id"`, tx);
      const id = Number(r.id);
      for (let i = 0; i < photos.length; i++) {
        await tx.execute(sql`INSERT INTO "post_photos" ("post_id", "idx", "key", "data") VALUES (${id}, ${i}, ${randomBytes(12).toString("hex")}, ${photos[i]})`);
      }
      return id;
    });
  }

  async function prefs(userId: number): Promise<AutoPostPrefs> {
    await ensure();
    const r = await one(sql`SELECT "workouts", "badges", "challenges", "audience" FROM "post_prefs" WHERE "user_id" = ${userId}`);
    return r ? { workouts: !!r.workouts, badges: !!r.badges, challenges: !!r.challenges, audience: r.audience === "everyone" ? "everyone" : "followers" }
      : { ...DEFAULT_AUTO_POST };
  }
  async function setPrefs(userId: number, p: Partial<AutoPostPrefs>): Promise<AutoPostPrefs> {
    const next = { ...(await prefs(userId)), ...p };
    await db.execute(sql`INSERT INTO "post_prefs" ("user_id", "workouts", "badges", "challenges", "audience")
      VALUES (${userId}, ${next.workouts}, ${next.badges}, ${next.challenges}, ${next.audience})
      ON CONFLICT ("user_id") DO UPDATE SET "workouts" = EXCLUDED."workouts", "badges" = EXCLUDED."badges",
        "challenges" = EXCLUDED."challenges", "audience" = EXCLUDED."audience"`);
    return next;
  }

  /** Makes an automatic post once per `ref`, if the user shares that kind of post. Returns the new id or null. */
  async function autoPost(userId: number, kind: Exclude<PostKind, "manual">, ref: string, data: PostData): Promise<number | null> {
    const p = await prefs(userId);
    const on = kind === "recap" ? true : kind === "workout" ? p.workouts : kind === "badges" ? p.badges : p.challenges;
    if (!on) return null;
    const r = await one(sql`INSERT INTO "posts" ("user_id", "kind", "data", "ref", "audience") VALUES (${userId}, ${kind}, ${JSON.stringify(data)}::jsonb, ${ref}, ${p.audience})
      ON CONFLICT ("ref") DO NOTHING RETURNING "id"`);
    return r ? Number(r.id) : null;
  }

  /** Shares a weekly recap (the user asked to). Once per week; returns the post id. */
  async function shareRecap(userId: number, recap: RecapPostData, audience: Audience): Promise<number> {
    await ensure();
    const ref = `recap:${userId}:${recap.start}`;
    const r = await one(sql`INSERT INTO "posts" ("user_id", "kind", "data", "ref", "audience") VALUES (${userId}, 'recap', ${JSON.stringify(recap)}::jsonb, ${ref}, ${audience})
      ON CONFLICT ("ref") DO UPDATE SET "data" = EXCLUDED."data", "audience" = EXCLUDED."audience" RETURNING "id"`);
    return Number(r.id);
  }

  /** Summary of a finished workout, with weights heavier than anything logged before for that exercise. */
  async function workoutSummary(userId: number, workoutId: number): Promise<WorkoutPostData | null> {
    const w = await one(sql`SELECT "id", "name", "duration_minutes", "date"::text AS date FROM "workouts" WHERE "id" = ${workoutId} AND "user_id" = ${userId}`);
    if (!w) return null;
    const sets = rowsOf(await db.execute(sql`SELECT s."exercise_id", e."name", s."reps", s."weight_grams"
      FROM "workout_sets" s JOIN "exercises" e ON e."id" = s."exercise_id"
      WHERE s."workout_id" = ${workoutId} AND NOT coalesce(s."is_warmup", false) AND s."reps" > 0 ORDER BY s."id"`));
    if (!sets.length) return null;
    const byEx = new Map<number, { name: string; sets: number; bestG: number; bestReps: number }>();
    let volumeG = 0;
    for (const s of sets) {
      const g = Number(s.weight_grams) || 0, reps = Number(s.reps);
      volumeG += g * reps;
      const e = byEx.get(Number(s.exercise_id)) ?? { name: s.name, sets: 0, bestG: 0, bestReps: 0 };
      e.sets++;
      if (g > e.bestG || (g === e.bestG && reps > e.bestReps)) { e.bestG = g; e.bestReps = reps; }
      byEx.set(Number(s.exercise_id), e);
    }
    // Previous heaviest per exercise, from every other workout
    const exIds = sql.join([...byEx.keys()].map(id => sql`${id}`), sql`, `);
    const prev = new Map(rowsOf(await db.execute(sql`SELECT s."exercise_id", max(s."weight_grams")::float AS g
      FROM "workout_sets" s JOIN "workouts" w ON w."id" = s."workout_id"
      WHERE w."user_id" = ${userId} AND w."id" <> ${workoutId} AND s."exercise_id" IN (${exIds})
        AND NOT coalesce(s."is_warmup", false) AND s."reps" > 0
      GROUP BY 1`)).map(r => [Number(r.exercise_id), Number(r.g)]));
    const lb = (g: number) => Math.round(g * LBS_PER_GRAM * 10) / 10;
    const exercises = [...byEx.values()];
    const prs = [...byEx.entries()]
      .filter(([id, e]) => e.bestG > 0 && (prev.get(id) ?? 0) > 0 && e.bestG > (prev.get(id) ?? 0) + 1)
      .map(([id, e]) => ({ name: e.name, lbs: lb(e.bestG), reps: e.bestReps, previousLbs: lb(prev.get(id)!) }));
    return {
      workoutId, name: w.name, durationMinutes: w.duration_minutes == null ? null : Number(w.duration_minutes),
      sets: sets.length, volumeLbs: Math.round(volumeG * LBS_PER_GRAM),
      exercises: exercises.map(e => ({ name: e.name, sets: e.sets, bestLbs: lb(e.bestG), bestReps: e.bestReps })),
      prs,
    };
  }

  async function postWorkout(userId: number, workoutId: number): Promise<number | null> {
    await ensure();
    const data = await workoutSummary(userId, workoutId);
    return data ? autoPost(userId, "workout", `workout:${workoutId}`, data) : null;
  }

  async function remove(userId: number, postId: number): Promise<boolean> {
    await ensure();
    const r = await db.execute(sql`DELETE FROM "posts" WHERE "id" = ${postId} AND "user_id" = ${userId} RETURNING "id"`);
    return rowsOf(r).length > 0;
  }

  /** The author changes who can see a post. */
  async function setAudience(userId: number, postId: number, audience: Audience): Promise<boolean> {
    await ensure();
    const r = await db.execute(sql`UPDATE "posts" SET "audience" = ${audience} WHERE "id" = ${postId} AND "user_id" = ${userId} RETURNING "id"`);
    return rowsOf(r).length > 0;
  }

  async function setLike(userId: number, postId: number, on: boolean): Promise<{ likes: number; liked: boolean }> {
    if (!(await canSee(userId, postId))) throw new PostError("Post not found", 404);
    if (on) await db.execute(sql`INSERT INTO "post_likes" ("post_id", "user_id") VALUES (${postId}, ${userId}) ON CONFLICT DO NOTHING`);
    else await db.execute(sql`DELETE FROM "post_likes" WHERE "post_id" = ${postId} AND "user_id" = ${userId}`);
    const n = await one(sql`SELECT count(*)::int AS n FROM "post_likes" WHERE "post_id" = ${postId}`);
    return { likes: Number(n?.n ?? 0), liked: on };
  }

  async function comments(viewerId: number, postId: number): Promise<PostComment[] | null> {
    if (!(await canSee(viewerId, postId))) return null;
    const r = await db.execute(sql`SELECT c."id", c."body", c."created_at", c."user_id", u."name", u."username", u."avatar_updated_at"
      FROM "post_comments" c JOIN "users" u ON u."id" = c."user_id"
      WHERE c."post_id" = ${postId} AND (c."user_id" = ${viewerId} OR (c."hidden_at" IS NULL
        AND NOT ${blockedWith(viewerId, sql`c."user_id"`)}
        AND NOT EXISTS (SELECT 1 FROM "content_reports" r WHERE r."comment_id" = c."id" AND r."reporter_id" = ${viewerId})))
      ORDER BY c."id" LIMIT 300`);
    return rowsOf(r).map(c => ({
      id: Number(c.id), body: c.body, createdAt: new Date(c.created_at).toISOString(),
      author: toAuthor({ id: Number(c.user_id), name: c.name, username: c.username ?? null, avatarUpdatedAt: c.avatar_updated_at ? new Date(c.avatar_updated_at) : null }),
      mine: Number(c.user_id) === viewerId,
    }));
  }

  async function addComment(userId: number, postId: number, body: string): Promise<void> {
    const text = body.trim().slice(0, MAX_COMMENT);
    if (!text) throw new PostError("Write a comment first.");
    if (!(await canSee(userId, postId))) throw new PostError("Post not found", 404);
    await db.execute(sql`INSERT INTO "post_comments" ("post_id", "user_id", "body") VALUES (${postId}, ${userId}, ${text})`);
  }

  /** The comment's author, or the post's author, can delete it. */
  async function deleteComment(userId: number, commentId: number): Promise<boolean> {
    await ensure();
    const r = await db.execute(sql`DELETE FROM "post_comments" c USING "posts" p
      WHERE c."id" = ${commentId} AND p."id" = c."post_id" AND (c."user_id" = ${userId} OR p."user_id" = ${userId}) RETURNING c."id"`);
    return rowsOf(r).length > 0;
  }

  // ── Blocking ──────────────────────────────────────────────────────────────
  /** Blocks someone and ends any follow (or request) between the two. */
  async function block(blockerId: number, blockedId: number): Promise<void> {
    await ensure();
    if (blockerId === blockedId) throw new PostError("You can't block yourself.");
    await db.transaction(async (tx: any) => {
      await tx.execute(sql`INSERT INTO "user_blocks" ("blocker_id", "blocked_id") VALUES (${blockerId}, ${blockedId}) ON CONFLICT DO NOTHING`);
      await tx.execute(sql`DELETE FROM "friendships" WHERE ("user_id" = ${blockerId} AND "friend_id" = ${blockedId}) OR ("user_id" = ${blockedId} AND "friend_id" = ${blockerId})`);
    });
  }
  async function unblock(blockerId: number, blockedId: number): Promise<void> {
    await ensure();
    await db.execute(sql`DELETE FROM "user_blocks" WHERE "blocker_id" = ${blockerId} AND "blocked_id" = ${blockedId}`);
  }
  /** People this user has blocked. */
  async function blocked(userId: number): Promise<PostAuthor[]> {
    await ensure();
    const r = await db.execute(sql`SELECT u."id", u."name", u."username", u."avatar_updated_at" FROM "user_blocks" b
      JOIN "users" u ON u."id" = b."blocked_id" WHERE b."blocker_id" = ${userId} ORDER BY b."created_at" DESC`);
    return rowsOf(r).map(u => toAuthor({ id: Number(u.id), name: u.name, username: u.username ?? null, avatarUpdatedAt: u.avatar_updated_at ? new Date(u.avatar_updated_at) : null }));
  }
  /** Everyone this user has blocked or been blocked by. */
  async function blockedEither(userId: number): Promise<Set<number>> {
    await ensure();
    const r = await db.execute(sql`SELECT "blocked_id" AS id FROM "user_blocks" WHERE "blocker_id" = ${userId}
      UNION SELECT "blocker_id" FROM "user_blocks" WHERE "blocked_id" = ${userId}`);
    return new Set(rowsOf(r).map(x => Number(x.id)));
  }
  async function isBlocked(a: number, b: number): Promise<boolean> {
    return (await blockedEither(a)).has(b);
  }

  // ── Reports ───────────────────────────────────────────────────────────────
  /**
   * Reports a post, or a comment on it. The reporter stops seeing it at once;
   * after REPORT_HIDE_AT different people report it, it's hidden for everyone
   * but its author until an admin looks. Returns whether this report is the
   * first on the item, and whether it's now hidden.
   */
  async function report(reporterId: number, t: { postId: number; commentId?: number | null }, reason: ReportReason, details: string | null): Promise<{ first: boolean; hidden: boolean }> {
    await ensure();
    if (!REPORT_REASONS.some(x => x.key === reason)) throw new PostError("Choose a reason.");
    const note = details?.trim().slice(0, 500) || null;
    const commentId = t.commentId ?? null;
    const target = commentId ? sql`"comment_id" = ${commentId}` : sql`"post_id" = ${t.postId} AND "comment_id" IS NULL`;
    // Reporting again is a no-op (the reporter no longer sees it anyway)
    if (await one(sql`SELECT 1 AS x FROM "content_reports" WHERE ${target} AND "reporter_id" = ${reporterId}`)) return { first: false, hidden: false };
    let authorId: number;
    if (commentId) {
      const c = await one(sql`SELECT "user_id", "post_id" FROM "post_comments" WHERE "id" = ${commentId}`);
      if (!c || Number(c.post_id) !== t.postId || !(await canSee(reporterId, t.postId))) throw new PostError("Comment not found", 404);
      authorId = Number(c.user_id);
    } else {
      const p = await one(sql`SELECT "user_id" FROM "posts" WHERE "id" = ${t.postId}`);
      if (!p || !(await canSee(reporterId, t.postId))) throw new PostError("Post not found", 404);
      authorId = Number(p.user_id);
    }
    if (authorId === reporterId) throw new PostError("You can't report your own post.");
    const inserted = rowsOf(await db.execute(sql`INSERT INTO "content_reports" ("reporter_id", "post_id", "comment_id", "reason", "details")
      VALUES (${reporterId}, ${t.postId}, ${commentId}, ${reason}, ${note}) ON CONFLICT DO NOTHING RETURNING "id"`)).length > 0;
    const n = Number((await one(sql`SELECT count(DISTINCT "reporter_id")::int AS n FROM "content_reports" WHERE ${target} AND "resolved_at" IS NULL`))?.n ?? 0);
    let hidden = false;
    if (n >= REPORT_HIDE_AT) {
      const table = commentId ? sql`"post_comments"` : sql`"posts"`;
      const r = await db.execute(sql`UPDATE ${table} SET "hidden_at" = now() WHERE "id" = ${commentId ?? t.postId} AND "hidden_at" IS NULL RETURNING "id"`);
      hidden = rowsOf(r).length > 0;
    }
    return { first: inserted && n === 1, hidden };
  }

  /** Open reports for admins, newest first, one entry per post or comment. */
  async function openReports(adminId: number): Promise<ReportItem[]> {
    await ensure();
    const groups = rowsOf(await db.execute(sql`SELECT r."post_id", r."comment_id", count(*)::int AS n,
        array_agg(r."reason") AS reasons, array_agg(r."details") AS details, max(r."created_at") AS last
      FROM "content_reports" r WHERE r."resolved_at" IS NULL
      GROUP BY r."post_id", r."comment_id" ORDER BY max(r."created_at") DESC LIMIT 100`));
    if (!groups.length) return [];
    const postIds = [...new Set(groups.map(g => Number(g.post_id)))];
    const postRows = rowsOf(await db.execute(sql`SELECT ${POST_COLS}, p."hidden_at" FROM "posts" p JOIN "users" u ON u."id" = p."user_id"
      WHERE p."id" IN (${sql.join(postIds.map(id => sql`${id}`), sql`, `)})`));
    const postsById = new Map((await hydrate(adminId, postRows)).map(p => [p.id, p]));
    const hiddenPost = new Set(postRows.filter(r => r.hidden_at).map(r => Number(r.id)));
    const commentIds = groups.filter(g => g.comment_id).map(g => Number(g.comment_id));
    const commentRows = commentIds.length ? rowsOf(await db.execute(sql`SELECT c."id", c."body", c."created_at", c."hidden_at", c."user_id", u."name", u."username", u."avatar_updated_at"
      FROM "post_comments" c JOIN "users" u ON u."id" = c."user_id" WHERE c."id" IN (${sql.join(commentIds.map(id => sql`${id}`), sql`, `)})`)) : [];
    const commentsById = new Map(commentRows.map(c => [Number(c.id), c]));
    return groups.flatMap(g => {
      const post = postsById.get(Number(g.post_id));
      if (!post) return [];
      const c = g.comment_id ? commentsById.get(Number(g.comment_id)) : null;
      if (g.comment_id && !c) return [];
      const counts = new Map<string, number>();
      for (const r of g.reasons as string[]) counts.set(r, (counts.get(r) ?? 0) + 1);
      return [{
        postId: post.id, commentId: c ? Number(c.id) : null, reports: Number(g.n),
        reasons: [...counts.entries()].map(([reason, n]) => ({ reason: reason as ReportReason, n })).sort((a, b) => b.n - a.n),
        details: (g.details as (string | null)[]).filter((d): d is string => !!d),
        lastAt: new Date(g.last).toISOString(),
        hidden: c ? !!c.hidden_at : hiddenPost.has(post.id),
        post,
        comment: c ? { id: Number(c.id), body: c.body, author: toAuthor({ id: Number(c.user_id), name: c.name, username: c.username ?? null, avatarUpdatedAt: c.avatar_updated_at ? new Date(c.avatar_updated_at) : null }) } : null,
      }];
    });
  }

  /** An admin removes the reported post/comment, or keeps it (un-hiding it). */
  async function resolveReport(t: { postId: number; commentId?: number | null }, action: "remove" | "keep"): Promise<void> {
    await ensure();
    const commentId = t.commentId ?? null;
    if (action === "remove") {
      // Reports go with it (ON DELETE CASCADE)
      if (commentId) await db.execute(sql`DELETE FROM "post_comments" WHERE "id" = ${commentId}`);
      else await db.execute(sql`DELETE FROM "posts" WHERE "id" = ${t.postId}`);
      return;
    }
    await db.transaction(async (tx: any) => {
      if (commentId) await tx.execute(sql`UPDATE "post_comments" SET "hidden_at" = NULL WHERE "id" = ${commentId}`);
      else await tx.execute(sql`UPDATE "posts" SET "hidden_at" = NULL WHERE "id" = ${t.postId}`);
      const target = commentId ? sql`"comment_id" = ${commentId}` : sql`"post_id" = ${t.postId} AND "comment_id" IS NULL`;
      await tx.execute(sql`UPDATE "content_reports" SET "resolved_at" = now(), "resolution" = 'kept' WHERE ${target} AND "resolved_at" IS NULL`);
    });
  }

  async function photo(photoId: number, key: string): Promise<string | null> {
    await ensure();
    const r = await one(sql`SELECT "data" FROM "post_photos" WHERE "id" = ${photoId} AND "key" = ${key}`);
    return r?.data ?? null;
  }

  return { ensure, feed, get, create, prefs, setPrefs, autoPost, postWorkout, workoutSummary, shareRecap, remove, setAudience, setLike, comments, addComment, deleteComment, photo,
    block, unblock, blocked, blockedEither, isBlocked, report, openReports, resolveReport };
}
