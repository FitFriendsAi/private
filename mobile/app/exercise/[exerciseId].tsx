import React, { useState, useMemo, useRef, useEffect, useCallback } from "react";
import {
  View, Text, ScrollView, Pressable, ActivityIndicator,
  Dimensions, Image, Animated, Easing,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { SafeAreaView } from "react-native-safe-area-context";
import Svg, { Polyline } from "react-native-svg";
import { ChevronLeft, Dumbbell, TrendingUp, ListOrdered } from "lucide-react-native";
import { apiRequest } from "@/lib/api";
import { gramsToLbs } from "@/lib/utils";
import { C, inkA } from "@/lib/theme";
import { MoveSetsSheet } from "@/components/workout/MoveSetsSheet";

// Animated SVG polyline for the glow line
const AnimatedPolyline = Animated.createAnimatedComponent(Polyline);

// ── Theme ──────────────────────────────────────────────────────────────────────
const LIME  = C.text;
const DARK  = C.card;
const CARD  = C.card;
const MUTED = C.muted;

// ── Metric definitions ─────────────────────────────────────────────────────────
type Metric = "heaviest" | "e1rm" | "bestSetVol" | "sessionVol" | "totalReps";

const METRICS: { key: Metric; label: string; short: string }[] = [
  { key: "heaviest",    label: "Heaviest Weight",   short: "Heaviest" },
  { key: "e1rm",        label: "Est. 1-Rep Max",    short: "1RM" },
  { key: "bestSetVol",  label: "Best Set Volume",   short: "Best Set" },
  { key: "sessionVol",  label: "Session Volume",    short: "Volume" },
  { key: "totalReps",   label: "Total Reps",        short: "Reps" },
];

// ── Helpers ────────────────────────────────────────────────────────────────────
function gToLbs(g: number) { return Math.round(gramsToLbs(g) * 10) / 10; }

function getMetricValue(row: any, metric: Metric): number {
  switch (metric) {
    case "heaviest":   return gToLbs(row.maxWeightGrams);
    case "e1rm":       return gToLbs(row.e1rmGrams);
    case "bestSetVol": return gToLbs(row.bestSetVolume);
    case "sessionVol": return gToLbs(row.sessionVolume);
    case "totalReps":  return row.totalReps;
  }
}

function formatMetricValue(val: number, metric: Metric): string {
  if (metric === "totalReps") return `${val} reps`;
  if (metric === "bestSetVol" || metric === "sessionVol") return `${val.toLocaleString()} lbs`;
  return `${val} lbs`;
}

function muscleColor(_muscle: string): string {
  return LIME;
}

// ── Bar chart with animated glow line ─────────────────────────────────────────
const CHART_H = 160;

function BarChart({
  data, metric, width,
}: { data: any[]; metric: Metric; width: number }) {
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const lineAnim = useRef(new Animated.Value(0)).current;

  const values  = data.map(d => getMetricValue(d, metric));
  const maxVal  = Math.max(...values, 0.001);
  const minVal  = Math.min(...values);
  const spread  = maxVal - minVal;
  const axisMax = maxVal + Math.max(spread * 0.08, 1);
  const axisMin = Math.max(0, minVal - Math.max(spread * 0.08, 1));
  const axisRange = Math.max(axisMax - axisMin, 0.001);

  const Y_AXIS_W = 40;
  const chartW  = width - Y_AXIS_W - 8;
  // Fit all bars without scrolling — bar width shrinks for large datasets
  const BAR_GAP_PX = data.length > 30 ? 1 : data.length > 15 ? 2 : 3;
  const barW    = Math.max(2, Math.floor((chartW - BAR_GAP_PX * (data.length - 1)) / data.length));

  // SVG polyline: connect top-center of each bar
  const { pts, pathLength } = useMemo(() => {
    if (data.length < 2) return { pts: "", pathLength: 0 };
    const coords = data.map((_, i) => {
      const v    = values[i];
      const barH = v === 0 ? 3 : Math.max(((v - axisMin) / axisRange) * CHART_H, 4);
      const x    = i * (barW + BAR_GAP_PX) + barW / 2;
      const y    = CHART_H - barH;
      return { x, y };
    });
    const ptsStr = coords.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
    let len = 0;
    for (let i = 1; i < coords.length; i++) {
      const dx = coords[i].x - coords[i - 1].x;
      const dy = coords[i].y - coords[i - 1].y;
      len += Math.sqrt(dx * dx + dy * dy);
    }
    return { pts: ptsStr, pathLength: Math.ceil(len) + 10 };
  }, [values.join(","), barW, axisMin, axisRange, BAR_GAP_PX]);

  // Re-animate whenever the displayed metric changes
  useEffect(() => {
    if (pathLength > 0) {
      lineAnim.setValue(0);
      Animated.timing(lineAnim, {
        toValue:        1,
        duration:       1300,
        useNativeDriver: false,
        easing:         Easing.out(Easing.cubic),
        delay:          80,
      }).start();
    }
  }, [pathLength, metric]);

  const animDashOffset = (lineAnim as any).interpolate({
    inputRange:  [0, 1],
    outputRange: [pathLength, 0],
  });

  const formatAxis = (v: number) =>
    metric === "totalReps"
      ? Math.round(v).toString()
      : v >= 1000 ? `${(v / 1000).toFixed(1)}k` : Math.round(v).toString();

  const selVal  = selectedIdx !== null ? values[selectedIdx] : null;
  const selDate = selectedIdx !== null ? data[selectedIdx].date : null;

  return (
    <View style={{ width, marginBottom: 8 }}>
      {/* Tooltip */}
      <View style={{ height: 36, alignItems: "center", justifyContent: "center" }}>
        {selVal !== null && (
          <View style={{
            backgroundColor: CARD, borderRadius: 8, paddingHorizontal: 12,
            paddingVertical: 6, borderWidth: 1, borderColor: LIME + "40",
          }}>
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: LIME }}>
              {formatMetricValue(selVal, metric)}
              <Text style={{ color: MUTED, fontFamily: "Sora", fontSize: 11 }}>
                {"  "}{selDate}
              </Text>
            </Text>
          </View>
        )}
      </View>

      {/* Chart area */}
      <View style={{ flexDirection: "row" }}>
        {/* Y-axis labels */}
        <View style={{ width: Y_AXIS_W, height: CHART_H, justifyContent: "space-between", paddingBottom: 2 }}>
          {[axisMax, axisMin + axisRange / 2, axisMin].map((v, i) => (
            <Text key={i} style={{
              fontFamily: "Sora", fontSize: 10, color: MUTED,
              textAlign: "right", paddingRight: 6,
            }}>{formatAxis(v)}</Text>
          ))}
        </View>

        {/* Bars + SVG glow overlay (no ScrollView so glow line spans all bars) */}
        <View style={{ width: chartW, height: CHART_H }}>
          {/* Bars */}
          <View style={{ flexDirection: "row", alignItems: "flex-end", height: CHART_H, position: "absolute", left: 0, top: 0 }}>
            {data.map((row, i) => {
              const v       = values[i];
              const barH    = v === 0 ? 3 : Math.max(((v - axisMin) / axisRange) * CHART_H, 4);
              const isSel   = selectedIdx === i;
              return (
                <Pressable
                  key={i}
                  onPress={() => setSelectedIdx(isSel ? null : i)}
                  style={{
                    width: barW, marginRight: BAR_GAP_PX,
                    height: CHART_H, justifyContent: "flex-end",
                  }}
                >
                  <View style={{
                    width: barW, height: barH,
                    borderRadius: 3,
                    backgroundColor: isSel ? LIME : LIME + "55",
                  }} />
                </Pressable>
              );
            })}
          </View>

          {/* SVG glow line — 4 layers for neon bloom, drawn left → right */}
          {pathLength > 0 && (
            <Svg
              width={chartW} height={CHART_H}
              style={{ position: "absolute", left: 0, top: 0 }}
              pointerEvents="none"
            >
              {/* Outer haze */}
              <AnimatedPolyline
                points={pts} fill="none"
                stroke={LIME + "18"} strokeWidth={18}
                strokeLinecap="round" strokeLinejoin="round"
                strokeDasharray={pathLength}
                strokeDashoffset={animDashOffset}
              />
              {/* Mid bloom */}
              <AnimatedPolyline
                points={pts} fill="none"
                stroke={LIME + "40"} strokeWidth={9}
                strokeLinecap="round" strokeLinejoin="round"
                strokeDasharray={pathLength}
                strokeDashoffset={animDashOffset}
              />
              {/* Inner glow */}
              <AnimatedPolyline
                points={pts} fill="none"
                stroke={LIME + "99"} strokeWidth={3.5}
                strokeLinecap="round" strokeLinejoin="round"
                strokeDasharray={pathLength}
                strokeDashoffset={animDashOffset}
              />
              {/* Sharp core */}
              <AnimatedPolyline
                points={pts} fill="none"
                stroke={LIME} strokeWidth={1.5}
                strokeLinecap="round" strokeLinejoin="round"
                strokeDasharray={pathLength}
                strokeDashoffset={animDashOffset}
              />
            </Svg>
          )}
        </View>
      </View>

      {/* X-axis labels — first / middle / last */}
      {data.length > 0 && (
        <View style={{ flexDirection: "row", marginLeft: Y_AXIS_W, marginTop: 4 }}>
          <Text style={{ fontFamily: "Sora", fontSize: 10, color: MUTED, flex: 1 }}>
            {data[0].date.slice(5)}
          </Text>
          {data.length > 2 && (
            <Text style={{ fontFamily: "Sora", fontSize: 10, color: MUTED, textAlign: "center", flex: 1 }}>
              {data[Math.floor(data.length / 2)].date.slice(5)}
            </Text>
          )}
          <Text style={{ fontFamily: "Sora", fontSize: 10, color: MUTED, textAlign: "right", flex: 1 }}>
            {data[data.length - 1].date.slice(5)}
          </Text>
        </View>
      )}
    </View>
  );
}

