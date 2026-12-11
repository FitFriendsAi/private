/** Weekly recap: one Monday–Sunday week of training, steps and nutrition. */
import { shiftYmd } from "./challenges";

export interface WeekRecap {
  /** Monday */
  start: string;
  /** Sunday */
  end: string;
  /** The week isn't over yet */
  partial: boolean;
  workouts: number;
  minutes: number;
  sets: number;
  volumeLbs: number;
  /** Heaviest estimated 1-rep max beaten this week, per exercise */
  newBests: { name: string; e1rmLbs: number; previousLbs: number }[];
  /** Weeks in a row with a workout, as of this week */
  streakWeeks: number;
  steps: number;
  stepDays: number;
  foodDays: number;
  proteinDays: number;
  proteinTarget: number;
  /** The week before, for "up 12%" */
  previous: { workouts: number; volumeLbs: number };
}

const KG_TO_LB = 2.20462;

/** Monday of the week `ymd` is in. */
export function mondayOf(ymd: string): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
  return shiftYmd(ymd, -dow);
}

/** Epley, same as the rest of the app. */
const e1rm = (lbs: number, reps: number) => (reps === 1 ? lbs : lbs * (1 + reps / 30));

export interface RecapSet { exercise: string; date: string; lbs: number; reps: number }

/**
 * New bests in [start, end]: the week's best estimated 1RM per exercise, when it
 * beats every earlier session. Exercises never done before this week don't count.
 */
export function weekBests(sets: RecapSet[], start: string, end: string): WeekRecap["newBests"] {
  const before = new Map<string, number>();
  const during = new Map<string, number>();
  for (const s of sets) {
    if (s.lbs <= 0 || s.reps <= 0 || s.date > end) continue;
    const v = e1rm(s.lbs, s.reps);
    const m = s.date < start ? before : during;
    if (v > (m.get(s.exercise) ?? 0)) m.set(s.exercise, v);
  }
  const out: WeekRecap["newBests"] = [];
  for (const [name, v] of during) {
    const prev = before.get(name);
    if (prev && v > prev + 0.05) out.push({ name, e1rmLbs: Math.round(v), previousLbs: Math.round(prev) });
  }
  return out.sort((a, b) => (b.e1rmLbs - b.previousLbs) - (a.e1rmLbs - a.previousLbs)).slice(0, 5);
}

/** Weeks in a row (ending with the week starting `monday`, or the one before it if this week has none yet) with a workout. */
export function streakAsOf(workoutDates: string[], monday: string): number {
  const weeks = new Set(workoutDates.map(mondayOf));
  let w = weeks.has(monday) ? monday : shiftYmd(monday, -7);
  let n = 0;
  while (weeks.has(w)) { n++; w = shiftYmd(w, -7); }
  return n;
}

export const kgToLb = (kg: number) => kg * KG_TO_LB;

/** "+12%" / "-5%" / null when there's nothing to compare */
export function changePct(now: number, before: number): string | null {
  if (!before) return null;
  const p = Math.round(((now - before) / before) * 100);
  return p === 0 ? "same as last week" : `${p > 0 ? "+" : ""}${p}% vs last week`;
}
