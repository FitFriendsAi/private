/** The Challenges tab on the Friends screen. */
import { useEffect, useRef, useState } from "react";
import { View, Text, Pressable, ActivityIndicator } from "react-native";
import { useRouter } from "expo-router";
import { Plus, Hash, Trophy, HelpCircle } from "lucide-react-native";
import { C, inkA } from "@/lib/theme";
import { useUnits } from "@/lib/weather";
import { introSeen, useChallenges } from "@/lib/challenges";
import { ChallengeCard, Segmented } from "@/components/challenges/parts";

export function ChallengesTab() {
  const router = useRouter();
  const units = useUnits();
  const { data, isLoading, isError } = useChallenges();
  const [which, setWhich] = useState<"Active" | "Completed">("Active");

  // First visit: show the introduction
  const checked = useRef(false);
  useEffect(() => {
    if (checked.current) return;
    checked.current = true;
    introSeen().then(seen => { if (!seen) router.push("/challenge/intro" as any); });
  }, [router]);

  const list = data ?? [];
  const active = list.filter(s => s.status !== "ended")
    .sort((a, b) => (a.status === b.status ? a.challenge.endDate.localeCompare(b.challenge.endDate) : a.status === "active" ? -1 : 1));
  const done = list.filter(s => s.status === "ended");
  const shown = which === "Active" ? active : done;

  return (
    <View style={{ paddingHorizontal: 16, gap: 12 }}>
      <View style={{ flexDirection: "row", gap: 10 }}>
        <Pressable onPress={() => router.push("/challenge/new" as any)}
          style={({ pressed }) => ({ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: C.text, borderRadius: 999, paddingVertical: 13, opacity: pressed ? 0.85 : 1 })}>
          <Plus size={16} color={C.bg} />
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.bg }}>Create</Text>
        </Pressable>
        <Pressable onPress={() => router.push("/challenge/join" as any)}
          style={({ pressed }) => ({ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderWidth: 1, borderColor: C.line, borderRadius: 999, paddingVertical: 13, opacity: pressed ? 0.7 : 1 })}>
          <Hash size={16} color={C.text} />
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text }}>Join with code</Text>
        </Pressable>
      </View>

      {list.length > 0 && (
        <Segmented options={["Active", "Completed"] as const} value={which} onChange={setWhich}
          labels={{ Active: `Active${active.length ? ` · ${active.length}` : ""}`, Completed: `Completed${done.length ? ` · ${done.length}` : ""}` }} />
      )}

      {isLoading ? <ActivityIndicator color={C.text} style={{ paddingVertical: 40 }} />
        : isError ? <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: C.muted, textAlign: "center", paddingVertical: 30 }}>Couldn't load your challenges. Pull to refresh.</Text>
        : shown.length ? shown.map(s => <ChallengeCard key={s.challenge.id} s={s} units={units} />)
        : (
          <View style={{ backgroundColor: C.card, borderRadius: 20, borderWidth: 1, borderColor: C.line, padding: 28, alignItems: "center", gap: 10 }}>
            <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: inkA(0.06), alignItems: "center", justifyContent: "center" }}>
              <Trophy size={24} color={C.text} strokeWidth={1.6} />
            </View>
            <Text style={{ fontFamily: "Sora-Bold", fontSize: 16, color: C.text }}>{which === "Active" ? "No challenges yet" : "Nothing finished yet"}</Text>
            <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.muted, textAlign: "center", lineHeight: 19 }}>
              {which === "Active"
                ? "Start one and send friends the code, or join one with a code someone sent you."
                : "Challenges show up here once they end."}
            </Text>
          </View>
        )}

      <Pressable onPress={() => router.push("/challenge/intro" as any)} hitSlop={6}
        style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 8 }}>
        <HelpCircle size={14} color={C.muted} />
        <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: C.muted }}>How challenges work</Text>
      </Pressable>
    </View>
  );
}
