/** "Your week" link to the weekly recap. `weekendOnly`: only on Sunday and Monday. */
import { Pressable, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { CalendarCheck, ChevronRight } from "lucide-react-native";
import { C } from "@/lib/theme";

export function RecapBanner({ weekendOnly }: { weekendOnly?: boolean }) {
  const router = useRouter();
  const day = new Date().getDay();
  if (weekendOnly && day !== 0 && day !== 1) return null;
  const label = day === 1 ? "Your recap for last week is ready" : day === 0 ? "Your week is ready to recap" : "Your week so far";
  return (
    <Pressable onPress={() => router.push(`/recap${day === 1 ? "?last=1" : ""}` as any)}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: "#0B0B0B", borderRadius: 18, paddingHorizontal: 16, paddingVertical: 14, opacity: pressed ? 0.85 : 1 })}>
      <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: "#E8C26B", alignItems: "center", justifyContent: "center" }}>
        <CalendarCheck size={17} color="#000" />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: "#fff" }}>{label}</Text>
        <Text style={{ fontFamily: "Sora", fontSize: 12, color: "rgba(255,255,255,0.6)" }}>Workouts, new bests, steps and protein</Text>
      </View>
      <ChevronRight size={18} color="#fff" />
    </Pressable>
  );
}
