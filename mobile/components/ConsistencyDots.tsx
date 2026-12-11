/** Days trained, drawn for the Progress page's timeframe:
 *  1W = this week · 1M = this month · 3M = this month and the two before · 1Y = the last twelve months
 *  All = every week since the first workout as a compact grid (scrolls sideways, opens on this week). */
import { useEffect, useMemo, useRef } from "react";
import { View, Text, ScrollView } from "react-native";
import { C } from "@/lib/theme";
import { useTrainingSessions, type ProgressPeriod } from "@/components/training-data";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];
const WEEKDAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const key = (d: Date) => d.toLocaleDateString("en-CA");
const chunk = <T,>(list: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));

/** Date keys for one month in rows of seven; null pads the days outside the month. */
function weeksOf(year: number, month: number): (string | null)[][] {
  const lead = new Date(year, month, 1).getDay();   // 0 = Sunday
  const length = new Date(year, month + 1, 0).getDate();
  const cells: (string | null)[] = [
    ...Array(lead).fill(null),
    ...Array.from({ length }, (_, i) => key(new Date(year, month, i + 1))),
  ];
  while (cells.length % 7) cells.push(null);
  return chunk(cells, 7);
}

/** The Sunday that starts the week of `d`, at noon (safe across DST). */
function sundayOf(d: Date) {
  const s = new Date(d); s.setHours(12, 0, 0, 0); s.setDate(s.getDate() - s.getDay()); return s;
}

