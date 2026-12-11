/**
 * Line-drawn badge emblems for the Trophy Case: one emblem per badge family,
 * drawn with a single thin stroke, and 1–5 small stars underneath for the tier.
 */
import Svg, { Path, Circle, Rect, Ellipse } from "react-native-svg";
import { View } from "react-native";
import type { BadgeTier } from "@shared/badges";

const TIER_RANK: Record<BadgeTier, number> = { bronze: 1, silver: 2, gold: 3, platinum: 4, diamond: 5 };

/** 5-point star path centred on (cx, cy). */
function starPath(cx: number, cy: number, r: number, inner = 0.45): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const rad = (i % 2 === 0 ? r : r * inner);
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    pts.push(`${(cx + rad * Math.cos(a)).toFixed(2)} ${(cy + rad * Math.sin(a)).toFixed(2)}`);
  }
  return `M${pts.join(" L")} Z`;
}

/** Scalloped "seal" outline centred on (cx, cy). */
function sealPath(cx: number, cy: number, r: number, bumps = 12): string {
  const n = bumps * 2;
  const pts: string[] = [];
  for (let i = 0; i < n; i++) {
    const rad = i % 2 === 0 ? r : r * 0.88;
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    pts.push(`${(cx + rad * Math.cos(a)).toFixed(2)} ${(cy + rad * Math.sin(a)).toFixed(2)}`);
  }
  return `M${pts.join(" L")} Z`;
}

type Family = "bench" | "squat" | "deadlift" | "ohp" | "curl" | "streak" | "volume" | "workouts" | "first"
  | "steps" | "stepstreak" | "longrun" | "distance" | "runs";

const FAMILIES = ["bench", "squat", "deadlift", "ohp", "curl", "streak", "volume", "workouts", "stepstreak", "longrun", "distance", "runs"];

function familyOf(id: string): Family {
  if (id === "workouts_1") return "first";
  const f = id.split("_")[0];
  if (f === "stepsday" || f === "stepstotal") return "steps";
  return (FAMILIES.includes(f) ? f : "workouts") as Family;
}

/** One footprint (sole + toes) centred on (cx, cy). */
function Foot({ cx, cy, sole, toes }: { cx: number; cy: number; sole: object; toes: object }) {
  return (<>
    <Ellipse cx={cx} cy={cy} rx={6.5} ry={10} {...sole} />
    <Circle cx={cx - 4.5} cy={cy - 14} r={2} {...toes} />
    <Circle cx={cx} cy={cy - 15.5} r={2} {...toes} />
    <Circle cx={cx + 4.5} cy={cy - 14} r={2} {...toes} />
  </>);
}

/** Gold used to fill earned emblems. */
export const BADGE_GOLD = "#E5B53A";

/**
 * `fill` is null for locked badges (outline only). Earned badges fill parts
 * of the emblem with gold and with the ink colour ("black" in light mode).
 */
