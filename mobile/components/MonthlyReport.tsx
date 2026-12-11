/** A month of training at a glance: workouts, time, volume and active days (with the change from the
 *  month before), then the personal records set that month. Arrows step through earlier months. */
import { useState } from "react";
import { View, Text, Pressable, Image } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { ChevronLeft, ChevronRight, Trophy, Dumbbell } from "lucide-react-native";
import { apiRequest } from "@/lib/api";
import { C, inkA } from "@/lib/theme";
import { fmtDuration, fmtVolume, fmtLbs } from "@/components/training-data";

const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const PR_LABEL = { weight: "Weight", e1rm: "Est. 1RM", reps: "Reps", volume: "Set volume" } as const;
const SHOW_PRS = 3;

type Totals = { workouts: number; minutes: number; volumeGrams: number; reps: number; sets: number; activeDays: number };
type Report = Totals & {
  month: string; previous: Totals; firstMonth: string;
  prs: { exerciseId: number; name: string; gifUrl: string | null; records: { kind: keyof typeof PR_LABEL; value: number }[] }[];
};

const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
function shift(month: string, by: number) {
  const [y, m] = month.split("-").map(Number);
  return ym(new Date(y, m - 1 + by, 1));
}

export function MonthlyReport() {
  const router = useRouter();
  const thisMonth = ym(new Date());
  const [month, setMonth] = useState(thisMonth);
  const [showAll, setShowAll] = useState(false);
  const { data: r } = useQuery<Report>({
    queryKey: ["/api/workouts", "training-report", month],
    queryFn: () => apiRequest("GET", `/api/training/report?month=${month}`),
  });

  const [y, m] = month.split("-").map(Number);
  const canBack = !!r && month > r.firstMonth;
  const canForward = month < thisMonth;
  const go = (by: number) => { setMonth(shift(month, by)); setShowAll(false); };

  const stats: { label: string; value: string; diff: number | null; fmtDiff: (d: number) => string }[] = r ? [
    { label: "Workouts", value: String(r.workouts), diff: r.workouts - r.previous.workouts, fmtDiff: d => String(Math.abs(d)) },
    { label: "Time", value: r.minutes ? fmtDuration(r.minutes) : "—", diff: r.minutes - r.previous.minutes, fmtDiff: d => fmtDuration(Math.abs(d)) },
    { label: "Volume", value: r.volumeGrams ? fmtVolume(r.volumeGrams) : "—", diff: r.volumeGrams - r.previous.volumeGrams, fmtDiff: d => fmtVolume(Math.abs(d)) },
    { label: "Active days", value: String(r.activeDays), diff: r.activeDays - r.previous.activeDays, fmtDiff: d => String(Math.abs(d)) },
  ] : [];

  const prCount = r?.prs.reduce((n, p) => n + p.records.length, 0) ?? 0;
  const prs = r ? (showAll ? r.prs : r.prs.slice(0, SHOW_PRS)) : [];
  const hidden = r ? r.prs.slice(SHOW_PRS).reduce((n, p) => n + p.records.length, 0) : 0;

  return (
    <View style={{ backgroundColor: C.card, borderRadius: 24, padding: 20, marginBottom: 16 }}>
      {/* Month */}
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <Text style={{ flex: 1, fontFamily: "Sora-Bold", fontSize: 20, color: C.text }}>
          {MONTHS_LONG[m - 1]}{y !== new Date().getFullYear() ? ` ${y}` : ""} report
        </Text>
        <Pressable onPress={() => go(-1)} disabled={!canBack} hitSlop={8} accessibilityLabel="Previous month"
          style={({ pressed }) => ({ padding: 4, opacity: !canBack ? 0.25 : pressed ? 0.5 : 1 })}>
          <ChevronLeft size={18} color={C.text} />
        </Pressable>
        <Pressable onPress={() => go(1)} disabled={!canForward} hitSlop={8} accessibilityLabel="Next month"
          style={({ pressed }) => ({ padding: 4, marginLeft: 6, opacity: !canForward ? 0.25 : pressed ? 0.5 : 1 })}>
          <ChevronRight size={18} color={C.text} />
        </Pressable>
      </View>
      <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, marginTop: 2 }}>
        {month === thisMonth ? "So far this month · compared with last month" : "Compared with the month before"}
      </Text>

      {/* Totals */}
      <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 14, rowGap: 10, columnGap: 10 }}>
        {stats.map(s => (
          <View key={s.label} style={{ width: "48%", flexGrow: 1, backgroundColor: inkA(0.05), borderRadius: 16, padding: 14 }}>
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 10, color: C.muted, letterSpacing: 0.6 }}>{s.label.toUpperCase()}</Text>
            <Text style={{ fontFamily: "Sora-Bold", fontSize: 20, color: C.text, marginTop: 4 }}>{s.value}</Text>
            {s.diff ? (
              <Text style={{ fontFamily: "Sora-Medium", fontSize: 11, color: s.diff > 0 ? C.text : C.muted, marginTop: 2 }}>
                {s.diff > 0 ? "▲" : "▼"} {s.fmtDiff(s.diff)}
              </Text>
            ) : (
              <Text style={{ fontFamily: "Sora", fontSize: 11, color: C.muted, marginTop: 2 }}>Same as before</Text>
            )}
          </View>
        ))}
      </View>

      {/* Personal records */}
      <View style={{ alignItems: "center", marginTop: 22, marginBottom: 6 }}>
        <Trophy size={30} color={C.text} />
        <Text style={{ fontFamily: "Sora-Bold", fontSize: 18, color: C.text, marginTop: 6 }}>
          {prCount ? `${prCount} new PR${prCount === 1 ? "" : "s"}` : "No new PRs"}
        </Text>
        {!prCount && r ? (
          <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, marginTop: 2, textAlign: "center" }}>
            {r.workouts ? "Beat an earlier best weight, reps or volume to set one." : "No workouts logged this month."}
          </Text>
        ) : null}
      </View>

      {prs.map((p, i) => (
        <Pressable
          key={p.exerciseId}
          onPress={() => router.push({ pathname: "/exercise/[exerciseId]", params: { exerciseId: String(p.exerciseId) } })}
          style={({ pressed }) => ({
            flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 12,
            borderTopWidth: i === 0 ? 0 : 1, borderTopColor: C.line, opacity: pressed ? 0.7 : 1,
          })}
        >
          <View style={{ width: 48, height: 48, borderRadius: 24, overflow: "hidden", backgroundColor: "#fff", alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: C.line }}>
            {p.gifUrl
              ? <Image source={{ uri: p.gifUrl }} style={{ width: 48, height: 48 }} resizeMode="cover" />
              : <Dumbbell size={20} color="#0a0a0a" />}
          </View>
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text }}>{p.name}</Text>
            {p.records.map(rec => (
              <View key={rec.kind} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Trophy size={12} color={C.text} />
                <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.text2 }}>
                  {PR_LABEL[rec.kind]} · {rec.kind === "reps" ? `${rec.value} reps` : fmtLbs(rec.value)}
                </Text>
              </View>
            ))}
          </View>
          <ChevronRight size={16} color={C.muted} />
        </Pressable>
      ))}

      {hidden > 0 && (
        <Pressable onPress={() => setShowAll(!showAll)} hitSlop={6} style={({ pressed }) => ({ alignItems: "center", paddingTop: 8, opacity: pressed ? 0.5 : 1 })}>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.muted }}>
            {showAll ? "Show less" : `See ${hidden} more`}
          </Text>
        </Pressable>
      )}
    </View>
  );
}
