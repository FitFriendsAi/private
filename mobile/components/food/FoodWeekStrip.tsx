/**
 * Food Log week strip: Sun–Sat, tap a day to open its log. Swipe (or use the
 * arrows) for earlier weeks. Days with food logged get a filled circle and
 * their calories underneath.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { View, Text, Pressable, ScrollView } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react-native";
import { apiRequest } from "@/lib/api";
import { C } from "@/lib/theme";

const WEEKS_BACK = 13;
const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SHORT_MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const FOOD_HISTORY_DAYS = 92;

type DayTotal = { date: string; calories: number; logged?: boolean };
const isLogged = (d: DayTotal | undefined) => !!d && (d.logged ?? d.calories > 0);
const kcalShort = (n: number) => (n >= 10_000 ? `${Math.round(n / 1000)}k` : n.toLocaleString());

export function FoodWeekStrip({ selected, today, onSelect }: { selected: string; today: string; onSelect: (date: string) => void }) {
  const { data: history = [] } = useQuery<DayTotal[]>({
    queryKey: ["/api/food-log/history", FOOD_HISTORY_DAYS],
    queryFn: () => apiRequest("GET", `/api/food-log/history?days=${FOOD_HISTORY_DAYS}`),
  });
  const byDate = useMemo(() => new Map(history.map(d => [d.date, d])), [history]);

  // weeks[0] = oldest … weeks[WEEKS_BACK - 1] = this week
  const weeks = useMemo(() => {
    const sun = new Date(today + "T12:00:00"); sun.setDate(sun.getDate() - sun.getDay());
    return Array.from({ length: WEEKS_BACK }, (_, k) => DAY_LABELS.map((label, i) => {
      const d = new Date(sun); d.setDate(sun.getDate() - (WEEKS_BACK - 1 - k) * 7 + i);
      return { label, date: d.toLocaleDateString("en-CA"), dayNum: d.getDate(), month: d.getMonth() };
    }));
  }, [today]);

  const pageOf = (date: string) => { const i = weeks.findIndex(w => w[0].date <= date && date <= w[6].date); return i < 0 ? WEEKS_BACK - 1 : i; };
  const scrollRef = useRef<ScrollView>(null);
  const [rowW, setRowW] = useState(0);
  const [page, setPage] = useState(() => pageOf(selected));
  useEffect(() => {
    if (rowW > 0) scrollRef.current?.scrollTo({ x: page * rowW, animated: false });
  }, [rowW]); // eslint-disable-line react-hooks/exhaustive-deps
  // Follow the selected day if it changes from elsewhere
  useEffect(() => { const p = pageOf(selected); if (p !== page) goTo(p); }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps
  const goTo = (p: number) => {
    const next = Math.max(0, Math.min(WEEKS_BACK - 1, p));
    scrollRef.current?.scrollTo({ x: next * rowW, animated: true });
    setPage(next);
  };

  const week = weeks[page];
  const first = week[0], last = week[6];
  const range = first.month === last.month
    ? `${SHORT_MONTH[first.month]} ${first.dayNum} – ${last.dayNum}`
    : `${SHORT_MONTH[first.month]} ${first.dayNum} – ${SHORT_MONTH[last.month]} ${last.dayNum}`;
  const title = page === WEEKS_BACK - 1 ? "This week" : page === WEEKS_BACK - 2 ? "Last week" : range;
  const loggedDays = week.map(d => byDate.get(d.date)).filter((d): d is DayTotal => isLogged(d) && d!.calories > 0);
  const avg = loggedDays.length ? Math.round(loggedDays.reduce((s, d) => s + d.calories, 0) / loggedDays.length) : 0;

  return (
    <View style={{ marginBottom: 16, marginHorizontal: -4 }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 4, marginBottom: 6 }}>
        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text }}>{title}</Text>
        <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, marginLeft: 8 }}>
          {avg ? `avg ${avg.toLocaleString()} kcal` : "nothing logged"}
        </Text>
        <View style={{ flex: 1 }} />
        <Pressable onPress={() => goTo(page - 1)} disabled={page === 0} hitSlop={8} accessibilityLabel="Previous week"
          style={({ pressed }) => ({ padding: 4, opacity: page === 0 ? 0.25 : pressed ? 0.5 : 1 })}>
          <ChevronLeft size={18} color={C.text} />
        </Pressable>
        <Pressable onPress={() => goTo(page + 1)} disabled={page === WEEKS_BACK - 1} hitSlop={8} accessibilityLabel="Next week"
          style={({ pressed }) => ({ padding: 4, marginLeft: 6, opacity: page === WEEKS_BACK - 1 ? 0.25 : pressed ? 0.5 : 1 })}>
          <ChevronRight size={18} color={C.text} />
        </Pressable>
      </View>

      <View onLayout={e => setRowW(e.nativeEvent.layout.width)}>
        <ScrollView ref={scrollRef} horizontal pagingEnabled showsHorizontalScrollIndicator={false} scrollEventThrottle={16}
          onScroll={e => { if (rowW > 0) { const p = Math.round(e.nativeEvent.contentOffset.x / rowW); if (p !== page) setPage(Math.max(0, Math.min(WEEKS_BACK - 1, p))); } }}>
          {rowW > 0 && weeks.map(days => (
            <View key={days[0].date} style={{ width: rowW, flexDirection: "row", gap: 2 }}>
              {days.map(day => {
                const isSel = day.date === selected;
                const isToday = day.date === today;
                const isFuture = day.date > today;
                const t = byDate.get(day.date);
                const logged = isLogged(t);
                return (
                  <Pressable key={day.date} disabled={isFuture} onPress={() => onSelect(day.date)}
                    accessibilityLabel={`${day.label} ${SHORT_MONTH[day.month]} ${day.dayNum}${logged ? `, ${t!.calories} calories` : ""}`}
                    accessibilityState={{ selected: isSel }}
                    style={({ pressed }) => ({
                      flex: 1, alignItems: "center", paddingTop: 8, paddingBottom: 7, borderRadius: 14,
                      backgroundColor: isSel ? C.card : "transparent", borderWidth: 1, borderColor: isSel ? C.line : "transparent",
                      opacity: isFuture ? 0.4 : pressed ? 0.7 : 1,
                    })}>
                    <Text style={{ fontFamily: isSel || isToday ? "Sora-SemiBold" : "Sora", fontSize: 12, color: isSel || isToday ? C.text : C.muted }}>
                      {isToday ? "Today" : day.label}
                    </Text>
                    <View style={{ width: 30, height: 30, borderRadius: 15, marginTop: 5, alignItems: "center", justifyContent: "center", backgroundColor: logged ? C.text : "transparent" }}>
                      <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: logged ? C.bg : isFuture ? C.muted : C.text }}>{day.dayNum}</Text>
                    </View>
                    <Text numberOfLines={1} style={{ fontFamily: "Sora-Medium", fontSize: 9, color: C.text2, marginTop: 4, height: 12 }}>
                      {logged && t!.calories > 0 ? kcalShort(t!.calories) : ""}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </ScrollView>
      </View>
    </View>
  );
}
