/** Shared training data for the Progress page: finished workouts with their totals, and helpers
 *  for the page's timeframes. Calendar-based: 1W = this week (Sun–Sat), 1M = this month,
 *  3M = this month and the two before, 1Y = the last twelve months, All = since the first workout. */
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api";

export type ProgressPeriod = "1W" | "1M" | "3M" | "1Y" | "All";

export type TrainingSession = {
  id: number; date: string; name: string; minutes: number; volumeGrams: number; reps: number; sets: number;
};

/** Under ["/api/workouts", …] so it refreshes whenever workouts change. Oldest first. */
export function useTrainingSessions() {
  return useQuery<TrainingSession[]>({
    queryKey: ["/api/workouts", "training-sessions"],
    queryFn: () => apiRequest("GET", "/api/training/sessions"),
  });
}

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export const dateKey = (d: Date) => d.toLocaleDateString("en-CA");
const noon = (k: string) => new Date(k + "T12:00:00");
function sundayOf(d: Date) { const s = new Date(d); s.setHours(12, 0, 0, 0); s.setDate(s.getDate() - s.getDay()); return s; }
function addDays(d: Date, n: number) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }

export type Bucket = {
  from: string; to: string;   // inclusive date keys
  axis: string;               // short label under the bar ("" = no label)
  label: string;              // full label when the bar is tapped
};

/** The bars for a timeframe, oldest first. */
export function bucketsFor(period: ProgressPeriod, firstDate: string | undefined): Bucket[] {
  const now = new Date(); now.setHours(12, 0, 0, 0);
  const monthBucket = (y: number, m: number, axis: string): Bucket => ({
    from: dateKey(new Date(y, m, 1, 12)), to: dateKey(new Date(y, m + 1, 0, 12)),
    axis, label: `${MONTHS[m]} ${y}`,
  });

  if (period === "1W") {
    const sun = sundayOf(now);
    return Array.from({ length: 7 }, (_, i) => {
      const d = addDays(sun, i);
      return { from: dateKey(d), to: dateKey(d), axis: DAY_NAMES[i], label: `${DAY_NAMES[i]}, ${MONTHS[d.getMonth()]} ${d.getDate()}` };
    });
  }
  if (period === "1M") {
    // Every day of this month
    const days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    return Array.from({ length: days }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth(), i + 1, 12);
      return { from: dateKey(d), to: dateKey(d), axis: i % 7 === 0 ? String(i + 1) : "", label: `${DAY_NAMES[d.getDay()]}, ${MONTHS[d.getMonth()]} ${i + 1}` };
    });
  }
  if (period === "3M") {
    // Weeks (Sun–Sat); the first one starts on the 1st so the total covers exactly the three months
    const start = new Date(now.getFullYear(), now.getMonth() - 2, 1, 12);
    const weeks: Bucket[] = [];
    for (let s = sundayOf(start); s <= now; s = addDays(s, 7)) {
      const from = s < start ? start : s, e = addDays(s, 6);
      weeks.push({
        from: dateKey(from), to: dateKey(e),
        axis: `${MONTHS[from.getMonth()]} ${from.getDate()}`,
        label: `${MONTHS[from.getMonth()]} ${from.getDate()} – ${from.getMonth() === e.getMonth() ? "" : MONTHS[e.getMonth()] + " "}${e.getDate()}`,
      });
    }
    return weeks.map((w, i) => ({ ...w, axis: (weeks.length - 1 - i) % 3 === 0 ? w.axis : "" }));
  }
  // Months: last twelve, or since the first workout (at least six)
  let count = 12;
  if (period === "All") {
    const f = firstDate ? noon(firstDate) : now;
    count = Math.max(6, (now.getFullYear() - f.getFullYear()) * 12 + now.getMonth() - f.getMonth() + 1);
  }
  const every = count <= 12 ? 1 : Math.ceil(count / 8);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - (count - 1) + i, 1, 12);
    const show = (count - 1 - i) % every === 0;
    const axis = count <= 12 ? MONTHS[d.getMonth()][0] + MONTHS[d.getMonth()].slice(1, 3) : `${MONTHS[d.getMonth()]} ’${String(d.getFullYear()).slice(2)}`;
    return monthBucket(d.getFullYear(), d.getMonth(), show ? axis : "");
  });
}

/** How the whole timeframe reads in a sentence ("this week", "in December"…). */
export function periodPhrase(period: ProgressPeriod): string {
  const now = new Date();
  return period === "1W" ? "this week"
    : period === "1M" ? `in ${["January","February","March","April","May","June","July","August","September","October","November","December"][now.getMonth()]}`
    : period === "3M" ? "last 3 months"
    : period === "1Y" ? "last 12 months"
    : "all time";
}

const lbs = (g: number) => g / 453.592;

/** "45 min" / "2.5 hrs" */
export function fmtDuration(min: number, compact = false): string {
  if (min < 60) return `${Math.round(min)}${compact ? "m" : " min"}`;
  const h = Math.round((min / 60) * 10) / 10;
  return compact ? `${h}h` : `${h} ${h === 1 ? "hr" : "hrs"}`;
}
/** "8,450 lbs" / "12.4k lbs" */
export function fmtVolume(grams: number, compact = false): string {
  const v = lbs(grams);
  const num = v >= 10000 || (compact && v >= 1000) ? `${Math.round(v / 100) / 10}k` : Math.round(v).toLocaleString();
  return compact ? num : `${num} lbs`;
}
export function fmtReps(n: number, compact = false): string {
  const num = compact && n >= 1000 ? `${Math.round(n / 100) / 10}k` : Math.round(n).toLocaleString();
  return compact ? num : `${num} reps`;
}
export const fmtLbs = (grams: number) => {
  const v = lbs(grams);
  return `${v >= 100 ? Math.round(v).toLocaleString() : Math.round(v * 10) / 10} lbs`;
};
