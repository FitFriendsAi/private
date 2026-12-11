/**
 * Badge award detection. Recomputed from scratch each time it's called
 * (after finishing a workout, after a CSV import) rather than maintained as
 * running counters — the underlying data (sets, workouts) is the source of
 * truth, and hobby-scale history sizes make a full recompute cheap enough
 * that there's no need to track incremental state.
 */
import { storage, DEFAULT_STEP_GOAL } from "../storage.js";
import {
  BADGE_CATALOG, LIFT_THRESHOLDS, LIFT_MATCHERS, STREAK_WEEK_BADGES, LONG_RUN_TOLERANCE, type BadgeDef,
} from "../../shared/badges.js";

const LBS_PER_GRAM = 1 / 453.592;
const KG_TO_LBS = 2.20462;

/** Where a user stands on everything badges measure. */
export interface BadgeMetrics {
  /** Heaviest weight actually logged per lift (at least one rep), in lbs. Never estimated. */
  lifts: Record<string, number>;
  streakWeeks: number;
  volumeLbs: number;
  workouts: number;
  /** Most steps in one day, all steps ever, and the longest run of days at or over the step goal. */
  bestDaySteps: number;
  totalSteps: number;
  stepStreakDays: number;
  /** Longest single logged run or walk (meters), lifetime miles, and how many runs/walks were logged. */
  longestRunM: number;
  totalMiles: number;
  runCount: number;
}

const DAY_MS = 86_400_000;
const METERS_PER_MILE = 1609.344;

/** Step and distance numbers, all from what was logged or synced. */
async function activityMetrics(userId: number) {
  // The row dated 2000-01-01 holds the user's goals, not a day of activity
  const [days, runs, goals] = await Promise.all([
    storage.getActivity(userId, "2000-01-02", "9999-12-31"),
    storage.getDistanceEntries(userId, "2000-01-02", "9999-12-31"),
    storage.getActivityGoals(userId),
  ]);
  return activityMetricsFrom(days, runs, goals.steps > 0 ? goals.steps : DEFAULT_STEP_GOAL);
}

type DayRow = { date: string | Date; steps: number | null; distanceM: number | null };
type RunRow = { date: string | Date; meters: number };

/** Pure: the step and distance numbers from activity rows (in date order) and logged runs. */
export function activityMetricsFrom(days: DayRow[], runs: RunRow[], goal: number) {
  let bestDaySteps = 0, totalSteps = 0, stepStreakDays = 0, run = 0, prev = -Infinity;
  for (const d of days) {          // already in date order
    const steps = d.steps ?? 0;
    totalSteps += steps;
    bestDaySteps = Math.max(bestDaySteps, steps);
    const t = Date.parse(String(d.date).slice(0, 10) + "T00:00:00Z");
    if (steps >= goal) { run = t - prev === DAY_MS ? run + 1 : 1; prev = t; stepStreakDays = Math.max(stepStreakDays, run); }
    else { run = 0; prev = -Infinity; }
  }
  // Distance per day is the bigger of the synced total and the runs logged, as on the leaderboard
  const perDay = new Map<string, { device: number; logged: number }>();
  const at = (date: string) => { let v = perDay.get(date); if (!v) perDay.set(date, v = { device: 0, logged: 0 }); return v; };
  for (const d of days) if (d.distanceM) at(String(d.date).slice(0, 10)).device += d.distanceM;
  let longestRunM = 0;
  for (const r of runs) { at(String(r.date).slice(0, 10)).logged += r.meters; longestRunM = Math.max(longestRunM, r.meters); }
  let meters = 0;
  for (const v of perDay.values()) meters += Math.max(v.device, v.logged);
  return { bestDaySteps, totalSteps, stepStreakDays, longestRunM, totalMiles: Math.round(meters / METERS_PER_MILE * 10) / 10, runCount: runs.length };
}

