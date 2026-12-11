import { useState, useMemo, useCallback } from "react";
import { View, Text, ScrollView, Pressable, Modal, Image, Alert, Platform } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import * as ImagePicker from "expo-image-picker";
import { apiRequest } from "@/lib/api";
import { useTheme } from "@/hooks/use-theme";
import { gramsToLbs, todayStr } from "@/lib/utils";
import Svg, { Circle, Path, Polyline, Rect, Line } from "react-native-svg";
import { Share2, Scale, Dumbbell, ChevronDown, X, BarChart2, LineChart as LineChartIcon, Camera, Plus, Columns2, Flame, CalendarDays } from "lucide-react-native";
import { MuscleHeatmap } from "@/components/MuscleHeatmap";
import { C, inkA } from "@/lib/theme";
import { ConsistencyDots } from "@/components/ConsistencyDots";
import { TrainingChart } from "@/components/TrainingChart";
import { MonthlyReport } from "@/components/MonthlyReport";
import { TrophyCaseCard } from "@/components/badges/TrophyCaseCard";
import { ShareSheet } from "@/components/share/ShareSheet";
import { PhotoDateSheet } from "@/components/PhotoDateSheet";
import { photoTakenDate, fmtPhotoDate } from "@/lib/photo-date";
import type { ShareSpec } from "@/lib/share-card";
import { useMe } from "@/components/social";
import { useUnits } from "@/lib/weather";

const LIME   = C.text;
const BLUE   = C.text2;
const PURPLE = C.muted;
const PINK   = C.text;
const DOT: object = { fontFamily: "Sora-SemiBold" };

const PERIODS = ["1W", "1M", "3M", "1Y", "All"] as const;
type Period = typeof PERIODS[number];

function periodDays(p: Period): number {
  return p === "1W" ? 7 : p === "1M" ? 30 : p === "3M" ? 90 : p === "1Y" ? 365 : 9999;
}

// Generate a zero-value scaffold so the x-axis always renders even with no data
const DAY_ABBR   = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
const MONTH_ABBR = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];

function emptyScaffold(period: Period): { label: string; value: number }[] {
  const now = new Date();
  const addDay = (d: Date, n: number) => { const r = new Date(d); r.setDate(r.getDate() + n); return r; };
  if (period === "1W") {
    return Array.from({ length: 7 }, (_, i) => {
      const d = addDay(now, i - 6);
      return { label: DAY_ABBR[d.getDay()], value: 0 };
    });
  }
  if (period === "1M") {
    return Array.from({ length: 30 }, (_, i) => {
      const d = addDay(now, i - 29);
      return { label: String(d.getDate()), value: 0 };
    });
  }
  if (period === "3M") {
    return Array.from({ length: 13 }, (_, i) => {
      const d = addDay(now, (i - 12) * 7);
      return { label: `${d.getMonth() + 1}/${d.getDate()}`, value: 0 };
    });
  }
  if (period === "1Y") {
    return Array.from({ length: 12 }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() - 11 + i, 1);
      return { label: MONTH_ABBR[d.getMonth()], value: 0 };
    });
  }
  // "All"
  return MONTH_ABBR.map(label => ({ label, value: 0 }));
}

// ── Single-colour donut ring (calories card) ──────────────────────
function Donut({
  pct, size, strokeWidth, trackColor, fillColor,
}: {
  pct: number; size: number; strokeWidth: number;
  trackColor: string; fillColor: string;
}) {
  const r    = (size - strokeWidth) / 2;
  const circ = 2 * Math.PI * r;
  const dash = Math.min(pct, 1) * circ;
  return (
    <Svg width={size} height={size}>
      <Circle cx={size / 2} cy={size / 2} r={r}
        stroke={trackColor} strokeWidth={strokeWidth} fill="none" />
      {pct > 0 && (
        <Circle cx={size / 2} cy={size / 2} r={r}
          stroke={fillColor} strokeWidth={strokeWidth} fill="none"
          strokeDasharray={`${dash} ${circ - dash}`}
          strokeLinecap="round"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      )}
    </Svg>
  );
}

// Convert values into integer percentages that sum to exactly 100
// (largest-remainder method). Returns all zeros when the total is 0.
function sharesTo100(vals: number[]): number[] {
  const total = vals.reduce((s, v) => s + v, 0);
  if (total <= 0) return vals.map(() => 0);
  const raw   = vals.map(v => (v / total) * 100);
  const out   = raw.map(Math.floor);
  const rem   = 100 - out.reduce((s, v) => s + v, 0);
  const order = raw.map((r, i) => ({ i, frac: r - Math.floor(r) })).sort((a, b) => b.frac - a.frac);
  for (let k = 0; k < rem && k < order.length; k++) out[order[k].i]++;
  return out;
}

// ── Multi-segment macro donut (fat/carbs/protein arcs) ────────────
function MacroDonut({
  fat, carbs, protein, size, strokeWidth,
}: {
  fat: number; carbs: number; protein: number;
  size: number; strokeWidth: number;
}) {
  const total = fat + carbs + protein;
  const r     = (size - strokeWidth) / 2;
  const circ  = 2 * Math.PI * r;
  const cx    = size / 2;
  const cy    = size / 2;

  if (total <= 0) {
    return (
      <Svg width={size} height={size}>
        <Circle cx={cx} cy={cy} r={r}
          stroke={inkA(0.08)} strokeWidth={strokeWidth} fill="none" />
      </Svg>
    );
  }

  // Build segments: fat → carbs → protein, starting from top
  const segs = [
    { color: PURPLE, val: fat },
    { color: BLUE,   val: carbs },
    { color: LIME,   val: protein },
  ];
  let angle = -90;
  const rendered = segs.map((seg, i) => {
    if (seg.val <= 0) return null;
    const arcLen = (seg.val / total) * circ;
    const startAngle = angle;
    angle += (seg.val / total) * 360;
    return (
      <Circle key={i}
        cx={cx} cy={cy} r={r}
        stroke={seg.color} strokeWidth={strokeWidth} fill="none"
        strokeDasharray={`${arcLen} ${circ - arcLen}`}
        transform={`rotate(${startAngle} ${cx} ${cy})`}
      />
    );
  });

  return (
    <Svg width={size} height={size}>
      <Circle cx={cx} cy={cy} r={r}
        stroke={inkA(0.08)} strokeWidth={strokeWidth} fill="none" />
      {rendered}
    </Svg>
  );
}

// ── Stacked macro bar chart ───────────────────────────────────────
function StackedBars({
  data, w, h = 80,
}: {
  data: { label: string; fat: number; carbs: number; protein: number }[];
  w: number; h?: number;
}) {
  if (w <= 0 || data.length === 0) return null;
  const n      = data.length;
  const gap    = n > 20 ? 1 : n > 10 ? 2 : 4;
  const barW   = Math.max(1, (w - gap * (n - 1)) / n);
  const labelH = 14;
  const chartH = h - labelH;
  const hasAny = data.some(d => d.fat + d.carbs + d.protein > 0);
  const maxV   = hasAny
    ? Math.max(...data.map(d => d.fat + d.carbs + d.protein), 1)
    : 1;

  const showLabel = (i: number) => {
    if (n <= 7)  return true;
    if (n <= 15) return i === 0 || i === n - 1 || i % 3 === 0;
    if (n <= 31) return i === 0 || i === n - 1 || i % 7 === 0;
    return i === 0 || i === n - 1 || i % Math.ceil(n / 6) === 0;
  };

  return (
    <Svg width={w} height={h}>
      <Line x1={0} y1={chartH} x2={w} y2={chartH} stroke={C.line} strokeWidth={1} />
      {data.map((d, i) => {
        const total = d.fat + d.carbs + d.protein;
        if (total <= 0) return null;
        const totalH = (total / maxV) * chartH;
        const x = i * (barW + gap);
        const fatH  = (d.fat     / total) * totalH;
        const crbH  = (d.carbs   / total) * totalH;
        const prtH  = (d.protein / total) * totalH;
        let y = chartH;
        const rects = [];
        if (fatH  > 0) { y -= fatH;  rects.push(<Rect key="f" x={x} y={y} width={barW} height={fatH}  fill={PURPLE} />); }
        if (crbH  > 0) { y -= crbH;  rects.push(<Rect key="c" x={x} y={y} width={barW} height={crbH}  fill={BLUE}   />); }
        if (prtH  > 0) { y -= prtH;  rects.push(<Rect key="p" x={x} y={y} width={barW} height={prtH}  fill={LIME}   />); }
        return <Svg key={i}>{rects}</Svg>;
      })}
      {data.map((d, i) => {
        if (!showLabel(i)) return null;
        const x = i * (barW + gap) + barW / 2;
        return (
          <SvgText key={`l${i}`} x={x} y={h} fontSize={8} fontWeight="600"
            fill={i === n - 1 && hasAny ? C.text : C.faint} textAnchor="middle">
            {d.label}
          </SvgText>
        );
      })}
    </Svg>
  );
}

