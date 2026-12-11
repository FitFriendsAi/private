/**
 * Workout calendar read top to bottom (earlier → later). The box shows the
 * last two months with the current month at the bottom; scrolling up inside
 * it loads earlier months.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { View, Text, ScrollView, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { C, inkA } from "@/lib/theme";

const MONTH_ABBR = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const STEP = 3; // months added each time the top is reached

export function WorkoutCalendar({ workouts, today }: { workouts: { date: string; name?: string | null }[]; today: string }) {
  // Every month from the first workout (or last month) through this month, oldest first
  const months = useMemo(() => {
    const byMonth: Record<string, Record<number, string>> = {};
    for (const w of workouts) {
      const ym = w.date.substring(0, 7), day = parseInt(w.date.split("-")[2]);
      (byMonth[ym] ??= {})[day] ??= w.name || "Workout";
    }
    const [ty, tm] = today.split("-").map(Number);
    const first = Object.keys(byMonth).sort()[0];
    let [y, m] = first && first < today.substring(0, 7) ? first.split("-").map(Number) : [tm === 1 ? ty - 1 : ty, tm === 1 ? 12 : tm - 1];
    const out: { ym: string; year: number; month: number; daysInMonth: number; firstDay: number; byDay: Record<number, string> }[] = [];
    while (y < ty || (y === ty && m <= tm)) {
      const ym = `${y}-${String(m).padStart(2, "0")}`;
      out.push({ ym, year: y, month: m, daysInMonth: new Date(y, m, 0).getDate(), firstDay: new Date(y, m - 1, 1).getDay(), byDay: byMonth[ym] ?? {} });
      if (++m > 12) { m = 1; y++; }
    }
    return out;
  }, [workouts, today]);

  // Two months fill the box; a few earlier ones sit above so there is something to scroll up to
  const [count, setCount] = useState(2 + STEP);
  const shown = months.slice(-count);
  const more = months.length > count;

  // Box height = the last two months (re-measured as layout settles)
  const heights = useRef<Record<string, number>>({});
  const [boxH, setBoxH] = useState<number | null>(null);
  const onMonthLayout = (ym: string, h: number) => {
    heights.current[ym] = h;
    const last2 = months.slice(-2).map(x => heights.current[x.ym]);
    if (last2.every(v => v)) {
      const sum = Math.round(last2.reduce((a, b) => a + b, 0));
      setBoxH(prev => (prev === sum ? prev : sum));
    }
  };

  // Keep the view anchored when earlier months are added above
  const ref = useRef<ScrollView>(null);
  const y = useRef(0), contentH = useRef(0), contentHBefore = useRef(0), adding = useRef(false), placed = useRef(false);
  // Start at the bottom once the box has its height
  const toBottom = () => {
    if (boxH == null || placed.current) return;
    // Retry briefly: the box may still be getting its height (or the page sliding in)
    let n = 0;
    const tick = () => {
      ref.current?.scrollToEnd({ animated: false });
      if (++n < 6) setTimeout(tick, 60); else placed.current = true;
    };
    tick();
  };
  useEffect(toBottom, [boxH]); // eslint-disable-line react-hooks/exhaustive-deps
  const onContentSize = (_w: number, h: number) => {
    if (adding.current && placed.current) { ref.current?.scrollTo({ y: y.current + (h - contentHBefore.current), animated: false }); adding.current = false; }
    contentH.current = h;
  };
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    y.current = e.nativeEvent.contentOffset.y;
    if (y.current < 60 && more && !adding.current && placed.current) {
      adding.current = true;
      contentHBefore.current = contentH.current;
      setCount(c => Math.min(months.length, c + STEP));
    }
  };

  return (
    <View>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", marginBottom: 14 }}>
        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: inkA(0.4), letterSpacing: 0.6 }}>WORKOUT CALENDAR</Text>
        {months.length > 2 && <Text style={{ fontFamily: "Sora-Medium", fontSize: 11, color: inkA(0.4) }}>↑ Scroll up for earlier months</Text>}
      </View>
      <ScrollView
        ref={ref}
        style={{ height: boxH ?? undefined }}
        nestedScrollEnabled
        onLayout={toBottom}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={32}
        onScroll={onScroll}
        onContentSizeChange={onContentSize}
      >
        {shown.map(({ ym, year, month, daysInMonth, firstDay, byDay }) => (
          <View key={ym} onLayout={e => onMonthLayout(ym, e.nativeEvent.layout.height)} style={{ paddingBottom: 22 }}>
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text, marginBottom: 10 }}>{MONTH_ABBR[month - 1]} {year}</Text>
            <View style={{ flexDirection: "row", marginBottom: 4 }}>
              {["S","M","T","W","T","F","S"].map((d, i) => (
                <View key={i} style={{ flex: 1, alignItems: "center" }}>
                  <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 9, color: inkA(0.35) }}>{d}</Text>
                </View>
              ))}
            </View>
            <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
              {Array.from({ length: firstDay }).map((_, i) => <View key={`b${i}`} style={{ width: "14.28%" }} />)}
              {Array.from({ length: daysInMonth }, (_, i) => i + 1).map(day => {
                const ds = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
                const name = byDay[day];
                const isToday = ds === today;
                const future = ds > today;
                return (
                  <View key={day} style={{ width: "14.28%", alignItems: "center", marginBottom: 7 }}>
                    <View style={{
                      width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center",
                      backgroundColor: name ? C.text : "transparent",
                      borderWidth: isToday && !name ? 1 : 0, borderColor: inkA(0.3),
                    }}>
                      <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 10, color: name ? C.bg : isToday ? C.text : inkA(future ? 0.2 : 0.45) }}>{day}</Text>
                    </View>
                    {name ? (
                      <Text numberOfLines={1} style={{ fontFamily: "Sora", fontSize: 7, color: inkA(0.55), textAlign: "center", marginTop: 2, width: "100%" }}>{name}</Text>
                    ) : null}
                  </View>
                );
              })}
            </View>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
