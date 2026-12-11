/**
 * Weekly streak: consecutive weeks (Sunday–Saturday) in which the user trained
 * on at least their weekly target of days. Rest days never break it; the
 * current week only adds to the streak once the target is reached, and an
 * unfinished current week never breaks it.
 */

export const DEFAULT_WEEKLY_TARGET = 3;
export const MAX_ROUTINE_TARGET = 5;

const DAY = 86400000;
const parse = (iso: string) => new Date(iso.slice(0, 10) + "T12:00:00Z");
const fmt = (d: Date) => d.toISOString().slice(0, 10);

/** Sunday (YYYY-MM-DD) of the week containing `iso`. */
export function weekStartOf(iso: string): string {
  const d = parse(iso);
  return fmt(new Date(d.getTime() - d.getUTCDay() * DAY));
}

/** Training days a routine plans per week: its training days per cycle, scaled to 7 days. */
export function weeklyTargetFromRoutine(days: { type?: string | null }[] | null | undefined): number {
  if (!days?.length) return DEFAULT_WEEKLY_TARGET;
  const train = days.filter(d => d.type !== "rest" && d.type !== "active_recovery").length;
  if (!train) return DEFAULT_WEEKLY_TARGET;
  // Capped at 5 so the goal always leaves at least two rest days
  return Math.min(MAX_ROUTINE_TARGET, Math.max(1, Math.round((train * 7) / days.length)));
}

export interface WeeklyStreak {
  /** Consecutive weeks that hit the target (this week included once hit). */
  weeks: number;
  /** Distinct training days so far this week. */
  thisWeek: number;
  target: number;
  /** Sunday of the current week. */
  weekStart: string;
  /** Training dates in the current week. */
  thisWeekDates: string[];
}

/** `dates`: days with a workout (YYYY-MM-DD, duplicates fine). `today`: the user's local date. */
export function weeklyStreak(dates: Iterable<string>, target: number, today: string): WeeklyStreak {
  const perWeek = new Map<string, Set<string>>();
  for (const raw of dates) {
    const d = String(raw).slice(0, 10);
    if (d > today) continue;
    const wk = weekStartOf(d);
    if (!perWeek.has(wk)) perWeek.set(wk, new Set());
    perWeek.get(wk)!.add(d);
  }
  const t = Math.min(7, Math.max(1, Math.round(target) || DEFAULT_WEEKLY_TARGET));
  const cur = weekStartOf(today);
  const thisWeekSet = perWeek.get(cur) ?? new Set<string>();
  let weeks = thisWeekSet.size >= t ? 1 : 0;
  let wk = parse(cur);
  for (let i = 0; i < 520; i++) {
    wk = new Date(wk.getTime() - 7 * DAY);
    if ((perWeek.get(fmt(wk))?.size ?? 0) >= t) weeks++;
    else break;
  }
  return { weeks, thisWeek: thisWeekSet.size, target: t, weekStart: cur, thisWeekDates: [...thisWeekSet].sort() };
}
