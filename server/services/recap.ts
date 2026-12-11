/**
 * Builds a WeekRecap (see shared/recap.ts) from workouts, sets, daily activity
 * and the food log. Takes the drizzle db so it can be tested against a scratch Postgres.
 */
import { sql } from "drizzle-orm";
import { shiftYmd } from "../../shared/challenges.js";
import { mondayOf, streakAsOf, weekBests, type WeekRecap } from "../../shared/recap.js";

const rowsOf = (r: any): any[] => r?.rows ?? [];
const G_PER_LB = 453.592;

export function recapOps(db: any) {
  const rows = async (q: any) => rowsOf(await db.execute(q));
  const tableExists = async (name: string) => !!rowsOf(await db.execute(sql`SELECT to_regclass(${name}) IS NOT NULL AS ok`))[0]?.ok;

  async function training(userId: number, start: string, end: string) {
    const r = (await rows(sql`SELECT count(DISTINCT w."id")::int AS workouts,
        coalesce(sum(DISTINCT w."duration_minutes"), 0)::int AS minutes_unused,
        count(s."id")::int AS sets, coalesce(sum(s."weight_grams"::float * s."reps"), 0)::float AS volume_g
      FROM "workouts" w LEFT JOIN "workout_sets" s ON s."workout_id" = w."id" AND NOT coalesce(s."is_warmup", false) AND s."reps" > 0
      WHERE w."user_id" = ${userId} AND w."date" BETWEEN ${start}::date AND ${end}::date AND w."completed_at" IS NOT NULL`))[0];
    const mins = (await rows(sql`SELECT coalesce(sum("duration_minutes"), 0)::int AS m FROM "workouts"
      WHERE "user_id" = ${userId} AND "date" BETWEEN ${start}::date AND ${end}::date AND "completed_at" IS NOT NULL`))[0];
    return { workouts: Number(r?.workouts ?? 0), minutes: Number(mins?.m ?? 0), sets: Number(r?.sets ?? 0), volumeLbs: Math.round(Number(r?.volume_g ?? 0) / G_PER_LB) };
  }

  /** `day` is the viewer's today; `start` any day in the week to recap (default this week). */
  async function week(userId: number, day: string, start?: string): Promise<WeekRecap> {
    const monday = mondayOf(start ?? day);
    const sunday = shiftYmd(monday, 6);
    const end = sunday < day ? sunday : day;
    const [now, prev] = await Promise.all([training(userId, monday, sunday), training(userId, shiftYmd(monday, -7), shiftYmd(monday, -1))]);

    const sets = (await rows(sql`SELECT e."name", w."date"::text AS d, s."weight_grams", s."reps"
      FROM "workout_sets" s JOIN "workouts" w ON w."id" = s."workout_id" JOIN "exercises" e ON e."id" = s."exercise_id"
      WHERE w."user_id" = ${userId} AND w."date" <= ${sunday}::date AND NOT coalesce(s."is_warmup", false)
        AND s."weight_grams" > 0 AND s."reps" > 0`))
      .map(x => ({ exercise: String(x.name), date: String(x.d).slice(0, 10), lbs: Number(x.weight_grams) / G_PER_LB, reps: Number(x.reps) }));
    const dates = (await rows(sql`SELECT DISTINCT "date"::text AS d FROM "workouts" WHERE "user_id" = ${userId} AND "completed_at" IS NOT NULL AND "date" <= ${sunday}::date`))
      .map(x => String(x.d).slice(0, 10));

    let steps = 0, stepDays = 0;
    if (await tableExists("daily_activity")) {
      const a = (await rows(sql`SELECT coalesce(sum("steps"), 0)::int AS s, count(*) FILTER (WHERE "steps" > 0)::int AS n
        FROM "daily_activity" WHERE "user_id" = ${userId} AND "date" BETWEEN ${monday}::date AND ${sunday}::date`))[0];
      steps = Number(a?.s ?? 0); stepDays = Number(a?.n ?? 0);
    }

    const t = (await rows(sql`SELECT "protein_g" FROM "nutrition_targets" WHERE "user_id" = ${userId}
      ORDER BY "effective_date" DESC, "id" DESC LIMIT 1`))[0];
    const proteinTarget = Number(t?.protein_g ?? 150);
    const food = await rows(sql`SELECT "date"::text AS d, coalesce(sum("protein_actual"), 0)::float AS p FROM "food_log"
      WHERE "user_id" = ${userId} AND "date" BETWEEN ${monday}::date AND ${sunday}::date GROUP BY 1`);

    return {
      start: monday, end: sunday, partial: end < sunday,
      ...now,
      newBests: weekBests(sets, monday, sunday),
      streakWeeks: streakAsOf(dates, monday),
      steps, stepDays,
      foodDays: food.length,
      proteinDays: food.filter(f => Number(f.p) >= proteinTarget * 0.9).length,
      proteinTarget,
      previous: { workouts: prev.workouts, volumeLbs: prev.volumeLbs },
    };
  }

  return { week };
}
