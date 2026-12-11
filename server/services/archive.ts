/**
 * Fresh start archives.
 *
 * A fresh start moves the user's history (workouts, food, weigh-ins, photos,
 * goals, badges, coach plans, daily activity…) into `archived_rows`, one JSON
 * row per original row, then deletes the originals, all in one transaction.
 * Restoring puts the rows back with their original ids (serial ids are never
 * reused, so they can't clash). Where newer data exists for the same day or
 * badge, the newer data wins.
 *
 * Never archived: account, profile, friends, messages, routines, custom foods
 * and exercises, saved meals, nutrition targets, settings and goals rows.
 *
 * Takes the drizzle db as a parameter so it can be tested against a scratch
 * Postgres.
 */
import { sql, type SQL } from "drizzle-orm";

export interface ArchiveSummary {
  firstDate: string | null; lastDate: string | null;
  workouts: number; volumeLbs: number; foodDays: number; weighIns: number;
  startWeightLbs: number | null; startWeightDate: string | null;
  endWeightLbs: number | null; endWeightDate: string | null;
  photos: number; badges: number; goals: number;
  topLifts: { name: string; bestLbs: number; sessions: number }[];
  /** Rows archived per table */
  rows: Record<string, number>;
}
export interface DataArchive { id: number; createdAt: string; summary: ArchiveSummary }

type ArchiveSpec = {
  table: string;
  /** Which of the table's rows (alias t) belong to the user's history. */
  where: (userId: number, today: string) => SQL;
  /** Row to restore (alias r = archived_rows), e.g. with a dangling reference cleared. */
  restoreRow?: SQL;
  restoreWhere?: (userId: number) => SQL;
};

const byUser = (userId: number) => sql`t."user_id" = ${userId}`;
/** Clears `col` when the row it points to in `refTable` no longer exists. */
const keepRef = (col: string, refTable: string) => sql`CASE WHEN r."row"->>${col} IS NULL
  OR EXISTS (SELECT 1 FROM ${sql.identifier(refTable)} x WHERE x."id" = (r."row"->>${col})::int)
  THEN r."row" ELSE jsonb_set(r."row", ${`{${col}}`}::text[], 'null'::jsonb) END`;

// Restore order: parents before children
const ARCHIVE_SPECS: ArchiveSpec[] = [
  { table: "goals", where: byUser },
  { table: "body_measurements", where: byUser },
  { table: "progress_photos", where: byUser },
  { table: "food_log", where: byUser, restoreRow: keepRef("food_item_id", "food_items") },
  { table: "water_log", where: byUser },
  { table: "supplement_log", where: byUser },
  { table: "heart_rate_log", where: byUser },
  { table: "workouts", where: byUser, restoreRow: keepRef("template_id", "workout_templates") },
  {
    table: "workout_sets",
    where: (u) => sql`t."workout_id" IN (SELECT "id" FROM "workouts" WHERE "user_id" = ${u})`,
    restoreWhere: () => sql`EXISTS (SELECT 1 FROM "exercises" e WHERE e."id" = (r."row"->>'exercise_id')::int)
      AND EXISTS (SELECT 1 FROM "workouts" w WHERE w."id" = (r."row"->>'workout_id')::int)`,
  },
  { table: "ai_coach_plans", where: byUser },
  {
    table: "user_badges", where: byUser,
    restoreWhere: (u) => sql`NOT EXISTS (SELECT 1 FROM "user_badges" b WHERE b."user_id" = ${u} AND b."badge_id" = r."row"->>'badge_id')`,
  },
  // The 2000-01-01 row holds the step/sleep/workout goals: keep it
  { table: "daily_activity", where: (u) => sql`t."user_id" = ${u} AND t."date" > '2000-01-01'` },
  { table: "distance_entries", where: byUser },
  // Past to-dos only; upcoming ones stay on the schedule
  { table: "tasks", where: (u, today) => sql`t."user_id" = ${u} AND t."date" < ${today}` },
];

const rowsOf = (r: any): any[] => r?.rows ?? [];
const toIso = (v: unknown) => new Date(v as any).toISOString();