// ── Personal records banner ────────────────────────────────────────────────────
// ── How-to instructions ─────────────────────────────────────────────────────
function InstructionsCard({ instructions }: { instructions: string[] }) {
  const [expanded, setExpanded] = useState(false);
  if (!instructions.length) return null;

  const COLLAPSED_COUNT = 3;
  const visible = expanded ? instructions : instructions.slice(0, COLLAPSED_COUNT);
  const hasMore = instructions.length > COLLAPSED_COUNT;

  return (
    <View style={{
      backgroundColor: CARD, borderRadius: 16, padding: 16,
      marginBottom: 20, borderWidth: 1, borderColor: C.line,
    }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 12 }}>
        <ListOrdered size={14} color={LIME} />
        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text }}>
          How To
        </Text>
      </View>
      <View style={{ gap: 12 }}>
        {visible.map((step, i) => (
          <View key={i} style={{ flexDirection: "row", gap: 10, alignItems: "flex-start" }}>
            <View style={{
              width: 20, height: 20, borderRadius: 10,
              backgroundColor: LIME + "22", alignItems: "center", justifyContent: "center",
              marginTop: 1,
            }}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 10, color: LIME }}>
                {i + 1}
              </Text>
            </View>
            <Text style={{ flex: 1, fontFamily: "Sora", fontSize: 13, color: C.text, lineHeight: 19 }}>
              {step}
            </Text>
          </View>
        ))}
      </View>
      {hasMore && (
        <Pressable
          onPress={() => setExpanded(e => !e)}
          style={({ pressed }) => ({ marginTop: 12, opacity: pressed ? 0.6 : 1 })}
        >
          <Text style={{ fontFamily: "Sora-Medium", fontSize: 12, color: LIME }}>
            {expanded ? "Show less" : `Show ${instructions.length - COLLAPSED_COUNT} more steps`}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

function PRBanner({ history }: { history: any[] }) {
  if (!history.length) return null;
  const maxW    = Math.max(...history.map(h => h.maxWeightGrams));
  const maxE1rm = Math.max(...history.map(h => h.e1rmGrams));
  const maxVol  = Math.max(...history.map(h => h.sessionVolume));

  const prs = [
    { label: "Best Weight",  value: `${gToLbs(maxW)} lbs` },
    { label: "Best 1RM Est", value: `${gToLbs(maxE1rm)} lbs` },
    { label: "Best Volume",  value: `${gToLbs(maxVol).toLocaleString()} lbs` },
  ];

  return (
    <View style={{ flexDirection: "row", gap: 8, marginBottom: 20 }}>
      {prs.map(pr => (
        <View key={pr.label} style={{
          flex: 1, backgroundColor: CARD, borderRadius: 12,
          padding: 12, alignItems: "center",
          borderWidth: 1, borderColor: LIME + "20",
        }}>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: LIME }}>
            {pr.value}
          </Text>
          <Text style={{ fontFamily: "Sora", fontSize: 10, color: MUTED, marginTop: 2 }}>
            {pr.label}
          </Text>
        </View>
      ))}
    </View>
  );
}

