/** Bar chart of training for the Progress page's timeframe: Duration, Volume or Reps.
 *  Shows the timeframe's total; tap a bar to see that day / week / month. */
import { useEffect, useMemo, useState } from "react";
import { View, Text, Pressable } from "react-native";
import { C, inkA } from "@/lib/theme";
import {
  useTrainingSessions, bucketsFor, periodPhrase, fmtDuration, fmtVolume, fmtReps, type ProgressPeriod,
} from "@/components/training-data";

type Metric = "minutes" | "volumeGrams" | "reps";
const METRICS: { key: Metric; label: string }[] = [
  { key: "minutes", label: "Duration" },
  { key: "volumeGrams", label: "Volume" },
  { key: "reps", label: "Reps" },
];
const CHART_H = 150;

/** A round axis top at or above v, with v/2 also tidy. */
function niceMax(v: number): number {
  if (v <= 0) return 1;
  const mag = Math.pow(10, Math.floor(Math.log10(v)));
  for (const step of [1, 2, 2.5, 4, 5, 6, 8, 10]) if (step * mag >= v) return step * mag;
  return 10 * mag;
}

export function TrainingChart({ period }: { period: ProgressPeriod }) {
  const { data: sessions = [] } = useTrainingSessions();
  const [metric, setMetric] = useState<Metric>("minutes");
  const [selected, setSelected] = useState<number | null>(null);
  useEffect(() => setSelected(null), [period, metric]);

  const buckets = useMemo(() => bucketsFor(period, sessions[0]?.date), [period, sessions]);
  const values = useMemo(() => buckets.map(b =>
    sessions.filter(s => s.date >= b.from && s.date <= b.to).reduce((sum, s) => sum + s[metric], 0),
  ), [buckets, sessions, metric]);
  const total = values.reduce((a, b) => a + b, 0);

  // Duration axis in hours once the bars pass an hour
  const inHours = metric === "minutes" && Math.max(...values) >= 60;
  // Round the axis top in the units it's shown in (hours, lbs, reps)
  const peak = Math.max(...values);
  const top = metric === "minutes" && inHours ? niceMax(peak / 60) * 60
    : metric === "volumeGrams" ? niceMax(peak / 453.592) * 453.592
    : niceMax(peak);
  const fmt = (v: number, compact = false) =>
    metric === "minutes" ? fmtDuration(v, compact) : metric === "volumeGrams" ? fmtVolume(v, compact) : fmtReps(v, compact);
  const axisLabel = (v: number) =>
    metric === "minutes" ? (inHours ? `${Math.round((v / 60) * 10) / 10}h` : `${Math.round(v)}m`) : fmt(v, true);

  const shown = selected !== null ? values[selected] : total;
  const caption = selected !== null ? buckets[selected].label : periodPhrase(period);

  return (
    <View style={{ backgroundColor: C.card, borderRadius: 24, padding: 20, marginBottom: 16 }}>
      <Text style={{ fontFamily: "Sora-Bold", fontSize: 26, color: C.text, letterSpacing: -0.5 }}>
        {total === 0 && selected === null ? "—" : fmt(shown)}
        <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.muted, letterSpacing: 0 }}>  {caption}</Text>
      </Text>

      {/* Chart */}
      <View style={{ flexDirection: "row", marginTop: 16 }}>
        <View style={{ width: 34, height: CHART_H, justifyContent: "space-between" }}>
          {[top, top / 2, 0].map((v, i) => (
            <Text key={i} style={{ fontFamily: "Sora", fontSize: 9, color: C.muted, marginTop: i === 0 ? -5 : 0, marginBottom: i === 2 ? -5 : 0 }}>
              {axisLabel(v)}
            </Text>
          ))}
        </View>
        <View style={{ flex: 1 }}>
          <View style={{ height: CHART_H, justifyContent: "space-between" }}>
            {[0, 1, 2].map(i => <View key={i} style={{ height: 1, backgroundColor: i === 2 ? inkA(0.25) : C.line }} />)}
          </View>
          <View style={{ position: "absolute", left: 0, right: 0, top: 0, height: CHART_H, flexDirection: "row", alignItems: "flex-end", gap: buckets.length > 20 ? 2 : 4 }}>
            {values.map((v, i) => (
              <Pressable
                key={buckets[i].from}
                onPress={() => setSelected(selected === i ? null : i)}
                accessibilityLabel={`${buckets[i].label}: ${fmt(v)}`}
                style={{ flex: 1, height: "100%", justifyContent: "flex-end" }}
              >
                <View style={{
                  height: v > 0 ? Math.max(3, (v / top) * CHART_H) : 0,
                  borderTopLeftRadius: 4, borderTopRightRadius: 4,
                  backgroundColor: selected === null || selected === i ? C.text : inkA(0.25),
                }} />
              </Pressable>
            ))}
          </View>
          <View style={{ flexDirection: "row", marginTop: 6, gap: buckets.length > 20 ? 2 : 4 }}>
            {buckets.map(b => (
              <View key={b.from} style={{ flex: 1, alignItems: "center" }}>
                {b.axis ? (
                  <Text style={{ width: 44, marginHorizontal: -22, textAlign: "center", fontFamily: "Sora", fontSize: 9, color: C.muted, whiteSpace: "nowrap" } as any}>
                    {b.axis}
                  </Text>
                ) : null}
              </View>
            ))}
          </View>
        </View>
      </View>

      {/* Metric */}
      <View style={{ flexDirection: "row", gap: 8, marginTop: 18 }}>
        {METRICS.map(m => (
          <Pressable
            key={m.key}
            onPress={() => setMetric(m.key)}
            style={({ pressed }) => ({
              paddingHorizontal: 16, paddingVertical: 8, borderRadius: 99,
              backgroundColor: metric === m.key ? C.text : inkA(0.08), opacity: pressed ? 0.7 : 1,
            })}
          >
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: metric === m.key ? C.bg : C.text }}>{m.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