// ── Period bar chart — optional y-axis + goal line ───────────────
function PeriodBars({
  data, maxVal, barColor, w, h = 72, showAxis = false, goalLine, minVal = 0,
}: {
  data: { label: string; value: number }[];
  maxVal: number;
  barColor: string;
  w: number;
  h?: number;
  showAxis?: boolean;
  goalLine?: number;
  minVal?: number;
}) {
  if (w <= 0 || data.length === 0) return null;
  const yAxisW = showAxis ? 34 : 0;
  const chartW = w - yAxisW;
  const n      = data.length;
  const gap    = n > 20 ? 1 : n > 10 ? 2 : 4;
  const barW   = Math.max(1, (chartW - gap * (n - 1)) / n);
  const hasAny = data.some(d => d.value > 0);
  const maxV   = Math.max(maxVal, hasAny ? Math.max(...data.map(d => d.value)) : 0, 1);
  const minV   = minVal;
  const range  = maxV - minV || 1;
  const labelH = 14;
  const chartH = h - labelH;

  // Y-axis ticks
  const ticks: number[] = showAxis ? (() => {
    if (minV > 0) {
      // Round steps (1, 2, 5, 10…) so labels are evenly spaced and none are skipped
      const raw = range / 6;
      const mag = 10 ** Math.floor(Math.log10(raw));
      const step = [1, 2, 2.5, 5, 10].map(f => f * mag).find(st => st >= raw) ?? 10 * mag;
      const out: number[] = [];
      for (let t = Math.ceil(minV / step) * step; t <= maxV + 1e-9; t += step) out.push(Math.round(t * 100) / 100);
      return out;
    }
    const step = Math.ceil(maxV / 4 / 50) * 50 || 50;
    return [0, step, step * 2, step * 3, step * 4].filter(t => t <= maxV + step);
  })() : [];

  const showLabel = (i: number) => {
    if (n <= 7)  return true;
    if (n <= 15) return i === 0 || i === n - 1 || i % 3 === 0;
    if (n <= 31) return i === 0 || i === n - 1 || i % 7 === 0;
    return i === 0 || i === n - 1 || i % Math.ceil(n / 6) === 0;
  };

  const yOf = (v: number) => chartH - ((v - minV) / range) * chartH;

  const bars = hasAny ? data.map((d, i) => {
    if (d.value <= 0) return null;
    const top = yOf(d.value);
    const bh = Math.max(2, chartH - top);
    const x  = yAxisW + i * (barW + gap);
    return (
      <Rect key={`b${i}`}
        x={x} y={top} width={barW} height={bh} rx={2}
        fill={barColor}
      />
    );
  }) : null;

  const labels = data.map((d, i) => {
    if (!showLabel(i)) return null;
    const x      = yAxisW + i * (barW + gap) + barW / 2;
    const isLast = i === n - 1;
    return (
      <SvgText key={`l${i}`} x={x} y={h}
        fontSize={8} fontWeight="600"
        fill={isLast && hasAny ? C.text : C.faint}
        textAnchor="middle"
      >
        {d.label}
      </SvgText>
    );
  });

  const goalY = goalLine != null ? yOf(goalLine) : null;

  return (
    <Svg width={w} height={h}>
      {ticks.map((t, i) => {
        const y = yOf(t);
        return (
          <Svg key={`t${i}`}>
            <Line x1={yAxisW} y1={y} x2={w} y2={y} stroke={C.card} strokeWidth={1} />
            <SvgText x={yAxisW - 4} y={Math.max(8, y + 4)} fontSize={8} fontWeight="600"
              fill={C.faint} textAnchor="end">{t}</SvgText>
          </Svg>
        );
      })}
      <Line x1={yAxisW} y1={chartH} x2={w} y2={chartH} stroke={C.line} strokeWidth={1} />
      {bars}
      {labels}
      {goalY != null && goalY >= 0 && (
        <Svg>
          <Line x1={yAxisW} y1={goalY} x2={w} y2={goalY}
            stroke={LIME} strokeWidth={1.5} strokeDasharray="4,3" />
          <SvgText x={yAxisW - 4} y={goalY + 4} fontSize={8} fontWeight="600"
            fill={LIME} textAnchor="end">goal</SvgText>
        </Svg>
      )}
    </Svg>
  );
}

// ── Calorie line chart (with y-axis + optional goal line) ─────────
function PeriodLine({
  data, maxVal, color, w, h = 110, goalLine, minVal = 0,
}: {
  data: { label: string; value: number }[];
  maxVal: number;
  color: string;
  w: number;
  h?: number;
  goalLine?: number;
  minVal?: number;
}) {
  if (w <= 0 || data.length === 0) return null;
  const yAxisW = 34;
  const labelH = 14;
  const chartW = w - yAxisW;
  const chartH = h - labelH;
  const hasAny = data.some(d => d.value > 0);
  const maxV   = Math.max(maxVal, hasAny ? Math.max(...data.map(d => d.value)) : 0, 1);
  const minV   = minVal;
  const range  = maxV - minV || 1;
  const pad    = 4;

  // Y-axis ticks
  const tickCount = 4;
  const rawStep = minV > 0 ? range / 6 : range / tickCount;
  const mag = 10 ** Math.floor(Math.log10(rawStep));
  const step = minV > 0
    ? ([1, 2, 2.5, 5, 10].map(f => f * mag).find(st => st >= rawStep) ?? 10 * mag)
    : (Math.ceil(maxV / 4 / 50) * 50 || 50);
  const ticks: number[] = [];
  if (minV > 0) {
    // Round steps so labels are evenly spaced and none are skipped
    for (let t = Math.ceil(minV / step) * step; t <= maxV + 1e-9; t += step) ticks.push(Math.round(t * 100) / 100);
  } else {
    for (let t = 0; t <= maxV + step; t += step) ticks.push(t);
  }

  const n = data.length;
  const showLabel = (i: number) => {
    if (n <= 7)  return true;
    if (n <= 15) return i === 0 || i === n - 1 || i % 3 === 0;
    if (n <= 31) return i === 0 || i === n - 1 || i % 7 === 0;
    return i === 0 || i === n - 1 || i % Math.ceil(n / 6) === 0;
  };

  const xOf = (i: number) =>
    yAxisW + pad + (n === 1 ? chartW / 2 : (i / (n - 1)) * (chartW - pad * 2));
  const yOf = (v: number) => pad + ((maxV - v) / range) * (chartH - pad * 2);

  const pts = data
    .filter(d => d.value > 0)
    .map((_, origI) => {
      const i = data.findIndex((d2, j) => j >= origI && d2.value > 0);
      return null; // handled below
    });

  // Build polyline points only from non-zero entries
  const nonZero = data.map((d, i) => ({ ...d, i })).filter(d => d.value > 0);
  const polyPts = nonZero.map(d => `${xOf(d.i)},${yOf(d.value)}`).join(" ");
  const last    = nonZero[nonZero.length - 1];
  const goalY   = goalLine != null ? yOf(goalLine) : null;

  return (
    <Svg width={w} height={h}>
      {/* Gridlines + y-axis labels */}
      {ticks.map((t, i) => {
        const y = yOf(t);
        return (
          <Svg key={`t${i}`}>
            <Line x1={yAxisW} y1={y} x2={w} y2={y} stroke={C.card} strokeWidth={1} />
            <SvgText x={yAxisW - 4} y={Math.max(8, y + 4)} fontSize={8} fontWeight="600"
              fill={C.faint} textAnchor="end">{t}</SvgText>
          </Svg>
        );
      })}
      {/* Baseline */}
      <Line x1={yAxisW} y1={chartH} x2={w} y2={chartH} stroke={C.line} strokeWidth={1} />
      {/* Goal line */}
      {goalY != null && goalY > 0 && goalY < chartH && (
        <Svg>
          <Line x1={yAxisW} y1={goalY} x2={w} y2={goalY}
            stroke={color} strokeWidth={1.5} strokeDasharray="4,3" />
          <SvgText x={yAxisW - 4} y={goalY + 4} fontSize={8} fontWeight="600"
            fill={color} textAnchor="end">goal</SvgText>
        </Svg>
      )}
      {/* Line */}
      {nonZero.length >= 2 && (
        <Polyline points={polyPts} fill="none" stroke={color}
          strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      )}
      {/* Dot on last point */}
      {last && <Circle cx={xOf(last.i)} cy={yOf(last.value)} r={4} fill={color} />}
      {/* X-axis labels */}
      {data.map((d, i) => {
        if (!showLabel(i)) return null;
        return (
          <SvgText key={`l${i}`} x={xOf(i)} y={h}
            fontSize={8} fontWeight="600"
            fill={i === n - 1 && hasAny ? C.text : C.faint}
            textAnchor="middle">{d.label}</SvgText>
        );
      })}
    </Svg>
  );
}

