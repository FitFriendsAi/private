/**
 * Challenges between friends.
 *
 * Scores are never entered by hand: they come from what people already log
 * (workouts and sets, steps, runs and walks). A challenge has a format:
 *   - "ffa":   everyone for themselves, ranked on each metric
 *   - "duos":  people pair up inside the challenge; pairs are ranked on their
 *              combined totals
 *   - "team":  everyone adds to one shared target
 *
 * The server sends each member's daily values; everything else (totals,
 * rankings, goal progress, tiers) is worked out here so the app and the
 * server agree.
 */

export type ChallengeFormat = "ffa" | "duos" | "team";
export type MetricKind = "workouts" | "reps" | "volume" | "steps" | "distance";
export type GoalPeriod = "day" | "week" | "challenge";

export interface ChallengeMetric {
  kind: MetricKind;
  /** For "reps": the exercise whose reps count */
  exerciseId?: number | null;
  exerciseName?: string | null;
  /** Optional goal. For "team" challenges it's the group's shared target; otherwise each person's. Distance in meters, volume in lb. */
  goal?: { target: number; per: GoalPeriod } | null;
}

export interface Challenge {
  id: number;
  code: string;
  name: string;
  description: string | null;
  format: ChallengeFormat;
  startDate: string;
  endDate: string;
  ownerId: number;
  metrics: ChallengeMetric[];
}

export interface ChallengeMember {
  id: number;
  name: string;
  username: string | null;
  avatarUrl: string | null;
  initials: string;
  color: string;
  duoId: number | null;
  joinedAt: string;
}

export interface ChallengeDuo { id: number; name: string | null; memberIds: number[] }

export interface ChallengeDetail {
  challenge: Challenge;
  members: ChallengeMember[];
  duos: ChallengeDuo[];
  /** Dates from the start to today (or the end, if it has ended) */
  days: string[];
  /** values[metricIndex][userId] lines up with days */
  values: Record<number, Record<number, number[]>>;
  me: number;
  today: string;
  /** People (or pairs) who moved ahead of you since you last looked */
  passedBy: string[];
}

export const FORMAT_LABELS: Record<ChallengeFormat, string> = {
  ffa: "Free for all",
  duos: "Duos",
  team: "Team goal",
};
export const FORMAT_BLURBS: Record<ChallengeFormat, string> = {
  ffa: "Everyone for themselves. Highest total wins.",
  duos: "Pair up with a partner. Your combined total takes on the other pairs.",
  team: "Everyone chips in toward one shared target.",
};

export const METRIC_KINDS: MetricKind[] = ["workouts", "reps", "volume", "steps", "distance"];
export const KIND_LABELS: Record<MetricKind, string> = {
  workouts: "Workouts",
  reps: "Reps",
  volume: "Volume lifted",
  steps: "Steps",
  distance: "Distance",
};
export const KIND_HINTS: Record<MetricKind, string> = {
  workouts: "Each logged workout counts once",
  reps: "Reps of one exercise, from logged sets",
  volume: "Weight × reps across every lift",
  steps: "From Apple Health or entered by hand",
  distance: "Runs and walks, synced or logged",
};

export const MAX_METRICS = 3;
export const MAX_MEMBERS = 50;
export const MAX_DAYS = 366;
export const CODE_LENGTH = 5;
/** No 0/O or 1/I, so codes are easy to read out */
export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function metricLabel(m: ChallengeMetric): string {
  if (m.kind === "reps") return m.exerciseName ? `${m.exerciseName} reps` : "Reps";
  return KIND_LABELS[m.kind];
}
/** Short label for tight spots (table headers, pills) */
export function metricShort(m: ChallengeMetric): string {
  if (m.kind === "reps") return m.exerciseName ?? "Reps";
  if (m.kind === "volume") return "Volume";
  return KIND_LABELS[m.kind];
}

export type Units = "imperial" | "metric";
const METERS_PER_MILE = 1609.344;
const KG_PER_LB = 0.45359237;

