/**
 * Badge award detection. Recomputed from scratch each time it's called
 * (after finishing a workout, after a CSV import) rather than maintained as
 * running counters — the underlying data (sets, workouts) is the source of
 * truth, and hobby-scale history sizes make a full recompute cheap enough
 * that there's no need to track incremental state.
 */
import { storage } from "../storage.js";
import { estimate1RMKg } from "./scoring.js";
import {
  BADGE_CATALOG, LIFT_THRESHOLDS, LIFT_MATCHERS, LIFT_METRIC, STREAK_WEEK_BADGES, type BadgeDef,
} from "../../shared/badges.js";

const LBS_PER_GRAM = 1 / 453.592;
const KG_TO_LBS = 2.20462;

/** Where a user stands on everything badges measure. */
export interface BadgeMetrics {
  /** Best per lift in lbs: estimated 1RM, or heaviest weight for LIFT_METRIC "heaviest" lifts. */
  lifts: Record<string, number>;
  streakWeeks: number;
  volumeLbs: number;
  workouts: number;
}

export async function computeBadgeMetrics(userId: number): Promise<BadgeMetrics> {
  const [allSets, allWorkouts, weekly] = await Promise.all([
    storage.getAllSetsWithExerciseNames(userId),
    storage.getWorkouts(userId, 5000),
    storage.getWeeklyStreak(userId),
  ]);
  const lifts: Record<string, number> = {};
  for (const [lift, matcher] of Object.entries(LIFT_MATCHERS)) {
    const heaviest = LIFT_METRIC[lift] === "heaviest";
    let bestKg = 0;
    for (const s of allSets) {
      if (s.weightGrams <= 0 || s.reps <= 0) continue;
      if (!matcher(s.exerciseName)) continue;
      const kg = heaviest ? s.weightGrams / 1000 : estimate1RMKg(s.weightGrams / 1000, s.reps);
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

  const byId = new Map(BADGE_CATALOG.map(b => [b.id, b]));
  return toAward.map(id => byId.get(id)).filter((b): b is BadgeDef => !!b);
}
