/** Choose how many days a week to train: 1–7, or follow the active routine. */
import { useState } from "react";
import { View, Text, Pressable } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api";
import { ACTIVITY_KEY } from "@/lib/activity";
import { C, inkA } from "@/lib/theme";

export function WeeklyGoalPicker({ goal, routineTarget, hasRoutine }: { goal: number | null; routineTarget: number; hasRoutine: boolean }) {
  const qc = useQueryClient();
  const [saving, setSaving] = useState<number | "auto" | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const save = async (v: number | null) => {
    setSaving(v ?? "auto"); setErr(null);
    try {
      await apiRequest("PATCH", "/api/activity/goals", { workoutsPerWeek: v });
      await qc.invalidateQueries({ queryKey: [ACTIVITY_KEY] });
      // Streak also shows on friend cards and the leaderboard (all under /api/friends)
      qc.invalidateQueries({ queryKey: ["/api/friends"] });
    } catch (e: any) { setErr(e?.message ?? "Couldn't save"); }
    finally { setSaving(null); }
  };

  const active = goal ?? routineTarget;
  return (
    <View style={{ width: "100%", marginTop: 18 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", marginBottom: 10 }}>
        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: inkA(0.4), letterSpacing: 0.6 }}>WEEKLY GOAL</Text>
        <Text style={{ fontFamily: "Sora-Medium", fontSize: 11, color: inkA(0.45) }}>
          {goal == null ? (hasRoutine ? "Following your routine" : "Default") : "Set by you"}
        </Text>
      </View>
      <View style={{ flexDirection: "row", gap: 6 }}>
        {[1, 2, 3, 4, 5, 6, 7].map(n => {
          const on = n === active;
          return (
            <Pressable key={n} onPress={() => n !== goal && save(n)} disabled={saving !== null}
              accessibilityLabel={`${n} workout${n === 1 ? "" : "s"} a week`} accessibilityState={{ selected: on }}
              style={({ pressed }) => ({
                flex: 1, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center",
                backgroundColor: on ? C.text : inkA(0.07), opacity: saving === n ? 0.5 : pressed ? 0.7 : 1,
              })}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: on ? C.bg : C.text }}>{n}</Text>
            </Pressable>
          );
        })}
      </View>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 8 }}>
        <Text style={{ fontFamily: "Sora", fontSize: 11, color: inkA(0.5) }}>workouts a week</Text>
        {goal != null && (
          <Pressable onPress={() => save(null)} disabled={saving !== null} hitSlop={8}>
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: C.text, textDecorationLine: "underline" }}>
              {hasRoutine ? `Match my routine (${routineTarget})` : `Use default (${routineTarget})`}
            </Text>
          </Pressable>
        )}
      </View>
      {err && <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.danger, marginTop: 6 }}>{err}</Text>}
    </View>
  );
}