/** Unit word for a metric's value, in the viewer's units. */
export function metricUnit(m: ChallengeMetric, units: Units, n = 2): string {
  switch (m.kind) {
    case "workouts": return n === 1 ? "workout" : "workouts";
    case "reps": return n === 1 ? "rep" : "reps";
    case "volume": return units === "metric" ? "kg" : "lb";
    case "steps": return n === 1 ? "step" : "steps";
    case "distance": return units === "metric" ? "km" : "mi";
  }
}
/** A raw value (meters, lb, count) in the viewer's display unit. */
export function toDisplay(m: ChallengeMetric, v: number, units: Units): number {
  if (m.kind === "distance") return units === "metric" ? v / 1000 : v / METERS_PER_MILE;
  if (m.kind === "volume") return units === "metric" ? v * KG_PER_LB : v;
  return v;
}
/** A number typed in the viewer's display unit back to the stored unit. */
export function fromDisplay(m: ChallengeMetric, v: number, units: Units): number {
  if (m.kind === "distance") return units === "metric" ? v * 1000 : v * METERS_PER_MILE;
  if (m.kind === "volume") return units === "metric" ? v / KG_PER_LB : v;
  return v;
}
export function fmtValue(m: ChallengeMetric, v: number, units: Units, compact = false): string {
  const d = toDisplay(m, v, units);
  if (m.kind === "distance") return d.toFixed(d >= 100 ? 0 : 1);
  const r = Math.round(d);
  if (compact && r >= 10_000) {
    if (r >= 1_000_000) return `${(r / 1_000_000).toFixed(r >= 10_000_000 ? 0 : 1)}M`;
    return `${Math.round(r / 1000)}K`;
  }
  return r.toLocaleString("en-US");
}