// ── Achievement badge pill ─────────────────────────────────────────────────────
function Badge({ label, color }: { label: string; color: string }) {
  return (
    <View style={{
      flexDirection: "row", alignItems: "center", gap: 4,
      paddingHorizontal: 8, paddingVertical: 3,
      borderRadius: 20,
      backgroundColor: color + "22",
      borderWidth: 1, borderColor: color + "60",
    }}>
      <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 10, color }}>
        {label}
      </Text>
    </View>
  );
}

// ── Session history list ───────────────────────────────────────────────────────
function SessionList({ history, onMove }: { history: any[]; onMove?: (date: string) => void }) {
  if (!history.length) return null;

  // Compute all-time records across the full history
  const maxWeight = Math.max(...history.map(h => h.maxWeightGrams));
  const maxVolume = Math.max(...history.map(h => h.sessionVolume));
  const maxE1rm   = Math.max(...history.map(h => h.e1rmGrams));

  // Award badge to the MOST RECENT session that holds each record
  const byRecent   = [...history].sort((a, b) => (a.date < b.date ? 1 : -1));
  const weightPRDate = byRecent.find(h => h.maxWeightGrams === maxWeight)?.date;
  const volumePRDate = byRecent.find(h => h.sessionVolume  === maxVolume)?.date;
  const e1rmPRDate   = byRecent.find(h => h.e1rmGrams      === maxE1rm)?.date;

  // Show last 10, most-recent first
  const recent = byRecent.slice(0, 10);

  return (
    <View>
      <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text, marginBottom: 10 }}>
        Recent Sessions
      </Text>
      {recent.map((row) => {
        const isWeightPR = row.date === weightPRDate;
        const isVolumePR = row.date === volumePRDate;
        const isE1rmPR   = row.date === e1rmPRDate;
        const hasBadge   = isWeightPR || isVolumePR || isE1rmPR;

        return (
          <View key={row.date} style={{
            backgroundColor: CARD, borderRadius: 14, padding: 14,
            marginBottom: 10,
            borderWidth: 1,
            borderColor: hasBadge ? LIME + "30" : C.line,
          }}>
            {/* Date + badges row */}
            <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 10, gap: 8, flexWrap: "wrap" }}>
              <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: C.text }}>
                {row.date}
              </Text>
              {isWeightPR && <Badge label="🏋️ Weight PR" color={LIME} />}
              {isE1rmPR   && <Badge label="💪 1RM PR"    color={C.text2} />}
              {isVolumePR && <Badge label="📈 Vol PR"    color={C.muted} />}
              {onMove && (
                <Pressable onPress={() => onMove(row.date)} hitSlop={8} style={{ marginLeft: "auto" }}
                  accessibilityLabel={`Move the sets from ${row.date} to another exercise`}>
                  <Text style={{ fontFamily: "Sora", fontSize: 12, color: MUTED }}>Move…</Text>
                </Pressable>
              )}
            </View>

            {/* Per-set chips */}
            {row.setsData && row.setsData.length > 0 ? (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {row.setsData.map((s: { reps: number; weightGrams: number }, si: number) => (
                  <View key={si} style={{
                    paddingHorizontal: 9, paddingVertical: 4,
                    borderRadius: 8,
                    backgroundColor: C.line,
                    borderWidth: 1, borderColor: C.line,
                  }}>
                    <Text style={{ fontFamily: "Sora-Medium", fontSize: 12, color: C.text }}>
                      <Text style={{ color: LIME }}>{s.reps}</Text>
                      <Text style={{ color: MUTED }}> × </Text>
                      <Text>{gToLbs(s.weightGrams)} lbs</Text>
                    </Text>
                  </View>
                ))}
              </View>
            ) : (
              /* Fallback if setsData not yet available */
              <Text style={{ fontFamily: "Sora", fontSize: 12, color: MUTED }}>
                {row.sets} sets · {row.totalReps} reps
              </Text>
            )}

            {/* Summary line */}
            <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 10 }}>
              <Text style={{ fontFamily: "Sora", fontSize: 11, color: MUTED }}>
                {row.sets} sets · {row.totalReps} total reps
              </Text>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: LIME }}>
                {gToLbs(row.maxWeightGrams)} lbs best
              </Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

