/**
 * Challenges between friends (see shared/challenges.ts for the rules).
 *
 * Tables are created on first use. Members' scores are read live from their
 * logged workouts, sets, steps and runs, so nothing here needs updating when
 * someone logs something.
 *
 * Takes the drizzle db as a parameter so it can be tested against a scratch
 * Postgres.
 */
import { sql, type SQL } from "drizzle-orm";
import { randomInt } from "crypto";
import {
  CODE_ALPHABET, CODE_LENGTH, MAX_MEMBERS, elapsedDays, keysAhead, standings,
  type Challenge, type ChallengeDetail, type ChallengeDuo, type ChallengeMetric, type NewChallenge,
} from "../../shared/challenges.js";

const rowsOf = (r: any): any[] => r?.rows ?? [];
const GRAMS_PER_LB = 453.59237;

/** A member's public details, without the photo address (the routes add it). */
export interface MemberRow {
  id: number; name: string; username: string | null; avatarUpdatedAt: Date | null;
  duoId: number | null; joinedAt: string;
}

export class ChallengeError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export type JoinDuo = { mode: "new"; name?: string | null } | { mode: "join"; duoId: number };

const toChallenge = (r: any): Challenge => ({
  id: Number(r.id), code: r.code, name: r.name, description: r.description ?? null, format: r.format,
  startDate: r.start_date, endDate: r.end_date, ownerId: Number(r.owner_id), metrics: r.metrics ?? [],
});

const idList = (ids: number[]) => sql.join(ids.map(id => sql`${id}`), sql`, `);

