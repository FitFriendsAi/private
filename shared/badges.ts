/**
 * Badge catalog — static definitions only. Which badges a user has actually
 * earned lives in the userBadges table (shared/schema.ts); this file is the
 * single source of truth for what badges exist and what unlocks them, shared
 * between the award-detection logic (server/services/badges.ts) and the
 * trophy-case UI (mobile/app/badges.tsx) so both read from the same list.
 */

export type BadgeCategory = "strength" | "streak" | "volume" | "consistency" | "steps" | "distance";
export type BadgeTier = "bronze" | "silver" | "gold" | "platinum" | "diamond";

export interface BadgeDef {
  id: string;
  category: BadgeCategory;
  label: string;
  description: string;
  emoji: string;
  tier: BadgeTier;
}

const TIER_BY_INDEX: BadgeTier[] = ["bronze", "silver", "gold", "platinum", "diamond", "diamond", "diamond"];
const tierFor = (i: number) => TIER_BY_INDEX[i] ?? "diamond";

// ── Strength lifts ──────────────────────────────────────────────────────────
// Threshold is the heaviest weight actually logged for at least one rep, in
// lbs. Nothing is estimated (no 1-rep-max formulas). Curls count the dumbbell
// you curled, per hand.
// Keyword matchers decide which logged exercises count toward each lift —
// kept broad (any bench press variant counts toward "Bench Press") except
// where a specific equipment word would badly skew the numbers, like
// dumbbell overhead press being per-hand rather than total load.
export const LIFT_THRESHOLDS: Record<string, number[]> = {
  bench:    [135, 185, 225, 275, 315, 405],
  squat:    [135, 185, 225, 275, 315, 405],
  deadlift: [135, 225, 315, 405, 495, 585],
  ohp:      [95, 135, 185, 225],
  curl:     [20, 25, 30, 35, 40, 45, 50],
};

export const LIFT_LABELS: Record<string, string> = {
  bench: "Bench Press", squat: "Squat", deadlift: "Deadlift", ohp: "Overhead Press", curl: "Dumbbell Curl",
};

const LIFT_EMOJI: Record<string, string> = {
  bench: "🏋️", squat: "🦵", deadlift: "💀", ohp: "🙌", curl: "💪",
};

export const LIFT_MATCHERS: Record<string, (exerciseName: string) => boolean> = {
  bench:    (n) => n.toLowerCase().includes("bench press"),
  squat:    (n) => n.toLowerCase().includes("squat"),
  deadlift: (n) => n.toLowerCase().includes("deadlift"),
  ohp:      (n) => {
    const lower = n.toLowerCase();
    return (lower.includes("overhead press") || lower.includes("military press")) && !lower.includes("dumbbell");
  },
  // Dumbbell biceps curls only: not hammer, reverse, wrist, leg/hamstring, barbell, EZ-bar, cable or machine
  curl:     (n) => {
    const lower = n.toLowerCase();
    return lower.includes("curl")
      && (lower.includes("dumbbell") || lower.includes("concentration"))
      && !/hammer|reverse|wrist|leg|hamstring|barbell|ez|cable|machine/.test(lower);
  },
};

// ── Streak (consecutive weeks hitting the weekly workout target) ────────────
// The ids date from when streaks were counted in days; they're kept so badges
// people already earned stay in their trophy case.
export const STREAK_WEEK_BADGES = [
  { id: "streak_7", weeks: 4 },
  { id: "streak_30", weeks: 12 },
  { id: "streak_100", weeks: 26 },
  { id: "streak_365", weeks: 52 },
];

// ── Total lifetime volume (sum of weight × reps across every set, lbs) ──────
export const VOLUME_THRESHOLDS = [10_000, 50_000, 100_000, 500_000, 1_000_000];

// ── Total workouts ever logged ───────────────────────────────────────────────
export const WORKOUT_COUNT_THRESHOLDS = [1, 10, 50, 100, 250, 500];

// ── Steps (daily totals from Apple Health or typed in) ──────────────────────
export const STEPS_DAY_THRESHOLDS = [10_000, 15_000, 20_000, 30_000];
export const STEPS_TOTAL_THRESHOLDS = [100_000, 500_000, 1_000_000, 5_000_000, 10_000_000];
/** Days in a row hitting the daily step goal. */
export const STEP_STREAK_THRESHOLDS = [7, 30, 100];

// ── Running & walking ───────────────────────────────────────────────────────
/** Longest single logged run or walk, in meters: 5K, 10K, half and full marathon. */
export const LONG_RUN_METERS = [5000, 10000, 21097, 42195];
const LONG_RUN_LABELS: Record<number, string> = { 5000: "5K", 10000: "10K", 21097: "Half Marathon", 42195: "Marathon" };
/** A distance typed as 3.1 mi is 4,989 m: count it as a 5K (and 6.2 mi as a 10K, and so on). */
export const LONG_RUN_TOLERANCE = 0.995;
/** Lifetime miles covered running and walking. */
export const DISTANCE_MILE_THRESHOLDS = [25, 100, 250, 500, 1000];
/** Runs and walks logged one at a time. */
export const RUN_COUNT_THRESHOLDS = [1, 10, 50, 100];