// ── Strength level constants ───────────────────────────────────────────────────
// Black and white like the rest of the app: the level reads from the label and the bar, not a color
const LEVEL_LABELS = ["Untrained", "Beginner", "Novice", "Intermediate", "Advanced", "Elite"] as const;

// ── Strength level card ────────────────────────────────────────────────────────
function StrengthLevelCard({
  standard, cardWidth, exerciseId,
}: {
  standard: any;
  cardWidth: number;
  exerciseId: string;
}) {
  // "per_arm" = user logs one dumbbell's weight; "combined" = user logs both arms summed
  const [logMode, setLogMode] = useState<"per_arm" | "combined">("per_arm");

  useEffect(() => {
    if (!standard?.perArm) return;
    AsyncStorage.getItem(`strength_log_mode_${exerciseId}`).then(v => {
      if (v === "combined" || v === "per_arm") setLogMode(v);
    });
  }, [exerciseId, standard?.perArm]);

  const toggleLogMode = useCallback(async (mode: "per_arm" | "combined") => {
    setLogMode(mode);
    await AsyncStorage.setItem(`strength_log_mode_${exerciseId}`, mode);
  }, [exerciseId]);

  if (!standard?.hasStandard || !standard.bestE1rmGrams) return null;

  const { thresholds: rawThresholds, bestE1rmGrams: rawE1rm, perArm } = standard;
  const lbs = (g: number) => Math.round(g * 0.00220462);

  // When the exercise is per-arm but the user logs combined weight, halve their
  // logged weight so it compares correctly against the per-arm thresholds.
  // Equivalently (and cleaner for display), double the thresholds when showing
  // in "combined" mode so everything is expressed in the same unit the user sees.
  const displayFactor = perArm && logMode === "combined" ? 2 : 1;
  const comparisonE1rm = perArm && logMode === "combined" ? rawE1rm / 2 : rawE1rm;

  const thresholds = {
    beginner:     rawThresholds.beginner     * displayFactor,
    novice:       rawThresholds.novice       * displayFactor,
    intermediate: rawThresholds.intermediate * displayFactor,
    advanced:     rawThresholds.advanced     * displayFactor,
    elite:        rawThresholds.elite        * displayFactor,
  };

  // Recompute level based on (possibly halved) comparison weight
  const thresholdArr = [thresholds.beginner, thresholds.novice, thresholds.intermediate, thresholds.advanced, thresholds.elite];
  let levelIndex = 0;
  for (let i = thresholdArr.length - 1; i >= 0; i--) {
    if (rawE1rm >= thresholdArr[i]) { levelIndex = i + 1; break; }
  }
  const levelName  = LEVEL_LABELS[levelIndex];
  const nextLevelName  = levelIndex < LEVEL_LABELS.length - 1 ? LEVEL_LABELS[levelIndex + 1] : null;
  const nextLevelGrams = levelIndex < thresholdArr.length ? thresholdArr[levelIndex] : null;

  // Bar dimensions
  const BAR_W = cardWidth - 32;
  const BAR_H = 12;
  // Scale: 0 → elite * 1.4 so there's always room beyond elite
  const scaleMax = thresholds.elite * 1.4;
  const toX = (g: number) => Math.max(0, Math.min(BAR_W, (g / scaleMax) * BAR_W));
  // Marker always uses raw logged weight (already in the correct display unit)
  const markerX = toX(rawE1rm);


  const thresholdEntries = [
    { label: "Beginner",     g: thresholds.beginner },
    { label: "Novice",       g: thresholds.novice },
    { label: "Intermediate", g: thresholds.intermediate },
    { label: "Advanced",     g: thresholds.advanced },
    { label: "Elite",        g: thresholds.elite },
  ];

  // "to go" is always expressed in display units (rawE1rm is already in display units)
  const toGo = nextLevelGrams ? nextLevelGrams - rawE1rm : 0;

  return (
    <View style={{
      backgroundColor: CARD, borderRadius: 16, padding: 16,
      marginBottom: 20, borderWidth: 1,
      borderColor: C.line,
    }}>
      {/* Header */}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: perArm ? 10 : 12 }}>
        <TrendingUp size={14} color={C.text} />
        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text }}>
          How You Compare
        </Text>
        <Text style={{ fontFamily: "Sora", fontSize: 11, color: MUTED, marginLeft: "auto" as any }}>
          vs. general population
        </Text>
      </View>

      {/* Per-arm / combined toggle — only for dumbbell exercises */}
      {perArm && (
        <View style={{ marginBottom: 14 }}>
          <Text style={{ fontFamily: "Sora", fontSize: 11, color: MUTED, marginBottom: 6 }}>
            How do you log this exercise?
          </Text>
          <View style={{
            flexDirection: "row",
            backgroundColor: C.line,
            borderRadius: 10,
            padding: 3,
          }}>
            {(["per_arm", "combined"] as const).map(mode => {
              const active = logMode === mode;
              return (
                <Pressable
                  key={mode}
                  onPress={() => toggleLogMode(mode)}
                  style={{
                    flex: 1, paddingVertical: 7, borderRadius: 8,
                    alignItems: "center",
                    backgroundColor: active ? C.line : "transparent",
                  }}
                >
                  <Text style={{
                    fontFamily: active ? "Sora-SemiBold" : "Sora",
                    fontSize: 12,
                    color: active ? C.text : MUTED,
                  }}>
                    {mode === "per_arm" ? "Per arm (one dumbbell)" : "Combined (both arms)"}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      )}

      {/* Level badge */}
      <View style={{ alignItems: "center", marginBottom: 16 }}>
        <View style={{
          paddingHorizontal: 16, paddingVertical: 6,
          borderRadius: 20, backgroundColor: levelIndex > 0 ? C.text : "transparent",
          borderWidth: 1, borderColor: levelIndex > 0 ? C.text : inkA(0.25),
          marginBottom: 6,
        }}>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 18, color: levelIndex > 0 ? C.bg : C.text }}>
            {levelName}
          </Text>
        </View>
        <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: C.text }}>
          {lbs(rawE1rm)} lbs est. 1RM{perArm && logMode === "combined" ? " (combined)" : perArm ? " (per arm)" : ""}
        </Text>
        {nextLevelName && toGo > 0 && (
          <Text style={{ fontFamily: "Sora", fontSize: 11, color: MUTED, marginTop: 2 }}>
            {lbs(toGo)} lbs to {nextLevelName}
          </Text>
        )}
      </View>

      {/* Progress bar */}
      <View style={{ width: BAR_W, height: BAR_H + 48, position: "relative" }}>
        {/* Track, filled up to your lift */}
        <View style={{
          position: "absolute", top: 16, left: 0,
          width: BAR_W, height: BAR_H,
          borderRadius: BAR_H / 2, overflow: "hidden",
          backgroundColor: inkA(0.1),
        }}>
          <View style={{ width: markerX, height: "100%", backgroundColor: C.text }} />
        </View>

        {/* Threshold tick marks */}
        {thresholdEntries.map((t) => {
          const x = toX(t.g);
          return (
            <View
              key={t.label}
              style={{
                position: "absolute",
                left: x - 0.5,
                top: 12,
                width: 1,
                height: BAR_H + 4,
                backgroundColor: inkA(0.25),
              }}
            />
          );
        })}

        {/* User marker triangle + pin */}
        <View style={{
          position: "absolute",
          left: markerX - 5,
          top: 4,
          alignItems: "center",
          width: 10,
        }}>
          {/* Downward-pointing triangle */}
          <View style={{
            width: 0, height: 0,
            borderLeftWidth: 5, borderRightWidth: 5, borderTopWidth: 9,
            borderLeftColor: "transparent", borderRightColor: "transparent",
            borderTopColor: C.text,
          }} />
          <View style={{ width: 2, height: BAR_H + 4, backgroundColor: C.text }} />
        </View>

        {/* Tick labels */}
        <View style={{ position: "absolute", top: BAR_H + 24, left: 0, width: BAR_W }}>
          {thresholdEntries.map((t, i) => {
            const x = toX(t.g);
            const SHORT = ["Bgn", "Nov", "Int", "Adv", "Eli"];
            return (
              <View
                key={t.label}
                style={{ position: "absolute", left: x - 12, width: 26, alignItems: "center" }}
              >
                <Text style={{ fontFamily: "Sora", fontSize: 9, color: MUTED }}>
                  {SHORT[i]}
                </Text>
              </View>
            );
          })}
        </View>
      </View>

      {/* Reference table */}
      <View style={{ marginTop: 4, gap: 3 }}>
        {thresholdEntries.map((t, i) => {
          const isCurrentLevel = levelIndex === i + 1;
          const isNextLevel = nextLevelName === t.label;
          return (
            <View key={t.label} style={{
              flexDirection: "row", justifyContent: "space-between",
              alignItems: "center",
              paddingVertical: 2,
              paddingHorizontal: isCurrentLevel ? 6 : 0,
              borderRadius: 6,
              backgroundColor: isCurrentLevel ? inkA(0.07) : "transparent",
            }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <View style={{
                  width: 6, height: 6, borderRadius: 3,
                  backgroundColor: isCurrentLevel ? C.text : inkA(0.2),
                }} />
                <Text style={{
                  fontFamily: isCurrentLevel ? "Sora-SemiBold" : "Sora",
                  fontSize: 11,
                  color: isCurrentLevel ? C.text : MUTED,
                }}>
                  {t.label}
                </Text>
                {isNextLevel && (
                  <Text style={{ fontFamily: "Sora", fontSize: 9, color: MUTED + "80" }}>← next</Text>
                )}
              </View>
              <Text style={{
                fontFamily: isCurrentLevel ? "Sora-SemiBold" : "Sora",
                fontSize: 11,
                color: isCurrentLevel ? C.text : MUTED,
              }}>
                {lbs(t.g)} lbs
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

// ── Main page ──────────────────────────────────────────────────────────────────
export default function ExerciseDetailPage() {
  const { exerciseId } = useLocalSearchParams<{ exerciseId: string }>();
  const router  = useRouter();
  const [metric, setMetric] = useState<Metric>("heaviest");
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveDate, setMoveDate] = useState<string | null>(null);
  const [movedNote, setMovedNote] = useState<{ text: string; toId: number } | null>(null);
  const { width } = Dimensions.get("window");

  const { data: exercise, isLoading: loadEx } = useQuery({
    queryKey: [`/api/exercises/${exerciseId}`],
    queryFn:  () => apiRequest<any>("GET", `/api/exercises/${exerciseId}`),
    enabled:  !!exerciseId,
  });

  const { data: gifData } = useQuery({
    queryKey: [`/api/exercises/${exerciseId}/gif`],
    queryFn:  () => apiRequest<{ gifUrl: string | null; instructions: string[] }>("GET", `/api/exercises/${exerciseId}/gif`),
    enabled:  !!exerciseId,
  });

  const { data: history = [], isLoading: loadHist } = useQuery({
    queryKey: [`/api/exercises/${exerciseId}/history`],
    queryFn:  () => apiRequest<any[]>("GET", `/api/exercises/${exerciseId}/history`),
    enabled:  !!exerciseId,
  });

  const { data: strengthStandard } = useQuery({
    queryKey: [`/api/exercises/${exerciseId}/strength-standard`],
    queryFn:  () => apiRequest<any>("GET", `/api/exercises/${exerciseId}/strength-standard`),
    enabled:  !!exerciseId,
  });

  const mColor = exercise ? muscleColor(exercise.primaryMuscle ?? "") : LIME;
  const isReps = metric === "totalReps";

  if (loadEx) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: DARK, alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator color={LIME} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: DARK }} edges={["top", "bottom"]}>
      {/* Header */}
      <View style={{
        flexDirection: "row", alignItems: "center",
        paddingHorizontal: 16, paddingVertical: 12,
        borderBottomWidth: 1, borderBottomColor: C.line,
      }}>
        <Pressable
          onPress={() => router.back()}
          style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1, marginRight: 12 })}
        >
          <ChevronLeft size={24} color={C.text} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 18, color: C.text }} numberOfLines={1}>
            {exercise?.name ?? "Exercise"}
          </Text>
          {exercise?.primaryMuscle && (
            <Text style={{ fontFamily: "Sora", fontSize: 12, color: mColor, marginTop: 1 }}>
              {exercise.primaryMuscle}
              {exercise.category ? ` · ${exercise.category}` : ""}
            </Text>
          )}
        </View>
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 40 }}>
        {/* Exercise image / GIF */}
        <View style={{
          backgroundColor: gifData?.gifUrl ? C.text : CARD, borderRadius: 16, overflow: "hidden",
          marginBottom: 20, height: 220,
          alignItems: "center", justifyContent: "center",
          borderWidth: 1, borderColor: gifData?.gifUrl ? C.line : C.line,
        }}>
          {gifData?.gifUrl ? (
            <Image
              source={{ uri: gifData.gifUrl }}
              style={{ width: "100%", height: "100%" }}
              resizeMode="contain"
            />
          ) : (
            <View style={{ alignItems: "center", gap: 12 }}>
              <View style={{
                width: 64, height: 64, borderRadius: 32,
                backgroundColor: mColor + "20",
                alignItems: "center", justifyContent: "center",
              }}>
                <Dumbbell size={32} color={mColor} />
              </View>
              <Text style={{ fontFamily: "Sora-Medium", fontSize: 14, color: MUTED }}>
                {exercise?.primaryMuscle ?? "Exercise"}
              </Text>
            </View>
          )}
        </View>

        {/* How-to instructions */}
        <InstructionsCard instructions={gifData?.instructions ?? []} />

        {/* Personal records */}
        <PRBanner history={history} />

        {/* Strength level vs. population */}
        {strengthStandard?.hasStandard && history.length > 0 && (
          <StrengthLevelCard standard={strengthStandard} cardWidth={width - 32} exerciseId={exerciseId!} />
        )}

        {/* Metric selector */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ marginBottom: 16 }}
          contentContainerStyle={{ gap: 8 }}
        >
          {METRICS.map(m => {
            const active = m.key === metric;
            return (
              <Pressable
                key={m.key}
                onPress={() => setMetric(m.key)}
                style={{
                  paddingHorizontal: 14, paddingVertical: 8,
                  borderRadius: 20,
                  backgroundColor: active ? LIME : CARD,
                  borderWidth: 1,
                  borderColor: active ? LIME : C.line,
                }}
              >
                <Text style={{
                  fontFamily: "Sora-Medium", fontSize: 13,
                  color: active ? DARK : MUTED,
                }}>
                  {m.short}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Chart */}
        {loadHist ? (
          <View style={{ height: CHART_H + 60, alignItems: "center", justifyContent: "center" }}>
            <ActivityIndicator color={LIME} />
          </View>
        ) : history.length === 0 ? (
          <View style={{
            height: CHART_H + 60, alignItems: "center", justifyContent: "center",
            backgroundColor: CARD, borderRadius: 16,
            borderWidth: 1, borderColor: C.line, marginBottom: 20,
          }}>
            <Dumbbell size={36} color={MUTED} />
            <Text style={{ fontFamily: "Sora-Medium", fontSize: 14, color: MUTED, marginTop: 12 }}>
              No sessions logged yet
            </Text>
            <Text style={{ fontFamily: "Sora", fontSize: 12, color: MUTED + "99", marginTop: 4 }}>
              Complete a workout to see your progress
            </Text>
          </View>
        ) : (
          <View style={{
            backgroundColor: CARD, borderRadius: 16, padding: 16,
            borderWidth: 1, borderColor: C.line, marginBottom: 20,
          }}>
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text, marginBottom: 4 }}>
              {METRICS.find(m => m.key === metric)?.label}
            </Text>
            <Text style={{ fontFamily: "Sora", fontSize: 11, color: MUTED, marginBottom: 12 }}>
              {isReps ? "reps per session" : "lbs per session"}
              {" · "}{history.length} session{history.length !== 1 ? "s" : ""}
            </Text>
            <BarChart data={history} metric={metric} width={width - 64} />
          </View>
        )}

        {movedNote && (
          <Pressable onPress={() => router.push(`/exercise/${movedNote.toId}` as any)} style={{
            backgroundColor: CARD, borderRadius: 14, padding: 12, marginBottom: 12,
            borderWidth: 1, borderColor: C.line,
          }}>
            <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: C.text }}>{movedNote.text}</Text>
            <Text style={{ fontFamily: "Sora", fontSize: 12, color: MUTED, marginTop: 2 }}>Tap to open it</Text>
          </Pressable>
        )}

        {/* Session history */}
        <SessionList history={history} onMove={(date) => { setMoveDate(date); setMoveOpen(true); }} />

        {/* Fix sets an import filed under the wrong exercise */}
        {history.length > 0 && (
          <Pressable onPress={() => { setMoveDate(null); setMoveOpen(true); }} style={({ pressed }) => ({
            marginTop: 6, paddingVertical: 12, borderRadius: 14, alignItems: "center",
            borderWidth: 1, borderColor: C.line, opacity: pressed ? 0.6 : 1,
          })}>
            <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: C.text2 }}>Wrong exercise? Move these sets to…</Text>
          </Pressable>
        )}
      </ScrollView>

      {!!exerciseId && (
        <MoveSetsSheet
          visible={moveOpen}
          onClose={() => setMoveOpen(false)}
          exerciseId={Number(exerciseId)}
          exerciseName={exercise?.name ?? "this exercise"}
          source={exercise}
          history={history}
          initialDate={moveDate}
          onMoved={(r) => setMovedNote({
            text: `Moved ${r.moved} set${r.moved === 1 ? "" : "s"} to ${r.toExerciseName}.`,
            toId: r.toExerciseId,
          })}
        />
      )}
    </SafeAreaView>
  );
}
