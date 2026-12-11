/**
 * Home card shown when someone comes back after a break (28+ days with nothing
 * logged): three quick steps to get the app's picture of them current again,
 * or a fresh start instead.
 */
import { useEffect, useState } from "react";
import { View, Text, Pressable } from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Check, ChevronRight, X } from "lucide-react-native";
import { apiRequest } from "@/lib/api";
import { todayStr } from "@/lib/utils";
import { C, paperA } from "@/lib/theme";
import { gapLabel } from "@shared/comeback";

interface Comeback {
  status: "none" | "away" | "returning";
  lastActive: string | null; returnedOn: string | null; gapDays: number;
  expiredGoals?: number; weighedIn?: boolean;
}

const dismissKey = (lastActive: string) => `welcome_back_dismissed_${lastActive}`;

export function WelcomeBackCard() {
  const router = useRouter();
  const today = todayStr();
  const { data } = useQuery<Comeback>({
    queryKey: ["/api/comeback", today],
    queryFn: () => apiRequest("GET", `/api/comeback?today=${today}`),
    staleTime: 60_000,
  });
  const [dismissed, setDismissed] = useState<boolean | null>(null);
  useEffect(() => {
    if (!data?.lastActive) return;
    AsyncStorage.getItem(dismissKey(data.lastActive)).then(v => setDismissed(!!v)).catch(() => setDismissed(false));
  }, [data?.lastActive]);

  if (!data || data.status === "none" || !data.lastActive || dismissed !== false) return null;
  const dismiss = () => { setDismissed(true); AsyncStorage.setItem(dismissKey(data.lastActive!), "1").catch(() => {}); };
  const last = new Date(data.lastActive + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

  const steps: { label: string; sub: string; done: boolean; onPress: () => void }[] = [
    { label: "Log today's weight", sub: "So your targets and trend start from where you are now", done: !!data.weighedIn, onPress: () => router.navigate("/(tabs)/settings") },
    ...(data.expiredGoals ? [{
      label: `Review ${data.expiredGoals} goal${data.expiredGoals === 1 ? "" : "s"}`,
      sub: "Deadlines passed while you were away: extend, change or drop them",
      done: false, onPress: () => router.navigate("/(tabs)/goals"),
    }] : []),
    { label: "Ease back into training", sub: "Workouts suggest lighter weights for now; your coach can plan a ramp-up week", done: false, onPress: () => router.navigate("/(tabs)/goals") },
  ];

  return (
    <View style={{ backgroundColor: C.text, borderRadius: 20, padding: 16, marginBottom: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: "Sora-Bold", fontSize: 18, color: C.bg }}>Welcome back</Text>
          <Text style={{ fontFamily: "Sora", fontSize: 12, color: paperA(0.7), marginTop: 3, lineHeight: 17 }}>
            Your last log was {last}, about {gapLabel(data.gapDays)} ago. Let's ease back in.
          </Text>
        </View>
        <Pressable onPress={dismiss} hitSlop={10} accessibilityLabel="Dismiss" style={{ padding: 2 }}>
          <X size={16} color={paperA(0.6)} />
        </Pressable>
      </View>
      <View style={{ marginTop: 10 }}>
        {steps.map(st => (
          <Pressable key={st.label} onPress={st.onPress}
            style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 9, borderTopWidth: 1, borderTopColor: paperA(0.12), opacity: pressed ? 0.7 : 1 })}>
            <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: 1.5, borderColor: paperA(st.done ? 1 : 0.5), backgroundColor: st.done ? C.bg : "transparent", alignItems: "center", justifyContent: "center" }}>
              {st.done && <Check size={12} color={C.text} strokeWidth={3} />}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.bg, textDecorationLine: st.done ? "line-through" : "none" }}>{st.label}</Text>
              <Text style={{ fontFamily: "Sora", fontSize: 11, color: paperA(0.6), marginTop: 1 }}>{st.sub}</Text>
            </View>
            <ChevronRight size={16} color={paperA(0.6)} />
          </Pressable>
        ))}
      </View>
      <Pressable onPress={() => router.push("/your-data" as any)} hitSlop={6} style={{ marginTop: 8, alignSelf: "flex-start" }}>
        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: paperA(0.8), textDecorationLine: "underline" }}>Or start completely fresh</Text>
      </Pressable>
    </View>
  );
}
