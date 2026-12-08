/** This year as twelve small calendars, weeks running Sunday to Saturday; filled on days trained. */
import { View, Text, useWindowDimensions } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api";
import { C } from "@/lib/theme";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];

const chunk = <T,>(list: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));

/** Date keys for one month in rows of seven; null pads the days outside the month. */
function weeksOf(year: number, month: number): (string | null)[][] {
  const lead = new Date(year, month, 1).getDay();   // 0 = Sunday
  const length = new Date(year, month + 1, 0).getDate();
  const cells: (string | null)[] = [
    ...Array(lead).fill(null),
    ...Array.from({ length }, (_, i) => new Date(year, month, i + 1).toLocaleDateString("en-CA")),
  ];
  while (cells.length % 7) cells.push(null);
  return chunk(cells, 7);
}

export function ConsistencyDots() {
  const { data: workouts = [] } = useQuery<any[]>({
    queryKey: ["/api/workouts", "year"],
    queryFn: () => apiRequest("GET", "/api/workouts?limit=500"),
  });
  const perRow = useWindowDimensions().width >= 700 ? 4 : 3;

  const year = new Date().getFullYear();
  const todayKey = new Date().toLocaleDateString("en-CA");
  const trained = new Set(workouts.map((w: any) => w.date));

  const months = MONTHS.map((name, i) => ({ name, weeks: weeksOf(year, i) }));
  const days = months.flatMap(m => m.weeks.flat()).filter((d): d is string => d !== null);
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
      <View style={{ gap: 16 }}>
        {chunk(months, perRow).map((row, r) => (
          <View key={r} style={{ flexDirection: "row", alignItems: "flex-start", gap: 14 }}>
            {row.map(month => (
              <View key={month.name} style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: C.text, marginBottom: 4, paddingLeft: 1 }}>
                  {month.name}
                </Text>
                <View style={{ flexDirection: "row", marginBottom: 2 }}>
                  {WEEKDAYS.map((w, i) => (
                    <Text key={i} style={{ flex: 1, textAlign: "center", fontFamily: "Sora", fontSize: 8, color: C.muted }}>
                      {w}
                    </Text>
                  ))}
                </View>
                {month.weeks.map((week, w) => (
                  <View key={w} style={{ flexDirection: "row" }}>
                    {week.map((d, i) => (
                      <View key={d ?? `blank${i}`} style={{ flex: 1, aspectRatio: 1, padding: 1.5 }}>
                        {d && (
                          <View style={{
                            flex: 1, borderRadius: 99,
                            backgroundColor: trained.has(d) ? C.text : d <= todayKey ? C.faint : C.line,
                            borderWidth: d === todayKey ? 1.5 : 0, borderColor: C.text,
                          }} />
                        )}
                      </View>
                    ))}
                  </View>
                ))}
              </View>
            ))}
          </View>
        ))}
      </View>
    </View>
  );
}