// ── Dates ──
export function shiftYmd(ymd: string, n: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function daysBetween(a: string, b: string): number {
  return Math.round((new Date(`${b}T12:00:00Z`).getTime() - new Date(`${a}T12:00:00Z`).getTime()) / 86_400_000);
}
/** Dates the challenge has run so far (inclusive), empty if it hasn't started. */
export function elapsedDays(c: Pick<Challenge, "startDate" | "endDate">, today: string): string[] {
  const last = today < c.endDate ? today : c.endDate;
  const out: string[] = [];
  for (let d = c.startDate; d <= last && out.length <= MAX_DAYS; d = shiftYmd(d, 1)) out.push(d);
  return out;
}
export type ChallengeStatus = "upcoming" | "active" | "ended";
export function challengeStatus(c: Pick<Challenge, "startDate" | "endDate">, today: string): ChallengeStatus {
  if (today < c.startDate) return "upcoming";
  if (today > c.endDate) return "ended";
  return "active";
}
/** "3 days left", "Starts in 2 days", "Ended Oct 31" */
export function timeLabel(c: Pick<Challenge, "startDate" | "endDate">, today: string): string {
  const s = challengeStatus(c, today);
  if (s === "upcoming") { const n = daysBetween(today, c.startDate); return n === 1 ? "Starts tomorrow" : `Starts in ${n} days`; }
  if (s === "ended") return `Ended ${new Date(`${c.endDate}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}`;
  const n = daysBetween(today, c.endDate);
  return n === 0 ? "Last day" : n === 1 ? "1 day left" : `${n} days left`;
}

// ── Totals and standings ──
const sum = (xs: number[] | undefined) => (xs ?? []).reduce((a, b) => a + b, 0);

export function memberTotal(d: Pick<ChallengeDetail, "values">, metric: number, userId: number): number {
  return sum(d.values[metric]?.[userId]);
}

export interface Standing {
  /** "u12" for a person, "d3" for a pair */
  key: string;
  name: string;
  memberIds: number[];
  total: number;
  /** Each member's share of the total */
  parts: { userId: number; total: number }[];
  rank: number;
  isMine: boolean;
}

export function duoName(duo: ChallengeDuo, members: ChallengeMember[]): string {
  if (duo.name) return duo.name;
  const names = duo.memberIds.map(id => members.find(m => m.id === id)?.name.split(" ")[0]).filter(Boolean) as string[];
  return names.length ? names.join(" & ") : "Open pair";
}

/** Ranked people (ffa, team) or pairs (duos) on one metric. Ties share a rank. */
export function standings(d: Pick<ChallengeDetail, "challenge" | "members" | "duos" | "values" | "me">, metric: number): Standing[] {
  const part = (userId: number) => ({ userId, total: memberTotal(d, metric, userId) });
  let rows: Omit<Standing, "rank">[];
  if (d.challenge.format === "duos") {
    rows = d.duos.filter(x => x.memberIds.length).map(x => {
      const parts = x.memberIds.map(part);
      return { key: `d${x.id}`, name: duoName(x, d.members), memberIds: x.memberIds, total: sum(parts.map(p => p.total)), parts, isMine: x.memberIds.includes(d.me) };
    });
  } else {
    rows = d.members.map(m => {
      const p = part(m.id);
      return { key: `u${m.id}`, name: m.name, memberIds: [m.id], total: p.total, parts: [p], isMine: m.id === d.me };
    });
  }
  rows.sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  let rank = 0, prev = Number.NaN;
  return rows.map((r, i) => {
    if (r.total !== prev) { rank = i + 1; prev = r.total; }
    return { ...r, rank };
  });
}

/** Keys of everyone ranked strictly ahead of me on the first metric. */
export function keysAhead(d: Pick<ChallengeDetail, "challenge" | "members" | "duos" | "values" | "me">): string[] {
  if (d.challenge.format === "team") return [];
  const rows = standings(d, 0);
  const mine = rows.find(r => r.isMine);
  if (!mine) return [];
  return rows.filter(r => r.rank < mine.rank).map(r => r.key);
}

// ── Goals ──
export interface GoalWindow { label: string; start: string; end: string }

/** The goal window that contains `today` (or the challenge's last one, once it's over). */
export function goalWindow(c: Pick<Challenge, "startDate" | "endDate">, per: GoalPeriod, today: string): GoalWindow {
  const day = today < c.startDate ? c.startDate : today > c.endDate ? c.endDate : today;
  if (per === "challenge") return { label: "Whole challenge", start: c.startDate, end: c.endDate };
  if (per === "day") return { label: day === today ? "Today" : "Last day", start: day, end: day };
  // Weeks run in 7-day blocks from the start date
  const offset = Math.floor(daysBetween(c.startDate, day) / 7) * 7;
  const start = shiftYmd(c.startDate, offset);
  const end = shiftYmd(start, 6) < c.endDate ? shiftYmd(start, 6) : c.endDate;
  return { label: day === today ? "This week" : "Last week", start, end };
}

/** Sum of a member's values inside a date window. */
export function totalIn(d: Pick<ChallengeDetail, "days" | "values">, metric: number, userId: number, w: { start: string; end: string }): number {
  const vals = d.values[metric]?.[userId] ?? [];
  let t = 0;
  d.days.forEach((day, i) => { if (day >= w.start && day <= w.end) t += vals[i] ?? 0; });
  return t;
}

export const TIERS = [
  { name: "Bronze", at: 0.2, color: "#B87333" },
  { name: "Silver", at: 0.4, color: "#A8A9AD" },
  { name: "Gold", at: 0.6, color: "#E5B53A" },
  { name: "Platinum", at: 0.8, color: "#7FA7B5" },
  { name: "Diamond", at: 1, color: "#5BC0EB" },
] as const;

/** How many tiers (0–5) a value has reached against a target. */
export function tiersReached(value: number, target: number): number {
  if (target <= 0) return 0;
  const f = value / target;
  return TIERS.filter(t => f >= t.at - 1e-9).length;
}

/** Number of days in each date range, for the "N days" pills. */
export function challengeLength(c: Pick<Challenge, "startDate" | "endDate">): number {
  return daysBetween(c.startDate, c.endDate) + 1;
}

// ── List summaries ──
export interface ChallengeSummary {
  challenge: Challenge;
  status: ChallengeStatus;
  memberCount: number;
  /** First few members, for the avatar row */
  faces: Pick<ChallengeMember, "id" | "name" | "avatarUrl" | "initials" | "color">[];
  /** First metric */
  myTotal: number;
  myRank: number | null;
  entries: number;
  /** Team challenges: the group's total and target on the first metric */
  teamTotal: number | null;
  passedBy: string[];
  /** Duos: whether I'm still waiting for a partner */
  needsPartner: boolean;
}

export function summarize(d: ChallengeDetail): ChallengeSummary {
  const rows = standings(d, 0);
  const mine = rows.find(r => r.isMine);
  const myDuo = d.duos.find(x => x.memberIds.includes(d.me));
  return {
    challenge: d.challenge,
    status: challengeStatus(d.challenge, d.today),
    memberCount: d.members.length,
    faces: d.members.slice(0, 8).map(({ id, name, avatarUrl, initials, color }) => ({ id, name, avatarUrl, initials, color })),
    myTotal: memberTotal(d, 0, d.me),
    myRank: d.challenge.format === "team" ? null : mine?.rank ?? null,
    entries: rows.length,
    teamTotal: d.challenge.format === "team" ? rows.reduce((a, r) => a + r.total, 0) : null,
    passedBy: d.passedBy,
    needsPartner: d.challenge.format === "duos" && !!myDuo && myDuo.memberIds.length < 2,
  };
}

export const ordinal = (n: number) => {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
  return `${n}${s}`;
};

// ── Validation ──
export interface NewChallenge {
  name: string;
  description?: string | null;
  format: ChallengeFormat;
  startDate: string;
  endDate: string;
  metrics: ChallengeMetric[];
  /** Duos: name for the creator's pair */
  duoName?: string | null;
}

const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** Returns a cleaned challenge or an error message. */
export function validateChallenge(raw: any, today: string): NewChallenge | string {
  const name = String(raw?.name ?? "").trim().slice(0, 40);
  if (!name) return "Give the challenge a name.";
  const description = raw?.description ? String(raw.description).trim().slice(0, 200) || null : null;
  const format = raw?.format;
  if (format !== "ffa" && format !== "duos" && format !== "team") return "Pick a format.";
  const { startDate, endDate } = raw ?? {};
  if (!YMD.test(startDate ?? "") || !YMD.test(endDate ?? "")) return "Pick start and end dates.";
  if (endDate < startDate) return "The end date is before the start date.";
  if (endDate < today) return "The end date has already passed.";
  if (daysBetween(startDate, endDate) + 1 > MAX_DAYS) return "Challenges can run for up to a year.";
  if (daysBetween(today, startDate) > 90) return "Start within the next 90 days.";
  if (!Array.isArray(raw?.metrics) || !raw.metrics.length) return "Pick what you're competing on.";
  if (raw.metrics.length > MAX_METRICS) return `Pick up to ${MAX_METRICS} things to track.`;
  const metrics: ChallengeMetric[] = [];
  const seen = new Set<string>();
  for (const m of raw.metrics) {
    if (!METRIC_KINDS.includes(m?.kind)) return "Unknown thing to track.";
    const out: ChallengeMetric = { kind: m.kind };
    if (m.kind === "reps") {
      const id = Number(m.exerciseId);
      if (!Number.isInteger(id) || id <= 0) return "Pick an exercise for reps.";
      out.exerciseId = id;
      out.exerciseName = String(m.exerciseName ?? "").trim().slice(0, 60) || null;
    }
    const key = `${out.kind}:${out.exerciseId ?? ""}`;
    if (seen.has(key)) return `${metricLabel(out)} is in there twice.`;
    seen.add(key);
    if (m.goal != null) {
      const target = Number(m.goal.target);
      const per = m.goal.per;
      if (!(target > 0) || !Number.isFinite(target)) return `Enter a goal above zero for ${metricLabel(out)}.`;
      if (per !== "day" && per !== "week" && per !== "challenge") return "Pick how often the goal resets.";
      if (format === "team" && per === "day") return "Team goals are weekly or for the whole challenge.";
      out.goal = { target, per };
    } else if (format === "team") {
      return `Set the team target for ${metricLabel(out)}.`;
    }
    metrics.push(out);
  }
  const duoName = raw?.duoName ? String(raw.duoName).trim().slice(0, 30) || null : null;
  return { name, description, format, startDate, endDate, metrics, duoName };
}