export function challengeOps(db: any) {
  let ready: Promise<void> | null = null;
  const ensure = (): Promise<void> => {
    ready ??= (async () => {
      await db.execute(sql`CREATE TABLE IF NOT EXISTS "challenges" (
        "id" serial PRIMARY KEY NOT NULL,
        "code" text NOT NULL,
        "name" text NOT NULL,
        "description" text,
        "format" text NOT NULL,
        "start_date" date NOT NULL,
        "end_date" date NOT NULL,
        "owner_id" integer NOT NULL REFERENCES "users"("id"),
        "metrics" jsonb NOT NULL,
        "created_at" timestamp DEFAULT now() NOT NULL
      )`);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS "challenges_code_idx" ON "challenges" ("code")`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS "challenge_duos" (
        "id" serial PRIMARY KEY NOT NULL,
        "challenge_id" integer NOT NULL REFERENCES "challenges"("id") ON DELETE CASCADE,
        "name" text
      )`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS "challenge_members" (
        "challenge_id" integer NOT NULL REFERENCES "challenges"("id") ON DELETE CASCADE,
        "user_id" integer NOT NULL REFERENCES "users"("id"),
        "duo_id" integer REFERENCES "challenge_duos"("id") ON DELETE SET NULL,
        "joined_at" timestamp DEFAULT now() NOT NULL,
        "last_ahead" jsonb,
        PRIMARY KEY ("challenge_id", "user_id")
      )`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS "challenge_members_user_idx" ON "challenge_members" ("user_id")`);
      // Who was ahead when we last sent this member a "passed you" notification
      await db.execute(sql`ALTER TABLE "challenge_members" ADD COLUMN IF NOT EXISTS "notified_ahead" jsonb`);
    })().catch((err) => { ready = null; throw err; });
    return ready;
  };

  const one = async (q: SQL, tx: any = db) => rowsOf(await tx.execute(q))[0] as any;

  async function getChallenge(id: number, tx: any = db): Promise<Challenge | null> {
    const r = await one(sql`SELECT "id", "code", "name", "description", "format", "start_date"::text AS start_date,
      "end_date"::text AS end_date, "owner_id", "metrics" FROM "challenges" WHERE "id" = ${id}`, tx);
    return r ? toChallenge(r) : null;
  }

  async function newCode(tx: any): Promise<string> {
    for (let attempt = 0; attempt < 20; attempt++) {
      let code = "";
      for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
      if (!(await one(sql`SELECT 1 AS x FROM "challenges" WHERE "code" = ${code}`, tx))) return code;
    }
    throw new Error("Couldn't make a unique challenge code");
  }

  /** Adds a user to a challenge (inside a transaction). For duos, puts them in a new or open pair. */
  async function addMember(tx: any, c: Challenge, userId: number, duo: JoinDuo | null) {
    const count = await one(sql`SELECT count(*)::int AS n FROM "challenge_members" WHERE "challenge_id" = ${c.id}`, tx);
    if (Number(count?.n ?? 0) >= MAX_MEMBERS) throw new ChallengeError(`This challenge is full (${MAX_MEMBERS} people).`);
    let duoId: number | null = null;
    if (c.format === "duos") {
      if (duo?.mode === "join") {
        // Lock the pair so two people can't take the last spot at once
        const row = await one(sql`SELECT "id" FROM "challenge_duos" WHERE "id" = ${duo.duoId} AND "challenge_id" = ${c.id} FOR UPDATE`, tx);
        if (!row) throw new ChallengeError("That pair isn't in this challenge.");
        const n = await one(sql`SELECT count(*)::int AS n FROM "challenge_members" WHERE "duo_id" = ${duo.duoId}`, tx);
        if (Number(n?.n ?? 0) >= 2) throw new ChallengeError("That pair already has two people.");
        duoId = duo.duoId;
      } else {
        const name = duo?.mode === "new" && duo.name ? String(duo.name).trim().slice(0, 30) || null : null;
        duoId = Number((await one(sql`INSERT INTO "challenge_duos" ("challenge_id", "name") VALUES (${c.id}, ${name}) RETURNING "id"`, tx)).id);
      }
    }
    await tx.execute(sql`INSERT INTO "challenge_members" ("challenge_id", "user_id", "duo_id") VALUES (${c.id}, ${userId}, ${duoId})`);
  }

  async function create(userId: number, input: NewChallenge): Promise<Challenge> {
    await ensure();
    return db.transaction(async (tx: any) => {
      const code = await newCode(tx);
      const r = await one(sql`INSERT INTO "challenges" ("code", "name", "description", "format", "start_date", "end_date", "owner_id", "metrics")
        VALUES (${code}, ${input.name}, ${input.description ?? null}, ${input.format}, ${input.startDate}, ${input.endDate}, ${userId}, ${JSON.stringify(input.metrics)}::jsonb)
        RETURNING "id"`, tx);
      const c = (await getChallenge(Number(r.id), tx))!;
      await addMember(tx, c, userId, c.format === "duos" ? { mode: "new", name: input.duoName ?? null } : null);
      return c;
    });
  }

  async function isMember(challengeId: number, userId: number): Promise<boolean> {
    await ensure();
    return !!(await one(sql`SELECT 1 AS x FROM "challenge_members" WHERE "challenge_id" = ${challengeId} AND "user_id" = ${userId}`));
  }

  async function members(challengeId: number): Promise<MemberRow[]> {
    const r = await db.execute(sql`SELECT u."id", u."name", u."username", u."avatar_updated_at", m."duo_id", m."joined_at"
      FROM "challenge_members" m JOIN "users" u ON u."id" = m."user_id"
      WHERE m."challenge_id" = ${challengeId} ORDER BY m."joined_at", u."id"`);
    return rowsOf(r).map(x => ({
      id: Number(x.id), name: x.name, username: x.username ?? null,
      avatarUpdatedAt: x.avatar_updated_at ? new Date(x.avatar_updated_at) : null,
      duoId: x.duo_id == null ? null : Number(x.duo_id), joinedAt: new Date(x.joined_at).toISOString(),
    }));
  }

  async function duos(challengeId: number, memberRows: MemberRow[]): Promise<ChallengeDuo[]> {
    const r = await db.execute(sql`SELECT "id", "name" FROM "challenge_duos" WHERE "challenge_id" = ${challengeId} ORDER BY "id"`);
    return rowsOf(r).map(x => ({
      id: Number(x.id), name: x.name ?? null,
      memberIds: memberRows.filter(m => m.duoId === Number(x.id)).map(m => m.id),
    }));
  }

  /** Each user's value per day for one metric: Map<userId, Map<date, value>>. */
  async function dailyValues(m: ChallengeMetric, userIds: number[], start: string, end: string): Promise<Map<number, Map<string, number>>> {
    const out = new Map<number, Map<string, number>>();
    if (!userIds.length || end < start) return out;
    const add = (u: number, d: string, v: number) => {
      let byDay = out.get(u); if (!byDay) out.set(u, byDay = new Map());
      byDay.set(d, (byDay.get(d) ?? 0) + v);
    };
    const ids = idList(userIds);
    const notWarmup = sql`NOT coalesce(s."is_warmup", false)`;
    let q: SQL | null = null;
    switch (m.kind) {
      case "workouts":
        // A workout counts once it has a working set in it
        q = sql`SELECT w."user_id" AS u, w."date"::text AS d, count(*)::float AS v FROM "workouts" w
          WHERE w."user_id" IN (${ids}) AND w."date" BETWEEN ${start} AND ${end}
            AND EXISTS (SELECT 1 FROM "workout_sets" s WHERE s."workout_id" = w."id" AND ${notWarmup} AND s."reps" > 0)
          GROUP BY 1, 2`;
        break;
      case "reps":
        q = sql`SELECT w."user_id" AS u, w."date"::text AS d, sum(s."reps")::float AS v
          FROM "workout_sets" s JOIN "workouts" w ON w."id" = s."workout_id"
          WHERE w."user_id" IN (${ids}) AND w."date" BETWEEN ${start} AND ${end}
            AND s."exercise_id" = ${m.exerciseId ?? 0} AND ${notWarmup} AND s."reps" > 0
          GROUP BY 1, 2`;
        break;
      case "volume":
        q = sql`SELECT w."user_id" AS u, w."date"::text AS d, (sum(s."reps" * s."weight_grams") / ${GRAMS_PER_LB})::float AS v
          FROM "workout_sets" s JOIN "workouts" w ON w."id" = s."workout_id"
          WHERE w."user_id" IN (${ids}) AND w."date" BETWEEN ${start} AND ${end}
            AND ${notWarmup} AND s."reps" > 0 AND s."weight_grams" > 0
          GROUP BY 1, 2`;
        break;
      case "steps":
        if (!(await tableExists("daily_activity"))) return out;
        q = sql`SELECT "user_id" AS u, "date"::text AS d, sum("steps")::float AS v FROM "daily_activity"
          WHERE "user_id" IN (${ids}) AND "date" BETWEEN ${start} AND ${end} AND "date" > '2000-01-01' AND "steps" > 0
          GROUP BY 1, 2`;
        break;
      case "distance": {
        // Per day, the bigger of the synced total and the logged runs/walks (same as the distance leaderboard)
        const [hasDevice, hasLogged] = await Promise.all([tableExists("daily_activity"), tableExists("distance_entries")]);
        if (!hasDevice && !hasLogged) return out;
        const device = hasDevice ? sql`SELECT "user_id" AS u, "date" AS d, coalesce("distance_m", 0)::float AS dev, 0::float AS log FROM "daily_activity"
          WHERE "user_id" IN (${ids}) AND "date" BETWEEN ${start} AND ${end} AND "date" > '2000-01-01'` : null;
        const logged = hasLogged ? sql`SELECT "user_id" AS u, "date" AS d, 0::float AS dev, "meters"::float AS log FROM "distance_entries"
          WHERE "user_id" IN (${ids}) AND "date" BETWEEN ${start} AND ${end}` : null;
        const union = device && logged ? sql`${device} UNION ALL ${logged}` : (device ?? logged)!;
        q = sql`SELECT u, d::text AS d, greatest(sum(dev), sum(log))::float AS v FROM (${union}) x GROUP BY u, d HAVING greatest(sum(dev), sum(log)) > 0`;
        break;
      }
    }
    if (!q) return out;
    for (const r of rowsOf(await db.execute(q))) add(Number(r.u), String(r.d), Number(r.v) || 0);
    return out;
  }

  const tablesSeen = new Map<string, boolean>();
  async function tableExists(name: string): Promise<boolean> {
    if (tablesSeen.get(name)) return true;
    const r = await one(sql`SELECT to_regclass(${name}) IS NOT NULL AS ok`);
    const ok = !!r?.ok;
    if (ok) tablesSeen.set(name, true);
    return ok;
  }

  /**
   * Everything the challenge screen needs. `markSeen` records who's ahead of
   * the viewer, so "X passed you" is only shown once.
   */
  async function detail(challengeId: number, viewerId: number, today: string, markSeen: boolean):
    Promise<{ detail: Omit<ChallengeDetail, "members"> & { memberRows: MemberRow[] } } | null> {
    await ensure();
    const c = await getChallenge(challengeId);
    if (!c) return null;
    const memberRows = await members(challengeId);
    if (!memberRows.some(m => m.id === viewerId)) return null;
    const duoRows = await duos(challengeId, memberRows);
    const days = elapsedDays(c, today);
    const ids = memberRows.map(m => m.id);
    const values: ChallengeDetail["values"] = {};
    await Promise.all(c.metrics.map(async (m, i) => {
      const byUser = days.length ? await dailyValues(m, ids, days[0], days[days.length - 1]) : new Map();
      values[i] = {};
      for (const id of ids) values[i][id] = days.map(d => byUser.get(id)?.get(d) ?? 0);
    }));

    // Who moved ahead of me since I last looked
    const base = { challenge: c, duos: duoRows, days, values, me: viewerId, today };
    const named = { ...base, members: memberRows.map(m => ({ ...m, avatarUrl: null, initials: "", color: "" })) };
    const ahead = keysAhead(named);
    const seenRow = await one(sql`SELECT "last_ahead" FROM "challenge_members" WHERE "challenge_id" = ${challengeId} AND "user_id" = ${viewerId}`);
    const before: string[] | null = Array.isArray(seenRow?.last_ahead) ? seenRow.last_ahead : null;
    const names = new Map(standings(named, 0).map(s => [s.key, s.name]));
    const passedBy = before && days.length ? ahead.filter(k => !before.includes(k)).map(k => names.get(k)!).filter(Boolean) : [];
    if (markSeen) {
      await db.execute(sql`UPDATE "challenge_members" SET "last_ahead" = ${JSON.stringify(ahead)}::jsonb
        WHERE "challenge_id" = ${challengeId} AND "user_id" = ${viewerId}`);
    }
    return { detail: { ...base, passedBy, memberRows } };
  }

  /** Ids of the user's challenges, newest first. */
  async function listIds(userId: number): Promise<number[]> {
    await ensure();
    const r = await db.execute(sql`SELECT c."id" FROM "challenges" c JOIN "challenge_members" m ON m."challenge_id" = c."id"
      WHERE m."user_id" = ${userId} ORDER BY c."end_date" DESC, c."id" DESC LIMIT 100`);
    return rowsOf(r).map(x => Number(x.id));
  }

  /** What someone sees before joining with a code. */
  async function preview(code: string) {
    await ensure();
    const r = await one(sql`SELECT "id" FROM "challenges" WHERE "code" = ${code.toUpperCase()}`);
    if (!r) return null;
    const c = (await getChallenge(Number(r.id)))!;
    const memberRows = await members(c.id);
    const duoRows = await duos(c.id, memberRows);
    const owner = await one(sql`SELECT "name" FROM "users" WHERE "id" = ${c.ownerId}`);
    return { challenge: c, memberRows, duos: duoRows, ownerName: owner?.name ?? null };
  }

  async function join(code: string, userId: number, duo: JoinDuo | null, today: string): Promise<Challenge> {
    await ensure();
    return db.transaction(async (tx: any) => {
      const r = await one(sql`SELECT "id" FROM "challenges" WHERE "code" = ${code.toUpperCase()} FOR UPDATE`, tx);
      if (!r) throw new ChallengeError("No challenge has that code.", 404);
      const c = (await getChallenge(Number(r.id), tx))!;
      if (c.endDate < today) throw new ChallengeError("That challenge has already ended.");
      if (await one(sql`SELECT 1 AS x FROM "challenge_members" WHERE "challenge_id" = ${c.id} AND "user_id" = ${userId}`, tx)) return c;
      await addMember(tx, c, userId, duo);
      return c;
    });
  }

  /** Moves a member of a duos challenge to a new or open pair. */
  async function switchDuo(challengeId: number, userId: number, duo: JoinDuo): Promise<void> {
    await ensure();
    await db.transaction(async (tx: any) => {
      const c = await getChallenge(challengeId, tx);
      if (!c || c.format !== "duos") throw new ChallengeError("This challenge doesn't have pairs.");
      const mine = await one(sql`SELECT "duo_id" FROM "challenge_members" WHERE "challenge_id" = ${challengeId} AND "user_id" = ${userId} FOR UPDATE`, tx);
      if (!mine) throw new ChallengeError("You're not in this challenge.", 404);
      if (duo.mode === "join" && Number(mine.duo_id) === duo.duoId) return;
      await tx.execute(sql`DELETE FROM "challenge_members" WHERE "challenge_id" = ${challengeId} AND "user_id" = ${userId}`);
      await addMember(tx, c, userId, duo);
      await dropEmptyDuos(tx, challengeId);
    });
  }

  async function dropEmptyDuos(tx: any, challengeId: number) {
    await tx.execute(sql`DELETE FROM "challenge_duos" d WHERE d."challenge_id" = ${challengeId}
      AND NOT EXISTS (SELECT 1 FROM "challenge_members" m WHERE m."duo_id" = d."id")`);
  }

  async function renameDuo(challengeId: number, userId: number, name: string | null): Promise<void> {
    await ensure();
    const mine = await one(sql`SELECT "duo_id" FROM "challenge_members" WHERE "challenge_id" = ${challengeId} AND "user_id" = ${userId}`);
    if (!mine?.duo_id) throw new ChallengeError("You're not in a pair.");
    await db.execute(sql`UPDATE "challenge_duos" SET "name" = ${name} WHERE "id" = ${Number(mine.duo_id)}`);
  }

  /** Leaves a challenge. The owner's role passes to the next person; the last one out deletes it. */
  async function leave(challengeId: number, userId: number): Promise<void> {
    await ensure();
    await db.transaction(async (tx: any) => {
      const c = await getChallenge(challengeId, tx);
      if (!c) return;
      await tx.execute(sql`DELETE FROM "challenge_members" WHERE "challenge_id" = ${challengeId} AND "user_id" = ${userId}`);
      await dropEmptyDuos(tx, challengeId);
      const next = await one(sql`SELECT "user_id" FROM "challenge_members" WHERE "challenge_id" = ${challengeId} ORDER BY "joined_at", "user_id" LIMIT 1`, tx);
      if (!next) await tx.execute(sql`DELETE FROM "challenges" WHERE "id" = ${challengeId}`);
      else if (c.ownerId === userId) await tx.execute(sql`UPDATE "challenges" SET "owner_id" = ${Number(next.user_id)} WHERE "id" = ${challengeId}`);
    });
  }

  /** Owner only: takes someone else out of the challenge. */
  async function removeMember(challengeId: number, ownerId: number, memberId: number): Promise<void> {
    await ensure();
    const c = await getChallenge(challengeId);
    if (!c) throw new ChallengeError("Challenge not found.", 404);
    if (c.ownerId !== ownerId) throw new ChallengeError("Only the person who made the challenge can remove people.", 403);
    if (memberId === ownerId) throw new ChallengeError("Use Leave to leave your own challenge.");
    await db.transaction(async (tx: any) => {
      await tx.execute(sql`DELETE FROM "challenge_members" WHERE "challenge_id" = ${challengeId} AND "user_id" = ${memberId}`);
      await dropEmptyDuos(tx, challengeId);
    });
  }

  /** After a block: takes the blocked person out of challenges the blocker made. */
  async function removeFromOwned(ownerId: number, memberId: number): Promise<void> {
    await ensure();
    const r = await db.execute(sql`SELECT c."id" FROM "challenges" c JOIN "challenge_members" m ON m."challenge_id" = c."id"
      WHERE c."owner_id" = ${ownerId} AND m."user_id" = ${memberId}`);
    for (const row of rowsOf(r)) await removeMember(Number(row.id), ownerId, memberId);
  }

  /** Member ids of a challenge. */
  async function memberIds(challengeId: number): Promise<number[]> {
    await ensure();
    return rowsOf(await db.execute(sql`SELECT "user_id" FROM "challenge_members" WHERE "challenge_id" = ${challengeId}`)).map(x => Number(x.user_id));
  }

  /** Ids of the user's challenges that are on today. */
  async function activeIds(userId: number, today: string): Promise<number[]> {
    await ensure();
    const r = await db.execute(sql`SELECT c."id" FROM "challenges" c JOIN "challenge_members" m ON m."challenge_id" = c."id"
      WHERE m."user_id" = ${userId} AND c."start_date" <= ${today}::date AND c."end_date" >= ${today}::date`);
    return rowsOf(r).map(x => Number(x.id));
  }

  /**
   * Names of people (or pairs) who have moved ahead of `userId` since we last
   * told them, for "X passed you" notifications. Remembers what it told them.
   */
  async function newlyAhead(challengeId: number, userId: number, today: string): Promise<{ challenge: Challenge; who: string[] } | null> {
    const d = await detail(challengeId, userId, today, false);
    if (!d || !d.detail.days.length) return null;
    const named = { ...d.detail, members: d.detail.memberRows.map(m => ({ ...m, avatarUrl: null, initials: "", color: "" })) } as any;
    const ahead = keysAhead(named);
    const row = await one(sql`SELECT "notified_ahead", "last_ahead" FROM "challenge_members" WHERE "challenge_id" = ${challengeId} AND "user_id" = ${userId}`);
    const before: string[] | null = Array.isArray(row?.notified_ahead) ? row.notified_ahead : Array.isArray(row?.last_ahead) ? row.last_ahead : null;
    await db.execute(sql`UPDATE "challenge_members" SET "notified_ahead" = ${JSON.stringify(ahead)}::jsonb
      WHERE "challenge_id" = ${challengeId} AND "user_id" = ${userId}`);
    if (!before) return null;
    const names = new Map(standings(named, 0).map((s: any) => [s.key, s.name]));
    const who = ahead.filter(k => !before.includes(k)).map(k => names.get(k)!).filter(Boolean);
    return { challenge: d.detail.challenge, who };
  }

  /** Owner only: name, description and end date. */
  async function update(challengeId: number, userId: number, values: { name?: string; description?: string | null; endDate?: string }): Promise<void> {
    await ensure();
    const c = await getChallenge(challengeId);
    if (!c) throw new ChallengeError("Challenge not found.", 404);
    if (c.ownerId !== userId) throw new ChallengeError("Only the person who made the challenge can change it.", 403);
    await db.execute(sql`UPDATE "challenges" SET
      "name" = ${values.name ?? c.name},
      "description" = ${values.description === undefined ? c.description : values.description},
      "end_date" = ${values.endDate ?? c.endDate}
      WHERE "id" = ${challengeId}`);
  }

  async function remove(challengeId: number, userId: number): Promise<void> {
    await ensure();
    const c = await getChallenge(challengeId);
    if (!c) return;
    if (c.ownerId !== userId) throw new ChallengeError("Only the person who made the challenge can delete it.", 403);
    await db.execute(sql`DELETE FROM "challenges" WHERE "id" = ${challengeId}`);
  }

  return { create, isMember, detail, listIds, removeMember, removeFromOwned, memberIds, activeIds, newlyAhead, preview, join, switchDuo, renameDuo, leave, update, remove, getChallenge: async (id: number) => { await ensure(); return getChallenge(id); } };
}