// ── Macro line chart (fat/carbs/protein as 3 lines) ───────────────
function MacroLine({
  data, w, h = 80,
}: {
  data: { label: string; fat: number; carbs: number; protein: number }[];
  w: number;
  h?: number;
}) {
  if (w <= 0 || data.length === 0) return null;
  const labelH = 14;
  const chartH = h - labelH;
  const pad    = 4;
  const n      = data.length;

  const allVals = data.flatMap(d => [d.fat, d.carbs, d.protein]).filter(v => v > 0);
  const maxV    = allVals.length > 0 ? Math.max(...allVals) : 1;

  const showLabel = (i: number) => {
    if (n <= 7)  return true;
    if (n <= 15) return i === 0 || i === n - 1 || i % 3 === 0;
    if (n <= 31) return i === 0 || i === n - 1 || i % 7 === 0;
    return i === 0 || i === n - 1 || i % Math.ceil(n / 6) === 0;
  };

  const xOf = (i: number) =>
    pad + (n === 1 ? (w - pad * 2) / 2 : (i / (n - 1)) * (w - pad * 2));
  const yOf = (v: number) => pad + ((maxV - v) / maxV) * (chartH - pad * 2);

  const lines = [
    { key: "fat",     color: PURPLE, vals: data.map(d => d.fat) },
    { key: "carbs",   color: BLUE,   vals: data.map(d => d.carbs) },
    { key: "protein", color: LIME,   vals: data.map(d => d.protein) },
  ];

  return (
    <Svg width={w} height={h}>
      <Line x1={0} y1={chartH} x2={w} y2={chartH} stroke={C.line} strokeWidth={1} />
      {lines.map(line => {
        const nonZero = line.vals.map((v, i) => ({ v, i })).filter(p => p.v > 0);
        if (nonZero.length < 2) return null;
        const pts = nonZero.map(p => `${xOf(p.i)},${yOf(p.v)}`).join(" ");
        const last = nonZero[nonZero.length - 1];
        return (
          <Svg key={line.key}>
            <Polyline points={pts} fill="none" stroke={line.color}
              strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            <Circle cx={xOf(last.i)} cy={yOf(last.v)} r={3.5} fill={line.color} />
          </Svg>
        );
      })}
      {data.map((d, i) => {
        if (!showLabel(i)) return null;
        return (
          <SvgText key={`l${i}`} x={xOf(i)} y={h}
            fontSize={8} fontWeight="600"
            fill={i === n - 1 ? C.text : C.faint}
            textAnchor="middle">{d.label}</SvgText>
        );
      })}
    </Svg>
  );
}

// tiny SVG Text (react-native-svg)
function SvgText({ x, y, fontSize, fontWeight, fill, textAnchor, children }: any) {
  const { Text: T } = require("react-native-svg");
  return (
    <T x={x} y={y} fontSize={fontSize} fontWeight={fontWeight}
      fill={fill} textAnchor={textAnchor}>
      {children}
    </T>
  );
}