const fmtCount = (n: number) => n >= 1_000_000 ? `${n / 1_000_000}M` : n >= 1000 ? `${n / 1000}K` : String(n);

function stepBadges(): BadgeDef[] {
  return [
    ...STEPS_DAY_THRESHOLDS.map((n, i) => ({
      id: `stepsday_${n}`, category: "steps" as const, label: `${fmtCount(n)} Step Day`,
      description: `Walk ${n.toLocaleString()} steps in one day`, emoji: "👟", tier: tierFor(i),
    })),
    ...STEPS_TOTAL_THRESHOLDS.map((n, i) => ({
      id: `stepstotal_${n}`, category: "steps" as const, label: `${fmtCount(n)} Steps`,
      description: `Walk ${n.toLocaleString()} steps in total`, emoji: "🚶", tier: tierFor(i),
    })),
    ...STEP_STREAK_THRESHOLDS.map((n, i) => ({
      id: `stepstreak_${n}`, category: "steps" as const, label: `${n}-Day Step Streak`,
      description: `Hit your daily step goal ${n} days in a row`, emoji: "🔥", tier: tierFor(i),
    })),
  ];
}

function distanceBadges(): BadgeDef[] {
  return [
    ...LONG_RUN_METERS.map((m, i) => ({
      id: `longrun_${m}`, category: "distance" as const, label: LONG_RUN_LABELS[m],
      description: m === 5000 || m === 10000
        ? `Log a single run or walk of ${m / 1000} km (${(m / 1609.344).toFixed(1)} mi) or more`
        : `Log a single run or walk of ${(m / 1000).toFixed(1)} km (${(m / 1609.344).toFixed(1)} mi) or more`,
      emoji: "🏅", tier: tierFor(i),
    })),
    ...DISTANCE_MILE_THRESHOLDS.map((n, i) => ({
      id: `distance_${n}`, category: "distance" as const, label: `${n.toLocaleString()} Miles`,
      description: `Cover ${n.toLocaleString()} miles running and walking in total`, emoji: "🗺️", tier: tierFor(i),
    })),
    ...RUN_COUNT_THRESHOLDS.map((n, i) => ({
      id: `runs_${n}`, category: "distance" as const, label: n === 1 ? "First Run" : `${n} Runs & Walks`,
      description: n === 1 ? "Log your first run or walk" : `Log ${n} runs or walks`, emoji: "⏱️", tier: tierFor(i),
    })),
  ];
}

function strengthBadges(): BadgeDef[] {
  const out: BadgeDef[] = [];
  for (const [lift, thresholds] of Object.entries(LIFT_THRESHOLDS)) {
    thresholds.forEach((t, i) => {
      out.push({
        id: `${lift}_${t}`,
        category: "strength",
        label: `${t} lb ${LIFT_LABELS[lift]}`,
        description: lift === "curl"
          ? `Curl a ${t} lb dumbbell for at least one rep`
          : `Lift ${t} lb on ${LIFT_LABELS[lift]} for at least one rep`,
        emoji: LIFT_EMOJI[lift],
        tier: tierFor(i),
      });
    });
  }
  return out;
}

function streakBadges(): BadgeDef[] {
  return STREAK_WEEK_BADGES.map(({ id, weeks }, i) => ({
    id,
    category: "streak",
    label: weeks === 52 ? "1 Year Streak" : `${weeks}-Week Streak`,
    description: `Hit your weekly workout goal ${weeks} weeks in a row`,
    emoji: "🔥",
    tier: tierFor(i),
  }));
}

function volumeBadges(): BadgeDef[] {
  return VOLUME_THRESHOLDS.map((lbs, i) => ({
    id: `volume_${lbs}`,
    category: "volume",
    label: lbs >= 1_000_000 ? `${lbs / 1_000_000}M lbs Lifted` : `${(lbs / 1000).toLocaleString()}K lbs Lifted`,
    description: `Lift a cumulative total of ${lbs.toLocaleString()} lbs across all workouts`,
    emoji: "📈",
    tier: tierFor(i),
  }));
}

function consistencyBadges(): BadgeDef[] {
  return WORKOUT_COUNT_THRESHOLDS.map((n, i) => ({
    id: `workouts_${n}`,
    category: "consistency",
    label: n === 1 ? "First Workout" : `${n} Workouts Logged`,
    description: n === 1 ? "Log your first workout" : `Log ${n} total workouts`,
    emoji: "✅",
    tier: tierFor(i),
  }));
}

export const BADGE_CATALOG: BadgeDef[] = [
  ...strengthBadges(),
  ...streakBadges(),
  ...volumeBadges(),
  ...consistencyBadges(),
  ...stepBadges(),
  ...distanceBadges(),
];

export const BADGE_BY_ID: Record<string, BadgeDef> = Object.fromEntries(
  BADGE_CATALOG.map(b => [b.id, b])
);

export const TIER_COLOR: Record<BadgeTier, string> = {
  bronze:   "#cd7f32",
  silver:   "#c0c0c0",
  gold:     "#ffd700",
  platinum: "#9bd1ff",
  diamond:  "#c8e84c",
};