export function archiveOps(db: any) {
  let ready: Promise<void> | null = null;
  const ensure = (): Promise<void> => {
    ready ??= (async () => {
      await db.execute(sql`CREATE TABLE IF NOT EXISTS "data_archives" (
        "id" serial PRIMARY KEY NOT NULL,
        "user_id" integer NOT NULL REFERENCES "users"("id"),
        "created_at" timestamp DEFAULT now() NOT NULL,
        "summary" jsonb NOT NULL
      )`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS "data_archives_user_idx" ON "data_archives" ("user_id")`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS "archived_rows" (
        "archive_id" integer NOT NULL REFERENCES "data_archives"("id") ON DELETE CASCADE,
        "table_name" text NOT NULL,
        "row" jsonb NOT NULL
      )`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS "archived_rows_archive_idx" ON "archived_rows" ("archive_id", "table_name")`);
    })().catch((err) => { ready = null; throw err; });
    return ready;
  };

  /** The archive tables that exist in this database (one that was never created is skipped). */
  const specs = async (q: any): Promise<ArchiveSpec[]> => {
    const have = new Set(rowsOf(await q.execute(sql`SELECT "table_name" FROM information_schema.tables WHERE "table_schema" = current_schema()`)).map(x => String(x.table_name)));
    return ARCHIVE_SPECS.filter(s => have.has(s.table));
  };

  async function list(userId: number): Promise<DataArchive[]> {
    await ensure();
    const r = await db.execute(sql`SELECT "id", "created_at", "summary" FROM "data_archives" WHERE "user_id" = ${userId} ORDER BY "created_at" DESC, "id" DESC`);
    return rowsOf(r).map(row => ({ id: Number(row.id), createdAt: toIso(row.created_at), summary: row.summary }));
  }

  /** Moves the user's history into a new archive. Returns null when there's nothing to archive. */
  async function create(userId: number, today: string): Promise<DataArchive | null> {
    await ensure();
    return db.transaction(async (tx: any) => {
      const all = await specs(tx);
      const counts: Record<string, number> = {};
      for (const s of all) {
        const r = await tx.execute(sql`SELECT count(*)::int AS n FROM ${sql.identifier(s.table)} t WHERE ${s.where(userId, today)}`);
        counts[s.table] = Number(rowsOf(r)[0]?.n ?? 0);
      }
      if (!Object.values(counts).some(n => n > 0)) return null;

      const one = async (q: SQL) => (rowsOf(await tx.execute(q))[0] ?? {}) as any;
      const range = await one(sql`SELECT min(d)::text AS first, max(d)::text AS last FROM (
        SELECT "date" AS d FROM "workouts" WHERE "user_id" = ${userId}
        UNION ALL SELECT "date" FROM "food_log" WHERE "user_id" = ${userId}
        UNION ALL SELECT "date" FROM "body_measurements" WHERE "user_id" = ${userId}) x`);
      const training = await one(sql`SELECT count(DISTINCT w."id")::int AS workouts,
        coalesce(sum(CASE WHEN coalesce(s."is_warmup", false) THEN 0 ELSE s."weight_grams" * s."reps" END), 0)::float AS volume
        FROM "workouts" w LEFT JOIN "workout_sets" s ON s."workout_id" = w."id" WHERE w."user_id" = ${userId}`);
      const food = await one(sql`SELECT count(DISTINCT "date")::int AS days FROM "food_log" WHERE "user_id" = ${userId}`);
      const firstW = await one(sql`SELECT "date"::text AS date, "weight_grams" AS g FROM "body_measurements" WHERE "user_id" = ${userId} ORDER BY "date" ASC LIMIT 1`);
      const lastW = await one(sql`SELECT "date"::text AS date, "weight_grams" AS g FROM "body_measurements" WHERE "user_id" = ${userId} ORDER BY "date" DESC LIMIT 1`);
      const lifts = rowsOf(await tx.execute(sql`SELECT e."name", max(s."weight_grams")::float AS best, count(DISTINCT s."workout_id")::int AS sessions
        FROM "workout_sets" s JOIN "workouts" w ON w."id" = s."workout_id" JOIN "exercises" e ON e."id" = s."exercise_id"
        WHERE w."user_id" = ${userId} AND s."weight_grams" > 0 GROUP BY e."name" ORDER BY sessions DESC, best DESC LIMIT 8`));
      const lb = (g: unknown) => Math.round(Number(g) / 453.592 * 10) / 10;

      const summary: ArchiveSummary = {
        firstDate: range.first ?? null, lastDate: range.last ?? null,
        workouts: Number(training.workouts ?? 0), volumeLbs: Math.round(Number(training.volume ?? 0) / 453.592),
        foodDays: Number(food.days ?? 0), weighIns: counts.body_measurements ?? 0,
        startWeightLbs: firstW.g != null ? lb(firstW.g) : null, startWeightDate: firstW.date ?? null,
        endWeightLbs: lastW.g != null ? lb(lastW.g) : null, endWeightDate: lastW.date ?? null,
        photos: counts.progress_photos ?? 0, badges: counts.user_badges ?? 0, goals: counts.goals ?? 0,
        topLifts: lifts.map(l => ({ name: String(l.name), bestLbs: Math.round(Number(l.best) / 453.592), sessions: Number(l.sessions) })),
        rows: counts,
      };

      const created = await one(sql`INSERT INTO "data_archives" ("user_id", "summary") VALUES (${userId}, ${JSON.stringify(summary)}::jsonb) RETURNING "id", "created_at"`);
      const archiveId = Number(created.id);
      for (const s of all) {
        if (!counts[s.table]) continue;
        await tx.execute(sql`INSERT INTO "archived_rows" ("archive_id", "table_name", "row")
          SELECT ${archiveId}, ${s.table}, to_jsonb(t) FROM ${sql.identifier(s.table)} t WHERE ${s.where(userId, today)}`);
      }
      // Children before parents (sets before workouts)
      for (const s of [...all].reverse()) {
        if (!counts[s.table]) continue;
        await tx.execute(sql`DELETE FROM ${sql.identifier(s.table)} t WHERE ${s.where(userId, today)}`);
      }
      return { id: archiveId, createdAt: toIso(created.created_at), summary };
    });
  }

  /** Every archived row of one of the user's archives, grouped by table, for download. */
  async function exportData(userId: number, archiveId: number) {
    const archive = (await list(userId)).find(a => a.id === archiveId);
    if (!archive) return null;
    const r = await db.execute(sql`SELECT "table_name", "row" FROM "archived_rows" WHERE "archive_id" = ${archiveId} ORDER BY "table_name", ("row"->>'id')::int`);
    const tables: Record<string, any[]> = {};
    for (const row of rowsOf(r)) {
      const { user_id: _omit, ...rest } = row.row ?? {};
      (tables[row.table_name] ??= []).push(rest);
    }
    const exIds = [...new Set((tables.workout_sets ?? []).map(s => Number(s.exercise_id)))];
    const names = exIds.length
      ? rowsOf(await db.execute(sql`SELECT "id", "name" FROM "exercises" WHERE "id" IN (${sql.join(exIds.map(id => sql`${id}`), sql`, `)})`))
      : [];
    return { archive, tables, exerciseNames: Object.fromEntries(names.map(n => [Number(n.id), String(n.name)])) as Record<number, string> };
  }

  /** Puts an archive's rows back and removes the archive. False if it isn't the user's. */
  async function restore(userId: number, archiveId: number): Promise<boolean> {
    await ensure();
    return db.transaction(async (tx: any) => {
      const own = await tx.execute(sql`SELECT 1 FROM "data_archives" WHERE "id" = ${archiveId} AND "user_id" = ${userId} FOR UPDATE`);
      if (!rowsOf(own).length) return false;
      for (const s of await specs(tx)) {
        const t = sql.identifier(s.table);
        await tx.execute(sql`INSERT INTO ${t}
          SELECT (jsonb_populate_record(NULL::${t}, ${s.restoreRow ?? sql`r."row"`})).*
          FROM "archived_rows" r
          WHERE r."archive_id" = ${archiveId} AND r."table_name" = ${s.table}
            AND (r."row"->>'user_id' IS NULL OR (r."row"->>'user_id')::int = ${userId})
            ${s.restoreWhere ? sql`AND ${s.restoreWhere(userId)}` : sql``}
          ON CONFLICT DO NOTHING`);
      }
      await tx.execute(sql`DELETE FROM "data_archives" WHERE "id" = ${archiveId}`);
      return true;
    });
  }

  /** Permanently deletes one of the user's archives. */
  async function remove(userId: number, archiveId: number): Promise<boolean> {
    await ensure();
    return rowsOf(await db.execute(sql`DELETE FROM "data_archives" WHERE "id" = ${archiveId} AND "user_id" = ${userId} RETURNING "id"`)).length > 0;
  }

  return { list, create, exportData, restore, remove };
}
