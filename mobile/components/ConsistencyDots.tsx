/** Six months at a time as small calendars (weeks Sunday to Saturday), filled on days trained.
 *  Opens on the six months ending this month; swipe (or the arrows) for earlier blocks. */
import { useEffect, useMemo, useRef, useState } from "react";
import { View, Text, ScrollView, Pressable } from "react-native";
import { ChevronLeft, ChevronRight } from "lucide-react-native";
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

const PER_PAGE = 6;
const MAX_PAGES = 10; // five years back

type Month = { key: string; name: string; year: number; weeks: (string | null)[][] };

export function ConsistencyDots() {
  const { data: workouts = [] } = useQuery<any[]>({
    queryKey: ["/api/workouts", "year"],
    queryFn: () => apiRequest("GET", "/api/workouts?limit=500"),
  });

  const now = new Date();
  const todayKey = now.toLocaleDateString("en-CA");
  const trained = useMemo(() => new Set(workouts.map((w: any) => w.date)), [workouts]);

  // Enough six-month blocks to reach the oldest workout (at least two)
  const pageCount = useMemo(() => {
    const oldest = workouts.reduce((m: string, w: any) => (w.date && w.date < m ? w.date : m), todayKey);
    const [y, mo] = oldest.split("-").map(Number);
    const monthsBack = (now.getFullYear() - y) * 12 + (now.getMonth() - (mo - 1));
    return Math.min(MAX_PAGES, Math.max(2, Math.floor(monthsBack / PER_PAGE) + 1));
  }, [workouts, todayKey]);

  // pages[0] = oldest … pages[pageCount - 1] = the six months ending this month
  const pages = useMemo(() => Array.from({ length: pageCount }, (_, p) => {
    const back = pageCount - 1 - p;
    return Array.from({ length: PER_PAGE }, (_, i): Month => {
      const d = new Date(now.getFullYear(), now.getMonth() - back * PER_PAGE - (PER_PAGE - 1) + i, 1);
      return { key: `${d.getFullYear()}-${d.getMonth()}`, name: MONTHS[d.getMonth()], year: d.getFullYear(), weeks: weeksOf(d.getFullYear(), d.getMonth()) };
    });
  }), [pageCount, todayKey]);

  // Which block is showing, counted back from the current one (so it holds when more history loads)
  const [back, setBack] = useState(0);
  const [pageW, setPageW] = useState(0);
  const scrollRef = useRef<ScrollView>(null);
  const indexOf = (b: number) => pageCount - 1 - b;
  useEffect(() => {
    if (pageW > 0) scrollRef.current?.scrollTo({ x: indexOf(back) * pageW, animated: false });
  }, [pageW, pageCount]);
  const goBack = (b: number) => {
    const next = Math.max(0, Math.min(pageCount - 1, b));
    scrollRef.current?.scrollTo({ x: indexOf(next) * pageW, animated: true });
    setBack(next);
  };

  const shown = pages[indexOf(back)] ?? pages[pages.length - 1];
  const days = shown.flatMap(m => m.weeks.flat()).filter((d): d is string => d !== null);
  const elapsed = days.filter(d => d <= todayKey).length;
  const count = days.filter(d => trained.has(d)).length;
  const first = shown[0], last = shown[PER_PAGE - 1];
  const range = first.year === last.year
    ? `${first.name} – ${last.name} ${last.year}`
    : `${first.name} ${first.year} – ${last.name} ${last.year}`;

  return (
    <View style={{ backgroundColor: C.card, borderRadius: 24, padding: 20, marginBottom: 16 }}>
      <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: "Sora-Bold", fontSize: 30, color: C.text, letterSpacing: -0.5 }}>
            {count} <Text style={{ fontFamily: "Sora-Medium", fontSize: 14 }}>{count === 1 ? "day" : "days"} trained</Text>
          </Text>
          <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, marginBottom: 16 }}>
            {range} · {elapsed ? Math.round((count / elapsed) * 100) : 0}% of days{back === 0 ? " so far" : ""}
          </Text>
        </View>
        {/* Arrows for mouse users; touch users can swipe */}
        <View style={{ flexDirection: "row", gap: 6, paddingTop: 8 }}>
          <Pressable onPress={() => goBack(back + 1)} disabled={back >= pageCount - 1} hitSlop={8} accessibilityLabel="Earlier months"
            style={({ pressed }) => ({ padding: 4, opacity: back >= pageCount - 1 ? 0.25 : pressed ? 0.5 : 1 })}>
            <ChevronLeft size={18} color={C.text} />
          </Pressable>
          <Pressable onPress={() => goBack(back - 1)} disabled={back === 0} hitSlop={8} accessibilityLabel="Later months"
            style={({ pressed }) => ({ padding: 4, opacity: back === 0 ? 0.25 : pressed ? 0.5 : 1 })}>
            <ChevronRight size={18} color={C.text} />
          </Pressable>
        </View>
      </View>

      <View onLayout={e => setPageW(e.nativeEvent.layout.width)}>
        <ScrollView
          ref={scrollRef}
          horizontal pagingEnabled
          showsHorizontalScrollIndicator={false}
          scrollEventThrottle={16}
          onScroll={e => {
            if (!pageW) return;
            const b = pageCount - 1 - Math.round(e.nativeEvent.contentOffset.x / pageW);
            if (b !== back) setBack(Math.max(0, Math.min(pageCount - 1, b)));
          }}
        >
          {pageW > 0 && pages.map(page => (
            <View key={page[0].key} style={{ width: pageW, gap: 16 }}>
              {chunk(page, 3).map((row, r) => (
                <View key={r} style={{ flexDirection: "row", alignItems: "flex-start", gap: 14 }}>
                  {row.map(month => (
                    <View key={month.key} style={{ flex: 1, minWidth: 0 }}>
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
          ))}
        </ScrollView>
      </View>
    </View>
  );
}