export async function computeBadgeMetrics(userId: number): Promise<BadgeMetrics> {
  const [allSets, allWorkouts, weekly, activity] = await Promise.all([
    storage.getAllSetsWithExerciseNames(userId),
    storage.getWorkouts(userId, 5000),
    storage.getWeeklyStreak(userId),
    activityMetrics(userId),
  ]);
  const lifts: Record<string, number> = {};
  for (const [lift, matcher] of Object.entries(LIFT_MATCHERS)) {
    let bestKg = 0;
    for (const s of allSets) {
      if (s.weightGrams <= 0 || s.reps <= 0) continue;
      if (!matcher(s.exerciseName)) continue;
      const kg = s.weightGrams / 1000;
      if (kg > bestKg) bestKg = kg;
    }
    // Round to 0.1 lb so a logged 45 lb isn't read as 44.99
    lifts[lift] = Math.round(bestKg * KG_TO_LBS * 10) / 10;
  }
  return {
    lifts,
    streakWeeks: weekly.weeks,
    volumeLbs: allSets.reduce((sum, s) => sum + s.weightGrams * LBS_PER_GRAM * s.reps, 0),
    workouts: allWorkouts.length,
    ...activity,
  };
}

/** Current value and target for one badge, in the badge's own unit. */
export function badgeProgress(id: string, m: BadgeMetrics): { current: number; target: number; unit: string } | null {
  const [kind, raw] = id.split("_");
  const n = Number(raw);
  if (kind in LIFT_THRESHOLDS) return { current: m.lifts[kind] ?? 0, target: n, unit: "lb" };
  if (kind === "streak") {
    const w = STREAK_WEEK_BADGES.find(b => b.id === id);
    return w ? { current: m.streakWeeks, target: w.weeks, unit: "weeks" } : null;
  }
  if (kind === "volume") return { current: Math.round(m.volumeLbs), target: n, unit: "lb" };
  if (kind === "workouts") return { current: m.workouts, target: n, unit: "workouts" };
  if (kind === "stepsday") return { current: m.bestDaySteps, target: n, unit: "steps" };
  if (kind === "stepstotal") return { current: m.totalSteps, target: n, unit: "steps" };
  if (kind === "stepstreak") return { current: m.stepStreakDays, target: n, unit: "days" };
  // A logged 3.1 mi counts as a 5K; progress shows in km
  if (kind === "longrun") {
    const km = m.longestRunM >= n * LONG_RUN_TOLERANCE ? n / 1000 : Math.round(m.longestRunM / 100) / 10;
    return { current: km, target: n / 1000, unit: "km" };
  }
  if (kind === "distance") return { current: m.totalMiles, target: n, unit: "mi" };
  if (kind === "runs") return { current: m.runCount, target: n, unit: "runs" };
  return null;
}

/** Recompute all badge conditions for a user and award any newly-earned ones. */
export async function checkAndAwardBadges(userId: number, metrics?: BadgeMetrics): Promise<BadgeDef[]> {
  const [alreadyEarned, m] = await Promise.all([
    storage.getUserBadgeIds(userId),
    metrics ? Promise.resolve(metrics) : computeBadgeMetrics(userId),
  ]);
  const toAward = BADGE_CATALOG
    .filter(b => !alreadyEarned.has(b.id))
    .filter(b => { const p = badgeProgress(b.id, m); return !!p && p.current >= p.target; })
    .map(b => b.id);

  if (toAward.length > 0) {
    await storage.awardBadges(userId, toAward);
  }
  // Strength badges are earned only by weight actually lifted. Take back any
  // held lift badge the logged sets don't reach (e.g. ones once awarded from
  // an estimated 1-rep max, or after a set was edited down or deleted).
  const toRevoke = BADGE_CATALOG
    .filter(b => b.category === "strength" && alreadyEarned.has(b.id))
    .filter(b => { const p = badgeProgress(b.id, m); return !!p && p.current < p.target; })
    .map(b => b.id);
  if (toRevoke.length > 0) {
    await storage.revokeBadges(userId, toRevoke);
  }

  const byId = new Map(BADGE_CATALOG.map(b => [b.id, b]));
  return toAward.map(id => byId.get(id)).filter((b): b is BadgeDef => !!b);
}