// ── Weight sparkline ──────────────────────────────────────────────
function WeightLine({ data, dates, color, w, h = 100 }: { data: number[]; dates?: string[]; color: string; w: number; h?: number }) {
  if (data.length < 2 || w <= 0) return null;
  const pad = 8;
  const min = Math.min(...data) - 2;
  const max = Math.max(...data) + 2;
  const rng = max - min || 1;
  const cw = w - pad * 2;
  const ch = h - pad * 2;

  let timestamps: number[] | null = null;
  if (dates && dates.length === data.length) {
    timestamps = dates.map(d => new Date(d + "T12:00:00").getTime());
  }
  const tMin = timestamps ? timestamps[0] : 0;
  const tMax = timestamps ? timestamps[timestamps.length - 1] : data.length - 1;
  const tRng = (tMax - tMin) || 1;

  const points = data.map((v, i) => {
    const xFrac = timestamps ? (timestamps[i] - tMin) / tRng : i / (data.length - 1);
    return { x: pad + xFrac * cw, y: pad + ((max - v) / rng) * ch };
  });

  let pathD = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length; i++) {
    const p0 = points[Math.max(i - 2, 0)];
    const p1 = points[i - 1];
    const p2 = points[i];
    const p3 = points[Math.min(i + 1, points.length - 1)];
    const tension = 0.3;
    const cp1x = p1.x + (p2.x - p0.x) * tension;
    const cp1y = p1.y + (p2.y - p0.y) * tension;
    const cp2x = p2.x - (p3.x - p1.x) * tension;
    const cp2y = p2.y - (p3.y - p1.y) * tension;
    pathD += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p2.x} ${p2.y}`;
  }

  const last = points[points.length - 1];
  return (
    <Svg width={w} height={h}>
      <Path d={pathD} fill="none" stroke={color}
        strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      <Circle cx={last.x} cy={last.y} r={4} fill={color} />
    </Svg>
  );
}

// ── Strength line chart ───────────────────────────────────────────
function StrengthLine({
  data, dates, isBodyweight, color, w, h = 130,
}: {
  data: number[];
  dates: string[];
  isBodyweight: boolean;
  color: string;
  w: number;
  h?: number;
}) {
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  if (data.length < 1 || w <= 0) return null;

  const padTop = 30; // room for PR label + callout label above chart
  const padBot = 16; // room for date label below chart
  const padL   = 8;
  const padR   = 8;
  const chartW = w - padL - padR;
  const chartH = h - padTop - padBot;

  const maxVal = Math.max(...data);
  const minVal = Math.min(...data);
  const range  = maxVal - minVal || 1;
  const suffix = isBodyweight ? "reps" : "lbs";

  const xOf = (i: number) =>
    data.length === 1
      ? padL + chartW / 2
      : padL + (i / (data.length - 1)) * chartW;

  const yOf = (v: number) =>
    padTop + ((maxVal - v) / range) * chartH;

  const lastIdx   = data.length - 1;
  const activeIdx = selectedIdx ?? lastIdx;
  const activeVal = data[activeIdx];
  const activeX   = xOf(activeIdx);
  const activeY   = yOf(activeVal);
  const activeDate = dates[activeIdx]?.slice(5) ?? ""; // MM-DD

  // PR line is always at padTop (maxVal maps there)
  const prY = padTop;

  // Callout label lives in the top padding zone (above the PR line at y=padTop),
  // so it can NEVER overlap the polyline regardless of chart shape.
  // It tracks the active point horizontally so you can see which point it refers to.
  const tipX = Math.min(Math.max(activeX, padL + 28), padL + chartW - 28);
  const tipY = 13; // fixed — always in padTop zone, above the chart area

  // Single-point case
  if (data.length === 1) {
    const midY = padTop + chartH / 2;
    return (
      <Svg width={w} height={h}>
        {/* PR line */}
        <Line x1={padL} y1={prY} x2={padL + chartW} y2={prY}
          stroke={color} strokeWidth={1} strokeDasharray="3 4" opacity={0.3} />
        <SvgText x={padL + chartW} y={prY - 4}
          fontSize={9} fontWeight="700" fill={color} textAnchor="end" opacity={0.5}>
          {`PR · ${maxVal} ${suffix}`}
        </SvgText>
        {/* Flat dashed connector */}
        <Line x1={padL} y1={midY} x2={padL + chartW} y2={midY}
          stroke={color} strokeWidth={1.5} strokeDasharray="4 4" opacity={0.35} />
        {/* Dot */}
        <Circle cx={xOf(0)} cy={midY} r={4} fill={color} />
        {/* Current label — fixed in padTop zone, never overlaps chart */}
        <SvgText x={padL + chartW / 2} y={13}
          fontSize={11} fontWeight="700" fill={color} textAnchor="middle">
          {`${data[0]} ${suffix}`}
        </SvgText>
      </Svg>
    );
  }

  const pts = data.map((v, i) => `${xOf(i)},${yOf(v)}`).join(" ");

  return (
    <Svg width={w} height={h}>
      {/* ── PR dashed horizontal line + label anchored to left ── */}
      <Line x1={padL} y1={prY} x2={padL + chartW} y2={prY}
        stroke={color} strokeWidth={1} strokeDasharray="3 4" opacity={0.3} />
      <SvgText x={padL} y={prY - 4}
        fontSize={9} fontWeight="700" fill={color} textAnchor="start" opacity={0.5}>
        {`PR · ${maxVal} ${suffix}`}
      </SvgText>

      {/* ── Main polyline ── */}
      <Polyline points={pts} fill="none" stroke={color}
        strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />

      {/* ── Vertical indicator at active point ── */}
      <Line x1={activeX} y1={padTop} x2={activeX} y2={h - padBot}
        stroke={color} strokeWidth={1} strokeDasharray="3 3" opacity={0.2} />

      {/* ── Active dot ── */}
      <Circle cx={activeX} cy={activeY} r={5} fill={color} />

      {/* ── Value callout — fixed in padTop zone, tracks x, NEVER overlaps chart ── */}
      <SvgText x={tipX} y={tipY}
        fontSize={11} fontWeight="700" fill={color} textAnchor="middle">
        {`${activeVal} ${suffix}`}
      </SvgText>

      {/* ── Date label at bottom — only shown when user taps a point ── */}
      {selectedIdx !== null && (
        <SvgText x={Math.min(Math.max(activeX, padL + 16), padL + chartW - 16)} y={h - 2}
          fontSize={9} fontWeight="600" fill={color} textAnchor="middle" opacity={0.8}>
          {activeDate}
        </SvgText>
      )}

      {/* ── Tap zones (midpoint-split so every pixel is covered) ── */}
      {data.map((_, i) => {
        const cx      = xOf(i);
        const prevMid = i === 0       ? 0 : (xOf(i - 1) + cx) / 2;
        const nextMid = i === lastIdx ? w : (cx + xOf(i + 1)) / 2;
        return (
          <Rect
            key={i}
            x={prevMid} y={0}
            width={nextMid - prevMid} height={h}
            fill="transparent"
            onPress={() => setSelectedIdx(prev => prev === i ? null : i)}
          />
        );
      })}
    </Svg>
  );
}

// ── Section header ────────────────────────────────────────────────
function SectionLabel({ icon: Icon, label, right }: { icon: any; label: string; right?: React.ReactNode }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Icon size={13} color={C.muted} />
        <Text style={{ fontSize: 11, fontFamily: "Sora-SemiBold", color: C.muted, letterSpacing: 0.8 }}>
          {label}
        </Text>
      </View>
      {right}
    </View>
  );
}

// ── Main ─────────────────────────────────────────────────────────
export default function ProgressScreen() {
  const today = todayStr(); // recomputed on every render so date resets correctly at midnight
  const { palette } = useTheme();
  const { card, cardBorder: border, text, muted, bg } = palette;

  const [period, setPeriod]                 = useState<Period>("1M");
  const [selectedEx, setSelectedEx]         = useState<any>(null);
  const [showExPicker, setShowExPicker]     = useState(false);
  const [calChartW, setCalChartW]           = useState(0);
  const [macroChartW, setMacroChartW]       = useState(0);
  const [calChartType,   setCalChartType]   = useState<"bar" | "line">("bar");
  const [weightChartType, setWeightChartType] = useState<"bar" | "line">("bar");
  const [macroChartType, setMacroChartType] = useState<"bar" | "line">("bar");
  const [weightChartW, setWeightChartW]     = useState(0);
  const [strengthChartW, setStrengthChartW] = useState(0);
  const [heatmapW, setHeatmapW]             = useState(0);
  const [photoViewerId, setPhotoViewerId] = useState<number | null>(null);
  // Photo waiting for its date (adding), or the photo whose date is being changed
  const [pendingPhoto, setPendingPhoto] = useState<{ imageData: string; date: string; fromPhoto: boolean } | null>(null);
  const [editingDateOf, setEditingDateOf] = useState<number | null>(null);
  const [compareMode, setCompareMode]       = useState(false);
  const [compareSelection, setCompareSelection] = useState<number[]>([]);
  const [shareSpec, setShareSpec]           = useState<ShareSpec | null>(null);
  const { data: me }                        = useMe();
  const units                               = useUnits();

  const qc = useQueryClient();
  const insets = useSafeAreaInsets();

  // ── Queries ──
  const { data: targets }           = useQuery<any>({ queryKey: ["/api/targets"], queryFn: () => apiRequest("GET", "/api/targets") });
  const { data: profile }           = useQuery<any>({ queryKey: ["/api/profile"], queryFn: () => apiRequest("GET", "/api/profile") });
  const { data: measurements = [] } = useQuery<any[]>({ queryKey: ["/api/measurements"], queryFn: () => apiRequest("GET", "/api/measurements") });

  /** Before/after share image for two photos (ids in any order). */
  const shareBeforeAfter = (ids: number[]) => {
    const pics = ids.map(id => progressPhotos.find((p: any) => p.id === id)).filter(Boolean)
      .sort((a: any, b: any) => a.date.localeCompare(b.date));
    if (pics.length !== 2) return;
    // Weigh-in closest to each photo, within two weeks
    const near = (iso: string) => {
      const t = new Date(iso + "T12:00:00").getTime();
      let best: any = null, bestD = 14 * 86400000;
      for (const m of measurements) {
        const d = Math.abs(new Date(m.date + "T12:00:00").getTime() - t);
        if (d <= bestD) { best = m; bestD = d; }
      }
      return best?.weightGrams ?? null;
    };
    const g0 = near(pics[0].date), g1 = near(pics[1].date);
    let weightChange: string | null = null;
    if (g0 != null && g1 != null && Math.abs(g1 - g0) >= 200) {
      const diff = units === "metric" ? (g1 - g0) / 1000 : (g1 - g0) / 453.592;
      weightChange = `${diff > 0 ? "+" : "−"}${Math.abs(diff).toFixed(1)} ${units === "metric" ? "KG" : "LBS"}`;
    }
    setShareSpec({
      kind: "transform",
      before: { img: pics[0].imageData, date: pics[0].date },
      after: { img: pics[1].imageData, date: pics[1].date },
      weightChange,
      handle: me?.username ? `@${me.username}` : me?.name ?? null,
    });
  };
  const { data: exercises = [] }    = useQuery<any[]>({ queryKey: ["/api/exercises"], queryFn: () => apiRequest("GET", "/api/exercises") });
  const { data: loggedIds = [] }    = useQuery<number[]>({ queryKey: ["/api/exercises/logged-ids"], queryFn: () => apiRequest("GET", "/api/exercises/logged-ids") });
  const { data: exHistory = [] }    = useQuery<any[]>({
    queryKey: ["/api/exercises/history", selectedEx?.id],
    queryFn:  () => apiRequest("GET", `/api/exercises/${selectedEx!.id}/history`),
    enabled:  selectedEx != null,
  });

  // Today's food log — powers the donut ring (always current)
  const { data: todayFood = [] } = useQuery<any[]>({
    queryKey: ["/api/food-log", today],
    queryFn:  () => apiRequest("GET", `/api/food-log?date=${today}`),
    staleTime: 30_000,
  });

  // Period summary — powers the bar charts (refetches when period changes)
  const { data: summary = [] } = useQuery<any[]>({
    queryKey: ["/api/food-log/summary", period],
    queryFn:  () => apiRequest("GET", `/api/food-log/summary?period=${period}`),
    staleTime: 60_000,
  });

  // Progress photos
  const { data: progressPhotos = [] } = useQuery<any[]>({
    queryKey: ["/api/progress-photos"],
    queryFn:  () => apiRequest("GET", "/api/progress-photos"),
  });
  const viewerPhoto = photoViewerId != null ? progressPhotos.find((p: any) => p.id === photoViewerId) : undefined;
  const dateEditPhoto = editingDateOf != null ? progressPhotos.find((p: any) => p.id === editingDateOf) : undefined;

  const uploadPhotoMutation = useMutation({
    mutationFn: (v: { imageData: string; date: string }) => apiRequest("POST", "/api/progress-photos", v),
    onSuccess: () => { setPendingPhoto(null); qc.invalidateQueries({ queryKey: ["/api/progress-photos"] }); },
    onError: (e: any) => Alert.alert("Upload failed", e?.message ?? "Please try again."),
  });

  const photoDateMutation = useMutation({
    mutationFn: (v: { id: number; date: string }) => apiRequest("PATCH", `/api/progress-photos/${v.id}`, { date: v.date }),
    onSuccess: () => { setEditingDateOf(null); qc.invalidateQueries({ queryKey: ["/api/progress-photos"] }); },
    onError: (e: any) => Alert.alert("Couldn't change the date", e?.message ?? "Please try again."),
  });

  const deletePhotoMutation = useMutation({
    mutationFn: (id: number) => apiRequest("DELETE", `/api/progress-photos/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/progress-photos"] }),
    onError: (e: any) => Alert.alert("Delete failed", e?.message ?? "Please try again."),
  });

  const pickProgressPhoto = useCallback(async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") {
      Alert.alert("Permission needed", "Allow photo library access to add a progress photo.");
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.6,
      base64: true,
      exif: true,
    });
    const asset = result.canceled ? null : result.assets[0];
    if (asset?.base64) {
      const mime = asset.mimeType ?? "image/jpeg";
      // Confirm the date first: an old photo shouldn't be dated today
      const taken = photoTakenDate(asset as any);
      setPendingPhoto({ imageData: `data:${mime};base64,${asset.base64}`, date: taken ?? today, fromPhoto: !!taken });
    }
  }, [today]);

  // ── Derived ──
  const calGoal     = targets?.calories ?? 2200;
  const proteinGoal = targets?.proteinG ?? 150;
  const carbsGoal   = targets?.carbsG   ?? 220;
  const fatGoal     = targets?.fatG     ?? 70;

  // Today's totals for the donut
  const todayTotals = useMemo(() =>
    todayFood.reduce(
      (a: any, e: any) => ({
        cal:     a.cal     + (e.caloriesActual ?? 0),
        protein: a.protein + (e.proteinActual  ?? 0),
        carbs:   a.carbs   + (e.carbsActual    ?? 0),
        fat:     a.fat     + (e.fatActual      ?? 0),
      }),
      { cal: 0, protein: 0, carbs: 0, fat: 0 },
    ),
  [todayFood]);

  const calPct    = calGoal > 0 ? todayTotals.cal / calGoal : 0;
  const remaining = Math.max(0, calGoal - todayTotals.cal);

  // Period-average calories — averaged only over days that actually logged
  // calories AND excluding today (incomplete day would skew the average).
  // Days with nothing logged are missed logging; a day marked "didn't eat" counts as 0.
  const loggedCalDays = summary.filter((d: any) => (d.logged ?? (d.calories ?? 0) > 0) && d.period !== today);
  const avgCal    = loggedCalDays.length > 0
    ? Math.round(loggedCalDays.reduce((s: number, d: any) => s + (d.calories ?? 0), 0) / loggedCalDays.length)
    : 0;
  const avgCalPct = calGoal > 0 ? avgCal / calGoal : 0;

  // Period-average macro distribution: each macro's share of total macro
  // calories (protein/carbs 4 kcal/g, fat 9 kcal/g). Percentages sum to 100.
  // Excludes today (incomplete day) from averages.
  const { avgPrtPct, avgCrbPct, avgFatPct, avgFatG, avgCrbG, avgPrtG, fatCal, carbCal, protCal } = useMemo(() => {
    const completed = summary.filter((d: any) => d.period !== today && (d.logged ?? ((d.fat ?? 0) + (d.carbs ?? 0) + (d.protein ?? 0)) > 0));
    if (completed.length === 0) return { avgPrtPct: 0, avgCrbPct: 0, avgFatPct: 0, avgFatG: 0, avgCrbG: 0, avgPrtG: 0, fatCal: 0, carbCal: 0, protCal: 0 };
    const n = completed.length;
    const avg = (key: string) => completed.reduce((s: number, d: any) => s + (d[key] ?? 0), 0) / n;
    const avgFatG = avg("fat");
    const avgCrbG = avg("carbs");
    const avgPrtG = avg("protein");
    const fatCal = avgFatG * 9, carbCal = avgCrbG * 4, protCal = avgPrtG * 4;
    const [fatPct, crbPct, prtPct] = sharesTo100([fatCal, carbCal, protCal]);
    return { avgFatG, avgCrbG, avgPrtG, fatCal, carbCal, protCal, avgFatPct: fatPct, avgCrbPct: crbPct, avgPrtPct: prtPct };
  }, [summary, today]);

  // Calorie bar data for chart
  // Fall back to an empty scaffold so the x-axis always renders even with no data
  const calBarData  = useMemo(() =>
    summary.length > 0
      ? summary.map((d: any) => ({ label: d.label, value: d.calories }))
      : emptyScaffold(period),
  [summary, period]);

  // Stacked macro bar data
  const macroBarData = useMemo(() =>
    summary.length > 0
      ? summary.map((d: any) => ({ label: d.label, fat: d.fat ?? 0, carbs: d.carbs ?? 0, protein: d.protein ?? 0 }))
      : emptyScaffold(period).map(d => ({ label: d.label, fat: 0, carbs: 0, protein: 0 })),
  [summary, period]);

  // Filtered measurements for weight chart
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - periodDays(period));
  const filteredMeasurements = measurements.filter((m: any) =>
    period === "All" || new Date(m.date + "T00:00:00") >= cutoff
  );
  const weightPoints = [...filteredMeasurements].reverse().map((m: any) => ({
    value: gramsToLbs(m.weightGrams),
    date: m.date as string,
  }));
  const weightData = weightPoints.map(p => p.value);
  const latestLbs  = measurements[0] ? gramsToLbs(measurements[0].weightGrams) : null;
  const weightChange = weightData.length >= 2 ? weightData[weightData.length - 1] - weightData[0] : 0;
  const weeksElapsed = filteredMeasurements.length >= 2
    ? Math.max((new Date(filteredMeasurements[0].date).getTime() - new Date(filteredMeasurements[filteredMeasurements.length - 1].date).getTime()) / (7 * 24 * 3600 * 1000), 1)
    : periodDays(period) / 7;
  const perWeek = weightData.length >= 2 ? weightChange / weeksElapsed : 0;

  // ── BMI (weight kg / height m²) — needs both a logged weight and a saved height ──
  const heightCm = profile?.heightCm as number | undefined;
  const latestWeightGrams = measurements[0]?.weightGrams as number | undefined;
  const bmi = heightCm && latestWeightGrams
    ? (latestWeightGrams / 1000) / ((heightCm / 100) ** 2)
    : null;
  const bmiCategory = bmi == null ? null
    : bmi < 18.5 ? { label: "Underweight", color: C.text2 }
    : bmi < 25   ? { label: "Normal", color: LIME }
    : bmi < 30   ? { label: "Overweight", color: C.text }
    : { label: "Obese", color: C.danger };

  // Weight data in bar-chart format (for PeriodLine, interpolated)
  const weightLineData = useMemo(() => {
    if (weightPoints.length === 0) return [] as { label: string; value: number }[];
    const byDate: Record<string, number> = {};
    for (const p of weightPoints) byDate[p.date] = p.value;
    const days = periodDays(period);
    const today2 = new Date();
    const DAY_ABBR = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
    const result: { label: string; value: number }[] = [];
    const dates: string[] = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(today2);
      d.setDate(today2.getDate() - i);
      const ds = d.toISOString().slice(0, 10);
      dates.push(ds);
      const label = days <= 7 ? DAY_ABBR[d.getDay()] : String(d.getDate());
      result.push({ label, value: byDate[ds] ?? 0 });
    }
    // Interpolate gaps
    const known = dates.map((d, i) => ({ i, v: byDate[d] ?? 0 })).filter(x => x.v > 0);
    if (known.length >= 2) {
      for (let i = 0; i < result.length; i++) {
        if (result[i].value > 0) continue;
        let prev = known.filter(k => k.i < i).pop();
        let next = known.find(k => k.i > i);
        if (prev && next) {
          const t = (i - prev.i) / (next.i - prev.i);
          result[i].value = prev.v + t * (next.v - prev.v);
        } else if (prev) result[i].value = prev.v;
        else if (next) result[i].value = next.v;
      }
    }
    return result;
  }, [weightPoints, period]);

  // Strength history filtered to selected period
  const strengthCutoff = useMemo(() => {
    if (period === "All") return "";
    const d = new Date();
    d.setDate(d.getDate() - periodDays(period));
    return d.toISOString().slice(0, 10);
  }, [period]);

  const filteredHistory = useMemo(() =>
    period === "All" ? exHistory : exHistory.filter((s: any) => s.date >= strengthCutoff),
  [exHistory, strengthCutoff, period]);

  // Exercise picker — exercises with logged data sorted to top
  const loggedIdSet = useMemo(() => new Set(loggedIds), [loggedIds]);
  const recentExercises = useMemo(() => {
    const all = exercises.slice(0, 60);
    return [...all].sort((a, b) => {
      const aHas = loggedIdSet.has(a.id) ? 0 : 1;
      const bHas = loggedIdSet.has(b.id) ? 0 : 1;
      return aHas - bHas;
    });
  }, [exercises, loggedIdSet]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: bg }} edges={["top"]}>
      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 48 }}
        showsVerticalScrollIndicator={false}
      >

        {/* ── Header ── */}
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 22, paddingTop: 4 }}>
          <Text style={{ fontSize: 28, fontFamily: "Sora-Bold", color: text, letterSpacing: -0.5 }}>
            Progress
          </Text>
          <View style={{ flexDirection: "row", gap: 6 }}>
            {PERIODS.map(p => (
              <Pressable
                key={p}
                onPress={() => setPeriod(p)}
                style={({ pressed }) => ({
                  paddingHorizontal: 10, paddingVertical: 6, borderRadius: 20,
                  backgroundColor: period === p ? C.text : C.card,
                  opacity: pressed ? 0.75 : 1,
                })}
              >
                <Text style={{ fontSize: 11, fontFamily: "Sora-SemiBold", color: period === p ? C.bg : C.muted }}>
                  {p}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        {/* ── TRAINING (follows the timeframe at the top) ── */}
        <ConsistencyDots period={period} />
        <TrainingChart period={period} />
        <MonthlyReport />
        <TrophyCaseCard />

        {/* ── NUTRITION ── */}
        <Text style={{ fontSize: 11, fontFamily: "Sora-SemiBold", color: muted, letterSpacing: 0.8, marginBottom: 10 }}>
          NUTRITION
        </Text>

        {/* Calories card */}
        <View style={{ backgroundColor: card, borderRadius: 20, padding: 16, borderWidth: 1, borderColor: border, marginBottom: 10 }}>
          {/* Header row with toggle */}
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
            <Text style={{ fontSize: 16, fontFamily: "Sora-SemiBold", color: text }}>Calories</Text>
            <View style={{ flexDirection: "row", backgroundColor: C.card, borderRadius: 10, padding: 2 }}>
              {(["bar", "line"] as const).map(t => (
                <Pressable key={t} onPress={() => setCalChartType(t)}
                  style={({ pressed }) => ({ padding: 5, borderRadius: 8, backgroundColor: calChartType === t ? C.line : "transparent", opacity: pressed ? 0.7 : 1 })}>
                  {t === "bar"
                    ? <BarChart2 size={14} color={calChartType === t ? text : C.faint} />
                    : <LineChartIcon size={14} color={calChartType === t ? text : C.faint} />}
                </Pressable>
              ))}
            </View>
          </View>

          <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
            {/* Left: donut — avg calories for the selected period */}
            <View style={{ alignItems: "center", width: 80 }}>
              <View style={{ width: 80, height: 80, alignItems: "center", justifyContent: "center" }}>
                <Donut pct={avgCalPct} size={80} strokeWidth={7}
                  trackColor={inkA(0.08)} fillColor={avgCalPct > 1 ? C.danger : LIME} />
                <View style={{ position: "absolute", alignItems: "center" }}>
                  <Text style={{ ...(DOT as any), fontSize: 18, color: text, lineHeight: 20 }}>
                    {avgCal.toLocaleString()}
                  </Text>
                  <Text style={{ fontSize: 9, fontFamily: "Sora-SemiBold", color: avgCalPct > 1 ? C.danger : LIME, letterSpacing: 0.5 }}>
                    {avgCalPct > 1 ? "Over" : "avg"}
                  </Text>
                </View>
              </View>
            </View>

            {/* Right: bar or line chart */}
            <View style={{ flex: 1 }} onLayout={e => setCalChartW(Math.floor(e.nativeEvent.layout.width))}>
              {calChartType === "bar" ? (
                <PeriodBars data={calBarData} maxVal={calGoal} barColor={LIME}
                  w={calChartW} h={110} showAxis goalLine={calGoal} />
              ) : (
                <PeriodLine data={calBarData} maxVal={calGoal} color={LIME}
                  w={calChartW} h={110} goalLine={calGoal} />
              )}
            </View>
          </View>

          {/* Bottom row */}
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: border }}>
            <Text style={{ fontSize: 11, fontFamily: "Sora-SemiBold", color: text }}>
              <Text style={{ ...(DOT as any), fontSize: 14 }}>{avgCal.toLocaleString()}</Text>
              {" "}avg kcal / day
            </Text>
            <Text style={{ fontSize: 11, fontFamily: "Sora", color: muted }}>
              target {calGoal.toLocaleString()}
            </Text>
          </View>
        </View>

        {/* ── Body Weight card — mirrors calories layout ── */}
        <View style={{ backgroundColor: card, borderRadius: 20, padding: 16, borderWidth: 1, borderColor: border, marginBottom: 10 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Scale size={16} color={C.text} />
              <Text style={{ fontSize: 16, fontFamily: "Sora-SemiBold", color: text }}>Body Weight</Text>
              {bmi != null && bmiCategory && (
                <View style={{
                  flexDirection: "row", alignItems: "center", gap: 4,
                  paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10,
                  backgroundColor: bmiCategory.color + "22",
                }}>
                  <Text style={{ fontSize: 10, fontFamily: "Sora-SemiBold", color: bmiCategory.color }}>
                    BMI {bmi.toFixed(1)}
                  </Text>
                  <Text style={{ fontSize: 9, fontFamily: "Sora", color: muted }}>
                    {bmiCategory.label}
                  </Text>
                </View>
              )}
            </View>
            <View style={{ flexDirection: "row", backgroundColor: C.card, borderRadius: 10, padding: 2 }}>
              {(["bar", "line"] as const).map(t => (
                <Pressable key={t} onPress={() => setWeightChartType(t)}
                  style={({ pressed }) => ({ padding: 5, borderRadius: 8, backgroundColor: weightChartType === t ? C.line : "transparent", opacity: pressed ? 0.7 : 1 })}>
                  {t === "bar"
                    ? <BarChart2 size={14} color={weightChartType === t ? text : C.faint} />
                    : <LineChartIcon size={14} color={weightChartType === t ? text : C.faint} />}
                </Pressable>
              ))}
            </View>
          </View>

          {bmi == null && latestWeightGrams != null && (
            <Text style={{ fontSize: 11, fontFamily: "Sora", color: muted, marginBottom: 14 }}>
              Add your height in Settings to see your BMI
            </Text>
          )}

          {weightData.length >= 1 ? (
            <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
              {/* Left: current weight + stats */}
              <View style={{ width: 80, alignItems: "center" }}>
                <Text style={{ ...(DOT as any), fontSize: 22, color: text, lineHeight: 26 }}>
                  {latestLbs ?? "—"}
                </Text>
                <Text style={{ fontSize: 9, fontFamily: "Sora-SemiBold", color: C.text, letterSpacing: 0.5, marginBottom: 8 }}>lbs</Text>
                <View style={{ alignItems: "center", gap: 2 }}>
                  <Text style={{ fontSize: 10, fontFamily: "Sora-SemiBold", color: weightChange < 0 ? LIME : weightChange > 0 ? C.danger : muted }}>
                    {weightChange > 0 ? "+" : weightChange < 0 ? "" : ""}{weightChange.toFixed(1)} lbs
                  </Text>
                  <Text style={{ fontSize: 9, fontFamily: "Sora", color: muted }}>change</Text>
                </View>
                <View style={{ alignItems: "center", gap: 2, marginTop: 4 }}>
                  <Text style={{ fontSize: 10, fontFamily: "Sora-SemiBold", color: perWeek < 0 ? LIME : perWeek > 0 ? C.danger : muted }}>
                    {perWeek > 0 ? "+" : perWeek < 0 ? "" : ""}{perWeek.toFixed(1)}/wk
                  </Text>
                  <Text style={{ fontSize: 9, fontFamily: "Sora", color: muted }}>lbs/week</Text>
                </View>
              </View>

              {/* Right: bar or line chart with y-axis and x-axis */}
              <View style={{ flex: 1 }} onLayout={e => setWeightChartW(Math.floor(e.nativeEvent.layout.width))}>
                {weightLineData.length >= 2 && weightLineData.some(d => d.value > 0) ? (() => {
                  const vals = weightLineData.filter(d => d.value > 0).map(d => d.value);
                  const wMin = Math.floor(Math.min(...vals) - 2);
                  const wMax = Math.ceil(Math.max(...vals) + 2);
                  return weightChartType === "bar" ? (
                    <PeriodBars data={weightLineData} maxVal={wMax} minVal={wMin} barColor={C.text} w={weightChartW} h={110} showAxis />
                  ) : (
                    <PeriodLine data={weightLineData} maxVal={wMax} minVal={wMin} color={C.text} w={weightChartW} h={110} />
                  );
                })() : (
                  <View style={{ height: 110, alignItems: "center", justifyContent: "center" }}>
                    <Text style={{ fontSize: 11, fontFamily: "Sora", color: muted }}>Log 2+ entries to see trend</Text>
                  </View>
                )}
              </View>
            </View>
          ) : (
            <View style={{ alignItems: "center", paddingVertical: 24, gap: 8 }}>
              <Scale size={28} color={muted} strokeWidth={1.5} />
              <Text style={{ fontSize: 13, fontFamily: "Sora-Medium", color: muted, textAlign: "center" }}>
                Log weight entries to see your trend
              </Text>
              <Text style={{ fontSize: 11, fontFamily: "Sora", color: muted }}>Settings → Log Weight</Text>
            </View>
          )}
        </View>

        {/* Macronutrients card */}
        <View style={{ backgroundColor: card, borderRadius: 20, padding: 16, borderWidth: 1, borderColor: border, marginBottom: 10 }}>
          {/* Header row with toggle */}
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
            <Text style={{ fontSize: 16, fontFamily: "Sora-SemiBold", color: text }}>Macronutrients</Text>
            <View style={{ flexDirection: "row", backgroundColor: C.card, borderRadius: 10, padding: 2 }}>
              {(["bar", "line"] as const).map(t => (
                <Pressable key={t} onPress={() => setMacroChartType(t)}
                  style={({ pressed }) => ({ padding: 5, borderRadius: 8, backgroundColor: macroChartType === t ? C.line : "transparent", opacity: pressed ? 0.7 : 1 })}>
                  {t === "bar"
                    ? <BarChart2 size={14} color={macroChartType === t ? text : C.faint} />
                    : <LineChartIcon size={14} color={macroChartType === t ? text : C.faint} />}
                </Pressable>
              ))}
            </View>
          </View>

          {/* Top row: donut left, chart right */}
          <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
            <View style={{ width: 90, height: 90, alignItems: "center", justifyContent: "center" }}>
              <MacroDonut fat={fatCal} carbs={carbCal} protein={protCal} size={90} strokeWidth={8} />
            </View>
            <View style={{ flex: 1 }} onLayout={e => setMacroChartW(Math.floor(e.nativeEvent.layout.width))}>
              {macroChartType === "bar" ? (
                <StackedBars data={macroBarData} w={macroChartW} h={90} />
              ) : (
                <MacroLine data={macroBarData} w={macroChartW} h={90} />
              )}
            </View>
          </View>

          {/* AVG vs Goal — one row per macro, all inline */}
          {(() => {
            const gPrt = proteinGoal * 4, gCrb = carbsGoal * 4, gFat = fatGoal * 9;
            const gTot = gPrt + gCrb + gFat;
            const [tFatPct, tCrbPct, tPrtPct] = gTot > 0 ? sharesTo100([gFat, gCrb, gPrt]) : [0, 0, 0];
            return (
              <View style={{ marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: border, gap: 6 }}>
                {[
                  { label: "Protein", avgG: Math.round(avgPrtG), goalG: Math.round(proteinGoal), avgPct: avgPrtPct, goalPct: tPrtPct, color: LIME },
                  { label: "Carbs",   avgG: Math.round(avgCrbG), goalG: Math.round(carbsGoal),   avgPct: avgCrbPct, goalPct: tCrbPct, color: BLUE },
                  { label: "Fat",     avgG: Math.round(avgFatG), goalG: Math.round(fatGoal),     avgPct: avgFatPct, goalPct: tFatPct, color: PURPLE },
                ].map(m => {
                  const gDiff = m.avgG - m.goalG;
                  const pDiff = m.avgPct - m.goalPct;
                  return (
                    <View key={m.label} style={{ flexDirection: "row", alignItems: "center" }}>
                      <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: m.color, marginRight: 6 }} />
                      <Text style={{ fontSize: 11, fontFamily: "Sora-Medium", color: text, width: 50 }}>{m.label}</Text>
                      <Text style={{ fontSize: 11, fontFamily: "Sora-SemiBold", color: m.color, width: 36 }}>{m.avgG}g</Text>
                      <Text style={{ fontSize: 10, fontFamily: "Sora", color: muted, width: 36 }}>/{m.goalG}g</Text>
                      {m.avgG > 0 && (
                        <Text style={{ fontSize: 9, fontFamily: "Sora-SemiBold", color: gDiff >= 0 ? LIME : C.danger, width: 32 }}>
                          {gDiff >= 0 ? "+" : ""}{gDiff}g
                        </Text>
                      )}
                      <Text style={{ fontSize: 10, fontFamily: "Sora-SemiBold", color: m.color, width: 26 }}>{m.avgPct}%</Text>
                      <Text style={{ fontSize: 9, fontFamily: "Sora", color: muted, width: 24 }}>/{m.goalPct}%</Text>
                      {m.avgG > 0 && (
                        <View style={{ backgroundColor: (pDiff >= 0 ? LIME : C.danger) + "22", borderRadius: 8, paddingHorizontal: 4, paddingVertical: 1 }}>
                          <Text style={{ fontSize: 8, fontFamily: "Sora-SemiBold", color: pDiff >= 0 ? LIME : C.danger }}>
                            {pDiff >= 0 ? "+" : ""}{pDiff}%
                          </Text>
                        </View>
                      )}
                    </View>
                  );
                })}
              </View>
            );
          })()}
        </View>

        {/* Body weight card is now above macros, right after calories */}

        {/* ── MUSCLE HEATMAP ── */}
        <View style={{ height: 22 }} />
        <SectionLabel icon={Flame} label="MUSCLE HEATMAP" />
        <View
          style={{ backgroundColor: card, borderRadius: 20, padding: 16, borderWidth: 1, borderColor: border }}
          onLayout={e => setHeatmapW(e.nativeEvent.layout.width)}
        >
          {heatmapW > 0 && <MuscleHeatmap width={heatmapW - 32} />}
        </View>
        <View style={{ height: 22 }} />

        {/* ── STRENGTH ── */}
        <SectionLabel
          icon={Dumbbell}
          label="STRENGTH"
          right={
            <Pressable
              onPress={() => setShowExPicker(true)}
              style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 4, opacity: pressed ? 0.7 : 1 })}
            >
              <Text style={{ fontSize: 12, fontFamily: "Sora-SemiBold", color: text }}>
                {selectedEx?.name ?? "Pick exercise"}
              </Text>
              <ChevronDown size={14} color={text} />
            </Pressable>
          }
        />
        <View style={{ backgroundColor: card, borderRadius: 20, padding: 16, borderWidth: 1, borderColor: border }}>
          {selectedEx == null ? (
            <View style={{ alignItems: "center", paddingVertical: 40, gap: 10 }}>
              <Dumbbell size={32} color={muted} strokeWidth={1.5} />
              <Text style={{ fontSize: 14, fontFamily: "Sora-Medium", color: muted, textAlign: "center" }}>
                Select an exercise above to view progress
              </Text>
            </View>
          ) : filteredHistory.length === 0 ? (
            <View style={{ alignItems: "center", paddingVertical: 40, gap: 10 }}>
              <Dumbbell size={32} color={muted} strokeWidth={1.5} />
              <Text style={{ fontSize: 14, fontFamily: "Sora-Medium", color: muted, textAlign: "center" }}>
                No sessions in this period{"\n"}for {selectedEx.name}
              </Text>
            </View>
          ) : (() => {
            // Bodyweight exercises have weight=0 — show reps instead of lbs
            const isBodyweight = filteredHistory.every((s: any) => s.maxWeightGrams === 0);
            const last  = filteredHistory[filteredHistory.length - 1];
            const first = filteredHistory[0];

            // Chart values: lbs for weighted, total reps for bodyweight
            const chartData = isBodyweight
              ? filteredHistory.map((s: any) => s.totalReps)
              : filteredHistory.map((s: any) => gramsToLbs(s.maxWeightGrams));

            // ALL-TIME PR comes from the unfiltered history so it's always correct
            const allTimePR = isBodyweight ? 0 : Math.max(...exHistory.map((s: any) => s.maxWeightGrams));
            const change = isBodyweight
              ? last.totalReps - first.totalReps
              : Math.round((gramsToLbs(last.maxWeightGrams) - gramsToLbs(first.maxWeightGrams)) * 10) / 10;

            return (
              <>
                {/* Stats row */}
                <View style={{ flexDirection: "row", gap: 24, marginBottom: 14 }}>
                  {isBodyweight ? (
                    <View>
                      <Text style={{ fontSize: 10, fontFamily: "Sora-SemiBold", color: muted, letterSpacing: 0.6 }}>LAST SESSION</Text>
                      <Text style={{ ...(DOT as any), fontSize: 28, color: text, marginTop: 2 }}>{last.totalReps}</Text>
                      <Text style={{ fontSize: 11, fontFamily: "Sora", color: muted }}>reps</Text>
                    </View>
                  ) : (
                    <>
                      <View>
                        <Text style={{ fontSize: 10, fontFamily: "Sora-SemiBold", color: muted, letterSpacing: 0.6 }}>CURRENT MAX</Text>
                        <Text style={{ ...(DOT as any), fontSize: 28, color: text, marginTop: 2 }}>{gramsToLbs(last.maxWeightGrams)}</Text>
                        <Text style={{ fontSize: 11, fontFamily: "Sora", color: muted }}>lbs</Text>
                      </View>
                      <View>
                        <Text style={{ fontSize: 10, fontFamily: "Sora-SemiBold", color: muted, letterSpacing: 0.6 }}>ALL-TIME PR</Text>
                        <Text style={{ ...(DOT as any), fontSize: 28, color: LIME, marginTop: 2 }}>{gramsToLbs(allTimePR)}</Text>
                        <Text style={{ fontSize: 11, fontFamily: "Sora", color: muted }}>lbs</Text>
                      </View>
                    </>
                  )}
                  {filteredHistory.length >= 2 && (
                    <View>
                      <Text style={{ fontSize: 10, fontFamily: "Sora-SemiBold", color: muted, letterSpacing: 0.6 }}>CHANGE</Text>
                      <Text style={{ ...(DOT as any), fontSize: 28, color: change >= 0 ? LIME : C.danger, marginTop: 2 }}>
                        {change >= 0 ? "+" : ""}{isBodyweight ? change : change.toFixed(1)}
                      </Text>
                      <Text style={{ fontSize: 11, fontFamily: "Sora", color: muted }}>{isBodyweight ? "reps" : "lbs"}</Text>
                    </View>
                  )}
                </View>

                {/* Chart */}
                <View onLayout={e => setStrengthChartW(Math.floor(e.nativeEvent.layout.width))}>
                  <StrengthLine
                    data={chartData}
                    dates={filteredHistory.map((s: any) => s.date)}
                    isBodyweight={isBodyweight}
                    color={LIME}
                    w={strengthChartW}
                    h={130}
                  />
                </View>

                {/* Date labels + session count */}
                <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 6 }}>
                  <Text style={{ fontSize: 10, fontFamily: "Sora", color: muted }}>{first.date}</Text>
                  <Text style={{ fontSize: 10, fontFamily: "Sora", color: muted }}>
                    {filteredHistory.length} session{filteredHistory.length !== 1 ? "s" : ""}
                  </Text>
                  <Text style={{ fontSize: 10, fontFamily: "Sora", color: muted }}>{last.date}</Text>
                </View>
              </>
            );
          })()}
        </View>

        {/* ── PROGRESS PHOTOS ── */}
        <View style={{ marginTop: 22 }}>
          <SectionLabel
            icon={Camera}
            label="PROGRESS PHOTOS"
            right={
              progressPhotos.length >= 2 ? (
                <View style={{ flexDirection: "row", gap: 16 }}>
                <Pressable
                  onPress={() => {
                    const sorted = [...progressPhotos].sort((a: any, b: any) => a.date.localeCompare(b.date));
                    shareBeforeAfter([sorted[0].id, sorted[sorted.length - 1].id]);
                  }}
                  style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 4, opacity: pressed ? 0.7 : 1 })}
                >
                  <Share2 size={14} color={text} />
                  <Text style={{ fontSize: 12, fontFamily: "Sora-SemiBold", color: text }}>Before & after</Text>
                </Pressable>
                <Pressable
                  onPress={() => { setCompareMode(m => !m); setCompareSelection([]); }}
                  style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 4, opacity: pressed ? 0.7 : 1 })}
                >
                  <Columns2 size={14} color={compareMode ? LIME : text} />
                  <Text style={{ fontSize: 12, fontFamily: "Sora-SemiBold", color: compareMode ? LIME : text }}>
                    Compare
                  </Text>
                </Pressable>
                </View>
              ) : undefined
            }
          />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
            <Pressable
              onPress={pickProgressPhoto}
              style={({ pressed }) => ({
                width: 100, height: 130, borderRadius: 14, borderWidth: 1, borderColor: border,
                borderStyle: "dashed", alignItems: "center", justifyContent: "center",
                backgroundColor: card, opacity: pressed ? 0.7 : 1,
              })}
            >
              <Plus size={24} color={muted} />
              <Text style={{ fontSize: 11, fontFamily: "Sora-SemiBold", color: muted, marginTop: 6 }}>Add Photo</Text>
            </Pressable>

            {progressPhotos.map((p: any, i: number) => {
              const isSelected = compareSelection.includes(p.id);
              return (
                <Pressable
                  key={p.id}
                  onPress={() => {
                    if (compareMode) {
                      setCompareSelection(sel => {
                        if (sel.includes(p.id)) return sel.filter(id => id !== p.id);
                        if (sel.length >= 2) return [sel[1], p.id];
                        return [...sel, p.id];
                      });
                    } else {
                      setPhotoViewerId(p.id);
                    }
                  }}
                  style={({ pressed }) => ({ width: 100, opacity: pressed ? 0.7 : 1 })}
                >
                  <View style={{
                    width: 100, height: 130, borderRadius: 14, overflow: "hidden",
                    borderWidth: isSelected ? 2 : 1, borderColor: isSelected ? LIME : border,
                  }}>
                    <Image source={{ uri: p.imageData }} style={{ width: "100%", height: "100%" }} resizeMode="cover" />
                  </View>
                  <Text style={{ fontSize: 10, fontFamily: "Sora", color: muted, marginTop: 4, textAlign: "center" }}>
                    {fmtPhotoDate(p.date)}
                  </Text>
                </Pressable>
              );
            })}

            {progressPhotos.length === 0 && (
              <View style={{ width: 220, height: 130, alignItems: "center", justifyContent: "center" }}>
                <Text style={{ fontSize: 12, fontFamily: "Sora", color: muted, textAlign: "center" }}>
                  Add photos to track your{"\n"}visual progress over time
                </Text>
              </View>
            )}
          </ScrollView>
        </View>

      </ScrollView>

      {/* ── Exercise picker modal ── */}
      <Modal visible={showExPicker} animationType="slide" presentationStyle="pageSheet">
        <View style={{ flex: 1, backgroundColor: bg }}>
          <View style={{ padding: 16, flexDirection: "row", justifyContent: "space-between", alignItems: "center", borderBottomWidth: 1, borderBottomColor: border }}>
            <Text style={{ fontFamily: "Sora-Bold", fontSize: 18, color: text }}>Pick Exercise</Text>
            <Pressable onPress={() => setShowExPicker(false)}>
              <X size={22} color={text} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ padding: 16 }}>
            {loggedIds.length > 0 && (
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 10, color: LIME, letterSpacing: 0.8, marginBottom: 8 }}>
                WITH DATA
              </Text>
            )}
            {recentExercises.map((ex: any, i: number) => {
              const hasData = loggedIdSet.has(ex.id);
              // Insert "ALL EXERCISES" divider when transitioning from data → no-data
              const prevHasData = i > 0 ? loggedIdSet.has(recentExercises[i - 1].id) : true;
              const showDivider = !hasData && prevHasData && loggedIds.length > 0;
              return (
                <View key={ex.id}>
                  {showDivider && (
                    <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 10, color: muted, letterSpacing: 0.8, marginBottom: 8, marginTop: 8 }}>
                      ALL EXERCISES
                    </Text>
                  )}
                  <Pressable
                    onPress={() => { setSelectedEx(ex); setShowExPicker(false); }}
                    style={({ pressed }) => ({
                      backgroundColor: card, borderRadius: 14, padding: 14,
                      borderWidth: 1,
                      borderColor: hasData ? LIME : border,
                      marginBottom: 8,
                      opacity: pressed ? 0.7 : 1,
                    })}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontFamily: "Sora-Medium", fontSize: 14, color: text }}>{ex.name}</Text>
                        {ex.primaryMuscle && (
                          <Text style={{ fontFamily: "Sora", fontSize: 11, color: muted, marginTop: 2 }}>
                            {ex.primaryMuscle}
                          </Text>
                        )}
                      </View>
                      {hasData && (
                        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: LIME, marginLeft: 10 }} />
                      )}
                    </View>
                  </Pressable>
                </View>
              );
            })}
            {recentExercises.length === 0 && (
              <Text style={{ fontFamily: "Sora", fontSize: 13, color: muted, textAlign: "center", paddingVertical: 40 }}>
                No exercises found
              </Text>
            )}
          </ScrollView>
        </View>
      </Modal>

      {/* ── Photo date: confirm when adding, or change later ── */}
      <PhotoDateSheet
        visible={!!pendingPhoto}
        mode="add"
        image={pendingPhoto?.imageData ?? null}
        initialDate={pendingPhoto?.date ?? today}
        fromPhoto={pendingPhoto?.fromPhoto}
        saving={uploadPhotoMutation.isPending}
        onSave={date => pendingPhoto && uploadPhotoMutation.mutate({ imageData: pendingPhoto.imageData, date })}
        onCancel={() => setPendingPhoto(null)}
      />

      {/* ── Photo viewer modal ── */}
      <Modal visible={viewerPhoto != null} animationType="fade" transparent onRequestClose={() => setPhotoViewerId(null)}>
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.92)" }}>
          {/* SafeAreaView gets no inset inside a Modal: pad by the app's insets (plus room for the browser bar on web) */}
          <View style={{ flex: 1, paddingTop: insets.top + (Platform.OS === "web" ? 8 : 0), paddingBottom: insets.bottom }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 16 }}>
              <Pressable onPress={() => viewerPhoto && setEditingDateOf(viewerPhoto.id)} accessibilityLabel="Change photo date"
                style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 7, paddingHorizontal: 12, borderRadius: 999, backgroundColor: "rgba(255,255,255,0.12)", opacity: pressed ? 0.7 : 1 })}>
                <CalendarDays size={15} color="#ffffff" />
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: "#ffffff" }}>
                  {viewerPhoto ? fmtPhotoDate(viewerPhoto.date) : ""}
                </Text>
                <Text style={{ fontFamily: "Sora-Medium", fontSize: 12, color: "rgba(255,255,255,0.6)" }}>Change</Text>
              </Pressable>
              <Pressable onPress={() => setPhotoViewerId(null)}>
                <X size={24} color="#ffffff" />
              </Pressable>
            </View>
            {viewerPhoto && (
              <Image
                source={{ uri: viewerPhoto.imageData }}
                style={{ flex: 1, width: "100%" }}
                resizeMode="contain"
              />
            )}
            <Pressable
              onPress={() => {
                const photo = viewerPhoto;
                if (!photo) return;
                Alert.alert("Delete photo?", "This can't be undone.", [
                  { text: "Cancel", style: "cancel" },
                  { text: "Delete", style: "destructive", onPress: () => {
                    deletePhotoMutation.mutate(photo.id);
                    setPhotoViewerId(null);
                  }},
                ]);
              }}
              style={({ pressed }) => ({
                margin: 16, backgroundColor: "rgba(255,255,255,0.1)", borderRadius: 14,
                paddingVertical: 14, alignItems: "center", opacity: pressed ? 0.7 : 1,
              })}
            >
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: "#ff6b6b" }}>Delete Photo</Text>
            </Pressable>
          </View>
          {/* Inside the viewer so it opens on top of it */}
          <PhotoDateSheet
            visible={dateEditPhoto != null}
            mode="edit"
            image={dateEditPhoto?.imageData ?? null}
            initialDate={dateEditPhoto?.date ?? today}
            saving={photoDateMutation.isPending}
            onSave={date => dateEditPhoto && photoDateMutation.mutate({ id: dateEditPhoto.id, date })}
            onCancel={() => setEditingDateOf(null)}
          />
        </View>
      </Modal>

      {/* ── Compare modal ── */}
      <Modal visible={compareSelection.length === 2} animationType="slide" transparent onRequestClose={() => setCompareSelection([])}>
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.92)" }}>
          <View style={{ flex: 1, paddingTop: insets.top + (Platform.OS === "web" ? 8 : 0), paddingBottom: insets.bottom }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 16 }}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: "#ffffff" }}>Compare</Text>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 18 }}>
                <Pressable onPress={() => { const ids = compareSelection; setCompareSelection([]); setCompareMode(false); shareBeforeAfter(ids); }}
                  style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 6, height: 34, paddingHorizontal: 14, borderRadius: 17, backgroundColor: "#ffffff", opacity: pressed ? 0.7 : 1 })}>
                  <Share2 size={15} color="#0A0A0A" />
                  <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: "#0A0A0A" }}>Share</Text>
                </Pressable>
                <Pressable onPress={() => { setCompareSelection([]); setCompareMode(false); }}>
                  <X size={24} color="#ffffff" />
                </Pressable>
              </View>
            </View>
            <View style={{ flex: 1, flexDirection: "row", gap: 4 }}>
              {compareSelection.map(id => {
                const photo = progressPhotos.find((p: any) => p.id === id);
                if (!photo) return null;
                return (
                  <View key={id} style={{ flex: 1 }}>
                    <Image source={{ uri: photo.imageData }} style={{ flex: 1, width: "100%" }} resizeMode="cover" />
                    <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: "#ffffff", textAlign: "center", paddingVertical: 8 }}>
                      {fmtPhotoDate(photo.date)}
                    </Text>
                  </View>
                );
              })}
            </View>
          </View>
        </View>
      </Modal>
      <ShareSheet spec={shareSpec} onClose={() => setShareSpec(null)} title="Share your progress" />
    </SafeAreaView>
  );
}
