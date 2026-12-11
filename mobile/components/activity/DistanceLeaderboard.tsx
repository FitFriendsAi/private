import { View, Text, Pressable, ActivityIndicator } from "react-native";
import { useRouter } from "expo-router";
import { Route } from "lucide-react-native";
import { C, inkA, paperA } from "@/lib/theme";
import { PersonAvatar } from "@/components/social";
import { useUnits } from "@/lib/weather";
import { useDistanceBoard, distUnit, fmtDist } from "@/lib/activity";

/** Friends ranked by walking/running distance over the last 7 days. */
export function DistanceLeaderboard() {
  const router = useRouter();
  const units = useUnits();
  const unit = distUnit(units);
  const { data, isLoading } = useDistanceBoard(7);
  const rows = data?.rows ?? [];
  const rank = rows.findIndex(r => r.isMe) + 1;
  const me = rows.find(r => r.isMe);
  const above = rank > 1 ? rows[rank - 2] : null;
  const gap = above && me ? above.distanceM - me.distanceM : 0;

  return (
    <View style={{ gap: 12 }}>
      <View style={{ backgroundColor: C.text, borderRadius: 20, padding: 18 }}>
        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: C.muted, letterSpacing: 0.8 }}>YOUR RANK · LAST 7 DAYS</Text>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 4 }}>
          <Text style={{ fontFamily: "Sora-Bold", fontSize: 44, color: C.bg, letterSpacing: -1 }}>{rank ? `#${rank}` : "—"}</Text>
          {gap > 0 && (
            <View style={{ backgroundColor: paperA(0.15), borderRadius: 20, paddingHorizontal: 12, paddingVertical: 6 }}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: C.bg }}>{fmtDist(gap, units)} {unit} to #{rank - 1}</Text>
            </View>
          )}
        </View>
        <View style={{ flexDirection: "row", alignItems: "baseline", gap: 4 }}>
          <Text style={{ fontFamily: "Sora-Bold", fontSize: 24, color: C.bg }}>{fmtDist(me?.distanceM ?? 0, units)}</Text>
          <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: C.muted }}>{unit}</Text>
        </View>
      </View>

      {isLoading ? <ActivityIndicator color={C.text} style={{ paddingVertical: 40 }} /> : (
        <View style={{ backgroundColor: C.card, borderRadius: 20, borderWidth: 1, borderColor: C.line, overflow: "hidden" }}>
          {rows.map((r, i) => (
            <Pressable key={r.id} onPress={() => !r.isMe && router.push(`/friend/${r.id}` as any)}
              style={({ pressed }) => ({
                flexDirection: "row", alignItems: "center", padding: 14, gap: 12,
                backgroundColor: r.isMe ? inkA(0.06) : pressed ? inkA(0.03) : "transparent",
                borderBottomWidth: i < rows.length - 1 ? 1 : 0, borderBottomColor: C.line,
              })}>
              <Text style={{ width: 24, textAlign: "center", fontFamily: "Sora-Bold", fontSize: 16, color: r.isMe || i < 3 ? C.text : C.muted }}>{i + 1}</Text>
              <PersonAvatar person={r as any} size={40} />
              <Text style={{ flex: 1, fontFamily: r.isMe ? "Sora-Bold" : "Sora-Medium", fontSize: 15, color: C.text }} numberOfLines={1}>
                {r.isMe ? `${r.name} (you)` : r.name}
              </Text>
              <View style={{ alignItems: "flex-end" }}>
                <Text style={{ fontFamily: "Sora-Bold", fontSize: 18, color: C.text }}>{fmtDist(r.distanceM, units)}</Text>
                <Text style={{ fontFamily: "Sora", fontSize: 10, color: C.muted }}>{unit}</Text>
              </View>
            </Pressable>
          ))}
          {rows.length <= 1 && (
            <View style={{ padding: 28, alignItems: "center", gap: 8 }}>
              <Route size={26} color={C.muted} strokeWidth={1.5} />
              <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: C.muted, textAlign: "center" }}>Add friends to race them on distance</Text>
            </View>
          )}
        </View>
      )}
      <Text style={{ fontFamily: "Sora", fontSize: 11, color: C.muted, lineHeight: 16, paddingHorizontal: 4 }}>
        Walking and running distance, synced from Apple Health or entered on the Distance card on Home.
      </Text>
    </View>
  );
}
