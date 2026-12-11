/** Progress page card: latest earned badges and a link to the full Trophy Case. */
import { View, Text, Pressable } from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react-native";
import { apiRequest } from "@/lib/api";
import type { BadgeDef } from "@shared/badges";
import { C } from "@/lib/theme";
import { BadgeEmblem } from "@/components/badges/BadgeEmblem";

type Badge = BadgeDef & { earned: boolean; earnedAt: string | null };

export function TrophyCaseCard() {
  const router = useRouter();
  const { data: badges = [] } = useQuery<Badge[]>({ queryKey: ["/api/badges"], queryFn: () => apiRequest("GET", "/api/badges") });
  const earned = badges.filter(b => b.earned).sort((a, b) => (b.earnedAt ?? "").localeCompare(a.earnedAt ?? ""));
  // Latest earned first, then the next ones to unlock
  const shown = [...earned, ...badges.filter(b => !b.earned)].slice(0, 4);

  return (
    <Pressable onPress={() => router.push("/badges" as any)}
      style={({ pressed }) => ({ backgroundColor: C.card, borderRadius: 20, padding: 16, borderWidth: 1, borderColor: C.line, marginBottom: 22, opacity: pressed ? 0.85 : 1 })}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <View>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: C.muted, letterSpacing: 0.8 }}>TROPHY CASE</Text>
          <Text style={{ fontFamily: "Sora-Bold", fontSize: 18, color: C.text, marginTop: 2 }}>
            {earned.length} <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: C.muted }}>of {badges.length} earned</Text>
          </Text>
        </View>
        <ChevronRight size={18} color={C.muted} />
      </View>
      <View style={{ flexDirection: "row", marginTop: 14 }}>
        {shown.map(b => (
          <View key={b.id} style={{ flex: 1, alignItems: "center" }}>
            <BadgeEmblem id={b.id} tier={b.tier} earned={b.earned} color={C.text} faint={C.faint} size={48} />
            <Text style={{ fontFamily: "Sora-Medium", fontSize: 10, color: b.earned ? C.text : C.muted, marginTop: 6, textAlign: "center" }} numberOfLines={2}>{b.label}</Text>
          </View>
        ))}
      </View>
    </Pressable>
  );
}