function Emblem({ family, color, sw, fill }: { family: Family; color: string; sw: number; fill: { ink: string; gold: string } | null }) {
  const p = { stroke: color, strokeWidth: sw, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, fill: "none" };
  const gold = fill ? { ...p, fill: fill.gold } : p;
  const ink  = fill ? { ...p, fill: fill.ink } : p;
  switch (family) {
    case "bench": // medal on a ribbon: black ribbon, gold medal
      return (<>
        <Path d="M23 5 L23 16 L32 22 L41 16 L41 5 Z" {...ink} />
        <Circle cx={32} cy={39} r={15} {...gold} />
        <Path d={starPath(32, 39.5, 7)} {...p} />
      </>);
    case "squat": // black shield with a gold star
      return (<>
        <Path d="M32 6 L51 13 V29 C51 43 43 52 32 58 C21 52 13 43 13 29 V13 Z" {...ink} />
        <Path d={starPath(32, 30, 9)} {...gold} />
      </>);
    case "deadlift": // trophy, all gold
      return (<>
        <Path d="M20 13 H14 C14 21 17 25 21 26" {...p} />
        <Path d="M44 13 H50 C50 21 47 25 43 26" {...p} />
        <Path d="M20 9 H44 V23 C44 30.5 38.6 36 32 36 C25.4 36 20 30.5 20 23 Z" {...gold} />
        <Path d="M32 36 V45" {...p} />
        <Path d="M25 55 L27 45 H37 L39 55 Z" {...gold} />
        <Path d={starPath(32, 21.5, 5.5)} {...p} />
      </>);
    case "ohp": // gold disc, black figure with arms raised, with bursts
      return (<>
        {fill && <Circle cx={32} cy={32} r={27} {...gold} />}
        <Circle cx={32} cy={14} r={5} {...ink} />
        <Path d="M32 21 V38 M32 25 L22 11 M32 25 L42 11 M32 38 L25 54 M32 38 L39 54" {...p} />
        <Path d="M12 22 L16 24 M52 22 L48 24 M11 33 H16 M53 33 H48 M14 44 L18 42 M50 44 L46 42" {...p} />
      </>);
    case "curl": // gold ring, black dumbbell plates
      return (<>
        <Circle cx={32} cy={32} r={26} {...gold} />
        <Path d="M22 32 H42" {...p} />
        <Rect x={15} y={24} width={7} height={16} rx={2} {...ink} />
        <Rect x={42} y={24} width={7} height={16} rx={2} {...ink} />
        <Path d="M11 30 V34 M53 30 V34" {...p} />
        <Path d="M24 17 C28 14.5 36 14.5 40 17 M26 47 C29.5 49 34.5 49 38 47" {...p} />
      </>);
    case "streak": // gold seal, black flame
      return (<>
        <Path d={sealPath(32, 32, 26)} {...gold} />
        <Path d="M32 17 C36 23 42 27 42 35 C42 41 37.5 45 32 45 C26.5 45 22 41 22 35 C22 30 25 27 27 24 C27.5 28 29 30 31 30 C30 25 30 21 32 17 Z" {...ink} />
      </>);
    case "volume": // gold bars with an arrow
      return (<>
        <Path d="M9 55 H55" {...p} />
        <Rect x={13} y={41} width={8} height={14} {...gold} />
        <Rect x={28} y={33} width={8} height={22} {...gold} />
        <Rect x={43} y={25} width={8} height={30} {...gold} />
        <Path d="M12 30 L25 18 L33 24 L50 9" {...p} />
        <Path d="M42 9 H50 V17" {...p} />
      </>);
    case "steps": // two footprints: gold soles, black toes
      return (<>
        <Foot cx={23} cy={42} sole={gold} toes={ink} />
        <Foot cx={41} cy={30} sole={gold} toes={ink} />
      </>);
    case "stepstreak": // gold seal with a black footprint
      return (<>
        <Path d={sealPath(32, 32, 26)} {...gold} />
        <Foot cx={32} cy={37} sole={ink} toes={ink} />
      </>);
    case "longrun": // race bib: black bib, gold number panel, pins at the corners
      return (<>
        <Rect x={10} y={14} width={44} height={36} rx={4} {...ink} />
        <Rect x={17} y={22} width={30} height={20} rx={2} {...gold} />
        <Path d="M25 28 H39 M25 36 H35" {...p} />
        {[[14, 18], [50, 18], [14, 46], [50, 46]].map(([x, y]) => <Circle key={`${x}${y}`} cx={x} cy={y} r={1.6} {...p} />)}
      </>);
    case "distance": // gold disc, a winding route ending at a black pin
      return (<>
        <Circle cx={32} cy={32} r={26} {...gold} />
        <Path d="M14 46 C22 46 22 36 30 36 C38 36 38 28 44 26" {...p} strokeDasharray="3 3.5" />
        <Path d="M44 27 C40 22 38 19.5 38 16.5 C38 13 40.7 10.5 44 10.5 C47.3 10.5 50 13 50 16.5 C50 19.5 48 22 44 27 Z" {...ink} />
        <Circle cx={14} cy={46} r={2.2} {...p} />
      </>);
    case "runs": // stopwatch: gold face, black button and hand
      return (<>
        <Rect x={28} y={5} width={8} height={5} rx={1.5} {...ink} />
        <Path d="M32 10 V13 M46 15 L49 12" {...p} />
        <Circle cx={32} cy={36} r={21} {...gold} />
        <Path d="M32 36 L32 23 M32 36 L40 41" {...p} {...(fill ? { stroke: fill.ink, strokeWidth: sw * 1.4 } : {})} />
        <Circle cx={32} cy={36} r={2} {...ink} />
      </>);
    case "first": // gold flag on a black pole
      return (<>
        <Path d="M22 56 V8" {...p} />
        <Path d="M22 10 H46 L41 18.5 L46 27 H22 Z" {...gold} />
        <Path d="M14 56 H34" {...p} />
      </>);
    default: // black seal with a gold check
      return (<>
        <Path d={sealPath(32, 32, 26)} {...ink} />
        <Path d="M23 32.5 L29.5 39 L42 26" {...p} {...(fill ? { stroke: fill.gold, strokeWidth: sw * 1.6 } : {})} />
      </>);
  }
}

export function BadgeEmblem({ id, tier, earned, color, faint, size = 60, colored = true }: {
  id: string; tier: BadgeTier; earned: boolean; color: string; faint: string; size?: number;
  /** Fill earned emblems with gold and ink. Off = outline only. */
  colored?: boolean;
}) {
  const ink = earned ? color : faint;
  const rank = TIER_RANK[tier];
  const starW = 9, gap = 3;
  return (
    <View style={{ alignItems: "center" }}>
      <Svg width={size} height={size} viewBox="0 0 64 64">
        <Emblem family={familyOf(id)} color={ink} sw={2} fill={earned && colored ? { ink: color, gold: BADGE_GOLD } : null} />
      </Svg>
      <Svg width={rank * starW + (rank - 1) * gap} height={starW} viewBox={`0 0 ${rank * starW + (rank - 1) * gap} ${starW}`} style={{ marginTop: 6 }}>
        {Array.from({ length: rank }).map((_, i) => (
          <Path key={i} d={starPath(i * (starW + gap) + starW / 2, starW / 2 + 0.3, starW / 2 - 0.5)}
            fill={earned ? ink : "none"} stroke={ink} strokeWidth={1} strokeLinejoin="round" />
        ))}
      </Svg>
    </View>
  );
}
