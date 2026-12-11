/**
 * Coming back after a break: when someone stops logging for a while and then
 * returns, old numbers (last lift weights, weight trend, goal deadlines) no
 * longer describe them. These helpers spot the break so the app and the coach
 * can treat the return as a fresh-ish start without throwing history away.
 */

/** Days with no workouts, food or weigh-ins that count as a break. */
export const BREAK_DAYS = 28;
/** How long after coming back we keep treating someone as "returning". */
export const RETURN_WINDOW_DAYS = 21;
/** Share of the pre-break weight to start lifts at. */
export const EASE_BACK = 0.85;

export type BreakStatus = "none" | "away" | "returning";
export interface BreakInfo {
  /** away: nothing logged for BREAK_DAYS+ (they've just opened the app again);
   *  returning: came back within the last RETURN_WINDOW_DAYS after a break. */
  status: BreakStatus;
  /** Last day with activity before the break. */
  lastActive: string | null;
  /** First day back (today while still "away"). */
  returnedOn: string | null;
  /** Days between lastActive and returnedOn. */
  gapDays: number;
}

const dayNum = (ymd: string) => Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)) / 86_400_000;
/** Whole days from a to b (YYYY-MM-DD). */
export const daysBetween = (a: string, b: string) => Math.round(dayNum(b) - dayNum(a));

/** `dates`: distinct days with any activity (any order). `today`: the user's local YYYY-MM-DD. */
export function detectBreak(dates: string[], today: string): BreakInfo {
  const none: BreakInfo = { status: "none", lastActive: null, returnedOn: null, gapDays: 0 };
  const days = [...new Set(dates)].filter(d => d <= today).sort().reverse();
  if (days.length === 0) return none;

  const sinceLast = daysBetween(days[0], today);
  if (sinceLast >= BREAK_DAYS) return { status: "away", lastActive: days[0], returnedOn: today, gapDays: sinceLast };

  for (let i = 0; i < days.length - 1; i++) {
    if (daysBetween(days[i], today) > RETURN_WINDOW_DAYS) break; // came back too long ago to matter
    const gap = daysBetween(days[i + 1], days[i]);
    if (gap >= BREAK_DAYS) return { status: "returning", lastActive: days[i + 1], returnedOn: days[i], gapDays: gap };
  }
  return none;
}

/** "3 weeks", "2 months", "1 year" */
export function gapLabel(days: number): string {
  if (days < 60) { const w = Math.round(days / 7); return `${w} week${w === 1 ? "" : "s"}`; }
  if (days < 365) { const m = Math.round(days / 30.4); return `${m} month${m === 1 ? "" : "s"}`; }
  const y = Math.round(days / 365 * 10) / 10;
  return `${y} year${y === 1 ? "" : "s"}`;
}

/** Weight to start back at after a break: ~85%, rounded to 5 lb (2.5 lb under 45 lb). */
export function easeBackLbs(lbs: number): number {
  if (!(lbs > 0)) return 0;
  const step = lbs < 45 ? 2.5 : 5;
  return Math.max(step, Math.round((lbs * EASE_BACK) / step) * step);
}
