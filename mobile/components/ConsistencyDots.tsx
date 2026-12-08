/** One dot per day of the year so far; filled on days with a finished workout. */
import { View, Text } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api";
import { C } from "@/lib/theme";

export function ConsistencyDots() {
  const { data: workouts = [] } = useQuery<any[]>({
    queryKey: ["/api/workouts", "year"],
    queryFn: () => apiRequest("GET", "/api/workouts?limit=500"),
  });

  const year = new Date().getFullYear();
  const todayKey = new Date().toLocaleDateString("en-CA");
  const trained = new Set(workouts.map((w: any) => w.date));

  const days: string[] = [];
  for (const d = new Date(year, 0, 1); d.getFullYear() === year; d.setDate(d.getDate() + 1)) {
    days.push(d.toLocaleDateString("en-CA"));
  }
  const elapsed = days.filter(d => d <= todayKey).length;
  const count = days.filter(d => trained.has(d)).length;

  return (
    <View style={{ backgroundColor: C.card, borderRadius: 24, padding: 20, marginBottom: 16 }}>
      <Text style={{ fontFamily: "Sora-Bold", fontSize: 30, color: C.text, letterSpacing: -0.5 }}>
        {count} <Text style={{ fontFamily: "Sora-Medium", fontSize: 14 }}>{count === 1 ? "day" : "days"} trained</Text>
      </Text>
      <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, marginBottom: 16 }}>
        {year} · {Math.round((count / elapsed) * 100)}% of days so far
      </Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
        {days.map(d => (
          <View key={d} style={{ width: "4%", aspectRatio: 1, padding: 2 }}>
            <View style={{
              flex: 1, borderRadius: 99,
              backgroundColor: trained.has(d) ? C.text : d <= todayKey ? C.faint : C.line,
              borderWidth: d === todayKey ? 1.5 : 0, borderColor: C.text,
            }} />
          </View>
        ))}
      </View>
    </View>
  );
}