export function ConsistencyDots({ period }: { period: ProgressPeriod }) {
  const { data: sessions = [] } = useTrainingSessions();
  const now = new Date();
  const todayKey = key(now);
  const trained = useMemo(() => new Set(sessions.map(w => w.date)), [sessions]);
  const firstDate = sessions[0]?.date ?? todayKey;

  // Months shown for 1M / 3M / 1Y (oldest first)
  const monthCount = period === "1M" ? 1 : period === "3M" ? 3 : period === "1Y" ? 12 : 0;
  const months = Array.from({ length: monthCount }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - (monthCount - 1) + i, 1);
    return { key: `${d.getFullYear()}-${d.getMonth()}`, name: MONTHS[d.getMonth()], month: d.getMonth(), year: d.getFullYear(), weeks: weeksOf(d.getFullYear(), d.getMonth()) };
  });

  // This week (1W)
  const week = Array.from({ length: 7 }, (_, i) => { const d = sundayOf(now); d.setDate(d.getDate() + i); return d; });

  // Every week since the first workout (All), at least half a year
  const allWeeks = useMemo(() => {
    if (period !== "All") return [];
    const start = sundayOf(new Date(firstDate + "T12:00:00"));
    const end = sundayOf(new Date());
    const span = Math.round((+end - +start) / (7 * 86400000)) + 1;
    const count = Math.max(26, span);
    return Array.from({ length: count }, (_, c) => Array.from({ length: 7 }, (_, r) => {
      const d = new Date(end); d.setDate(end.getDate() - (count - 1 - c) * 7 + r); return d;
    }));
  }, [period, firstDate, todayKey]);

  // Days in view (for the count and percentage)
  const days: string[] =
    period === "1W" ? week.map(key)
    : period === "All" ? allWeeks.flat().map(key).filter(d => d >= firstDate)
    : months.flatMap(m => m.weeks.flat()).filter((d): d is string => d !== null);
  const elapsed = days.filter(d => d <= todayKey).length;
  const count = days.filter(d => trained.has(d)).length;

  const first = months[0], last = months[months.length - 1];
  const firstD = new Date(firstDate + "T12:00:00");
  const range =
    period === "1W" ? "This week"
    : period === "1M" ? `${MONTHS_LONG[now.getMonth()]} ${now.getFullYear()}`
    : period === "All" ? `Since ${MONTHS[firstD.getMonth()]} ${firstD.getFullYear()}`
    : first.year === last.year ? `${first.name} – ${last.name} ${last.year}` : `${first.name} ${first.year} – ${last.name} ${last.year}`;

  const dotColor = (d: string) => trained.has(d) ? C.text : d <= todayKey ? C.faint : C.line;

  // The "All" grid opens on this week
  const allRef = useRef<ScrollView>(null);
  useEffect(() => {
    if (period === "All") setTimeout(() => allRef.current?.scrollToEnd({ animated: false }), 0);
  }, [period, allWeeks.length]);

  return (
    <View style={{ backgroundColor: C.card, borderRadius: 24, padding: 20, marginBottom: 16 }}>
      <Text style={{ fontFamily: "Sora-Bold", fontSize: 30, color: C.text, letterSpacing: -0.5 }}>
        {count} <Text style={{ fontFamily: "Sora-Medium", fontSize: 14 }}>{count === 1 ? "day" : "days"} trained</Text>
      </Text>
      <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, marginBottom: 16 }}>
        {range} · {elapsed ? Math.round((count / elapsed) * 100) : 0}% of days so far
      </Text>

      {period === "1W" && (
        <View style={{ flexDirection: "row" }}>
          {week.map(d => {
            const k = key(d);
            return (
              <View key={k} style={{ flex: 1, alignItems: "center", gap: 6 }}>
                <Text style={{ fontFamily: k === todayKey ? "Sora-SemiBold" : "Sora", fontSize: 11, color: k === todayKey ? C.text : C.muted }}>
                  {WEEKDAY_NAMES[d.getDay()]}
                </Text>
                <View style={{
                  width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center",
                  backgroundColor: dotColor(k), borderWidth: k === todayKey ? 1.5 : 0, borderColor: C.text,
                }}>
                  <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: trained.has(k) ? C.bg : k <= todayKey ? C.text : C.muted }}>
                    {d.getDate()}
                  </Text>
                </View>
              </View>
            );
          })}
        </View>
      )}

      {monthCount > 0 && (
        <View style={{ gap: 16 }}>
          {chunk(months, period === "1M" ? 1 : 3).map((row, r) => (
            <View key={r} style={{ flexDirection: "row", alignItems: "flex-start", gap: 14 }}>
              {row.map(month => (
                <View key={month.key} style={{ flex: 1, minWidth: 0 }}>
                  {period !== "1M" && (
                    <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: C.text, marginBottom: 4, paddingLeft: 1 }}>{month.name}</Text>
                  )}
                  <View style={{ flexDirection: "row", marginBottom: 2 }}>
                    {WEEKDAYS.map((w, i) => (
                      <Text key={i} style={{ flex: 1, textAlign: "center", fontFamily: "Sora", fontSize: period === "1M" ? 11 : 8, color: C.muted }}>{w}</Text>
                    ))}
                  </View>
                  {month.weeks.map((wk, w) => (
                    <View key={w} style={{ flexDirection: "row" }}>
                      {wk.map((d, i) => (
                        <View key={d ?? `blank${i}`} style={{ flex: 1, aspectRatio: 1, padding: period === "1M" ? 4 : 1.5 }}>
                          {d && (
                            <View style={{
                              flex: 1, borderRadius: 99, alignItems: "center", justifyContent: "center",
                              backgroundColor: dotColor(d), borderWidth: d === todayKey ? 1.5 : 0, borderColor: C.text,
                            }}>
                              {period === "1M" && (
                                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: trained.has(d) ? C.bg : d <= todayKey ? C.text : C.muted }}>
                                  {Number(d.slice(8))}
                                </Text>
                              )}
                            </View>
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
      )}

      {period === "All" && (
        <View style={{ flexDirection: "row" }}>
          {/* Day letters stay put while the weeks scroll */}
          <View style={{ marginTop: 16, marginRight: 4 }}>
            {WEEKDAYS.map((w, i) => (
              <Text key={i} style={{ height: 13, lineHeight: 13, fontFamily: "Sora", fontSize: 8, color: C.muted }}>{i % 2 ? w : ""}</Text>
            ))}
          </View>
          <ScrollView ref={allRef} horizontal showsHorizontalScrollIndicator={false}>
            <View>
              {/* Month labels over the week where each month starts */}
              <View style={{ flexDirection: "row", height: 16 }}>
                {allWeeks.map((col, c) => {
                  const label = c === 0 ? col[0] : col.find(d => d.getDate() === 1);
                  return (
                    <View key={c} style={{ width: 13 }}>
                      {label && (
                        <Text style={{ position: "absolute", width: 44, fontFamily: "Sora-SemiBold", fontSize: 9, color: C.muted, whiteSpace: "nowrap" } as any}>
                          {MONTHS[label.getMonth()]}{label.getMonth() === 0 || c === 0 ? ` ’${String(label.getFullYear()).slice(2)}` : ""}
                        </Text>
                      )}
                    </View>
                  );
                })}
              </View>
              <View style={{ flexDirection: "row" }}>
                {allWeeks.map((col, c) => (
                  <View key={c} style={{ width: 13 }}>
                    {col.map(d => {
                      const k = key(d);
                      return (
                        <View key={k} style={{ width: 13, height: 13, padding: 1.5 }}>
                          <View style={{
                            flex: 1, borderRadius: 3,
                            backgroundColor: k > todayKey ? "transparent" : trained.has(k) ? C.text : C.faint,
                            borderWidth: k === todayKey ? 1 : 0, borderColor: C.text,
                          }} />
                        </View>
                      );
                    })}
                  </View>
                ))}
              </View>
            </View>
          </ScrollView>
        </View>
      )}
    </View>
  );
}
