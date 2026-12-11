import { useState, useRef, useCallback, useMemo, useEffect } from "react";
import { useRouter, useFocusEffect } from "expo-router";
import { ScrollView, View, Text, Pressable, Modal, TextInput, Platform, Alert, Animated, Dimensions, StatusBar, Easing } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api";
import { useAuth } from "@/hooks/use-auth";
import { useTheme } from "@/hooks/use-theme";
import { useHealth } from "@/hooks/use-health";
import { todayStr, gramsToLbs, mlToOz, ozToMl, nowTimeStr, timeStrToISO, fmtTime, formatDate } from "@/lib/utils";
import {
  Droplets, Pill, Flame, ChevronRight, Sparkles, Trash2, Scale, Plus, Minus, TrendingDown, TrendingUp, Dumbbell,
} from "lucide-react-native";
import Svg, { Circle, Polyline, Line as SvgLine } from "react-native-svg";
const AnimatedPolyline = Animated.createAnimatedComponent(Polyline);
import { ExpandCardModal } from "@/components/ExpandCardModal";
import { MacroExpandModal } from "@/components/MacroExpandModal";
import { CelebrationModal } from "@/components/CelebrationModal";
import { loadDrafts } from "@/components/workout/draft";
import { buildChartBars, type ChartBar } from "@/lib/chart-utils";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { C, inkA, paperA, isDark } from "@/lib/theme";
import { Ring } from "@/components/ui/Ring";
import { BalunceMark } from "@/components/brand/BalunceLogo";

const STREAK_MILESTONES = [3, 7, 14, 30, 60, 100, 365];
const LAST_CELEBRATED_STREAK_KEY = "lastCelebratedStreak";

const HR_RED = C.danger;

// ── Accent colours (match web CSS vars) ─────────────────────────
const LIME  = C.text;
const PINK  = C.text;
const BLUE  = C.text2;
const PURPLE = C.muted;

// Large numerals.
const DOT: object = { fontFamily: "Sora-SemiBold" };

const DAY_NAMES  = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
const MONTH_ABBR = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];


// ── Small metric card ────────────────────────────────────────────
function Tile({ title, Icon, value, unit, onPress, children }: {
  title: string; Icon: any; value: string; unit: string; onPress: () => void; children: React.ReactNode;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => ({ flex: 1, backgroundColor: C.card, borderRadius: 22, padding: 16, opacity: pressed ? 0.85 : 1 })}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 7, marginBottom: 18 }}>
        <Icon size={15} color={C.text} />
        <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: C.text }}>{title}</Text>
      </View>
      <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: 6 }}>
        <View style={{ flexShrink: 1 }}>
          <Text style={{ fontFamily: "Sora-Bold", fontSize: 22, color: C.text }} numberOfLines={1}>{value}</Text>
          <Text style={{ fontFamily: "Sora", fontSize: 10, color: C.muted }} numberOfLines={1}>{unit}</Text>
        </View>
        {children}
      </View>
    </Pressable>
  );
}

// ── Weight sparkline ─────────────────────────────────────────────
function WeightSparkline({
  measurements,
  color = C.bg,
  w = 100,
  h = 44,
}: {
  measurements: any[];
  color?: string;
  w?: number;
  h?: number;
}) {
  const pts = [...measurements].reverse().slice(-12);
  const pad = 4;

  // Not enough data — show a flat dashed placeholder
  if (pts.length < 2) {
    const midY = h / 2;
    return (
      <Svg width={w} height={h}>
        <SvgLine
          x1={pad} y1={midY} x2={w - pad} y2={midY}
          stroke={color} strokeWidth="1.5"
          strokeDasharray="4,4" opacity={0.35}
        />
        {pts.length === 1 && (
          <Circle
            cx={(w - pad * 2) / 2 + pad} cy={midY}
            r={3} fill={color} opacity={0.6}
          />
        )}
      </Svg>
    );
  }

  const values = pts.map((m: any) => gramsToLbs(m.weightGrams));
  const minV   = Math.min(...values) - 2;
  const maxV   = Math.max(...values) + 2;
  const range  = maxV - minV || 1;
  const points = values.map((v, i) => ({
    x: pad + (i / (values.length - 1)) * (w - pad * 2),
    y: pad + ((maxV - v) / range)      * (h - pad * 2),
  }));
  const last = points[points.length - 1];
  return (
    <Svg width={w} height={h}>
      <Polyline
        points={points.map(p => `${p.x},${p.y}`).join(" ")}
        fill="none" stroke={color} strokeWidth="2"
        strokeLinejoin="round" strokeLinecap="round" opacity={0.7}
      />
      <Circle cx={last.x} cy={last.y} r={3.5} fill={color} opacity={0.9} />
    </Svg>
  );
}

// ── Helpers ──────────────────────────────────────────────────────
function getGreeting() {
  const h = new Date().getHours();
  if (h < 12) return "GOOD MORNING";
  if (h < 17) return "GOOD AFTERNOON";
  return "GOOD EVENING";
}
function relativeDate(dateStr: string): string {
  const days = Math.floor((Date.now() - new Date(dateStr + "T00:00:00").getTime()) / 86400000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return `${days}d ago`;
}

// ── Main component ───────────────────────────────────────────────
export default function DashboardScreen() {
  const today = todayStr(); // recomputed on every render so date resets correctly at midnight
  const { user }               = useAuth();
  const { palette }            = useTheme();
  const qc                     = useQueryClient();
  const router                 = useRouter();
  const health                 = useHealth();

  // ── Queries ──
  const { data: targets, isFetched: targetsFetched } = useQuery<any>({ queryKey: ["/api/targets"],     queryFn: () => apiRequest("GET", "/api/targets") });
  const { data: foodLog    = [] }  = useQuery<any[]>({ queryKey: ["/api/food-log",  today], queryFn: () => apiRequest("GET", `/api/food-log?date=${today}`) });
  const { data: water      = [] }  = useQuery<any[]>({ queryKey: ["/api/water",     today], queryFn: () => apiRequest("GET", `/api/water?date=${today}`) });
  const { data: supplements = [] } = useQuery<any[]>({ queryKey: ["/api/supplements", today], queryFn: () => apiRequest("GET", `/api/supplements?date=${today}`) });
  const { data: goals       = [] } = useQuery<any[]>({ queryKey: ["/api/goals"],    queryFn: () => apiRequest("GET", "/api/goals") });
  const { data: coachPlan } = useQuery<any | null>({ queryKey: ["/api/goals/ai-plan"], queryFn: () => apiRequest("GET", "/api/goals/ai-plan") });
  const { data: measurements = [] }= useQuery<any[]>({ queryKey: ["/api/measurements"], queryFn: () => apiRequest("GET", "/api/measurements") });
  const { data: recentWorkouts = [] } = useQuery<any[]>({ queryKey: ["/api/workouts"], queryFn: () => apiRequest("GET", "/api/workouts?limit=35") });
  const [drafts, setDrafts] = useState(loadDrafts);
  useFocusEffect(useCallback(() => { setDrafts(loadDrafts()); }, []));

  const { data: activeRoutine } = useQuery<any>({ queryKey: ["/api/routine/active"], queryFn: () => apiRequest("GET", "/api/routine/active") });

  // ── Expand-card state (open + period per card) ──────────────────
  const [creatOpen,    setCreatOpen]    = useState(false);
  const [creatPeriod,  setCreatPeriod]  = useState<7 | 30 | 90>(30);
  const [creatSelectedIdx, setCreatSelectedIdx] = useState<number | null>(null);
  const [weightOpen,   setWeightOpen]   = useState(false);
  // Workouts detail page (opened from the Streak tile)
  const [workoutOpen,   setWorkoutOpen]   = useState(false);
  const [workoutPeriod, setWorkoutPeriod] = useState<7 | 30 | 90>(30);
  const { data: workoutHistory = [] } = useQuery<any[]>({
    queryKey: ["/api/workouts", "expanded"],
    queryFn:  () => apiRequest("GET", "/api/workouts?limit=200"),
    enabled:  workoutOpen,
  });
  // Calories detail page
  const [calOpen,      setCalOpen]      = useState(false);
  const [calPeriod,    setCalPeriod]    = useState<7 | 30 | 90>(30);
  const { data: calHistory = [] } = useQuery<{ date: string; calories: number; logged?: boolean }[]>({
    queryKey: ["/api/food-log/history", calPeriod],
    queryFn:  () => apiRequest("GET", `/api/food-log/history?days=${calPeriod}`),
    enabled:  calOpen,
  });
  // Macro detail page (opens on all three macros)
  const [macroOpen,    setMacroOpen]    = useState(false);
  const [macrosPeriod, setMacrosPeriod] = useState<7 | 30 | 90>(30);
  const { data: macroHistory = [] } = useQuery<{ date: string; calories: number; protein: number; carbs: number; fat: number; logged?: boolean }[]>({
    queryKey: ["/api/food-log/history", macrosPeriod],
    queryFn:  () => apiRequest("GET", `/api/food-log/history?days=${macrosPeriod}`),
    enabled:  macroOpen,
  });
  const [weightPeriod, setWeightPeriod] = useState<7 | 30 | 90>(30);
  const [streakCelebration, setStreakCelebration] = useState<number | null>(null);

  // History queries (enabled only when respective modal is open)
  const { data: creatHistory = [] } = useQuery<{ date: string; totalG: number }[]>({
    queryKey: ["/api/supplements/history", creatPeriod],
    queryFn:  () => apiRequest("GET", `/api/supplements/history?days=${creatPeriod}&supplement=creatine`),
    enabled:  creatOpen,
  });
  // ── Derived values ──
  const totals = foodLog.reduce((acc: any, e: any) => ({
    calories: acc.calories + (e.caloriesActual ?? 0),
    protein:  acc.protein  + (e.proteinActual  ?? 0),
    carbs:    acc.carbs    + (e.carbsActual    ?? 0),
    fat:      acc.fat      + (e.fatActual      ?? 0),
  }), { calories: 0, protein: 0, carbs: 0, fat: 0 });

  const targetWaterOz = mlToOz(targets?.waterMl ?? 2500);
  const targetCups    = Math.max(Math.round(targetWaterOz / 8), 8);

  const creatineGrams = supplements
    .filter((s: any) => s.supplement === "creatine")
    .reduce((sum: number, s: any) => sum + (s.amountG ?? 0), 0);
  const creatineDone  = creatineGrams >= 5;

  const calTarget = targets?.calories ?? 2200;
  const calPct    = Math.min(totals.calories / calTarget, 1);

  const latestWeight = measurements[0];
  const prevWeight   = measurements.find((_: any, i: number, arr: any[]) => {
    const daysAgo = (Date.now() - new Date(arr[i].date + "T00:00:00").getTime()) / 86400000;
    return daysAgo >= 6;
  });
  const weeklyChange = latestWeight && prevWeight
    ? gramsToLbs(latestWeight.weightGrams) - gramsToLbs(prevWeight.weightGrams)
    : null;

  // Pre-compute chart bars for each expand modal
  const creatBars   = useMemo(() => buildChartBars(creatHistory.map(d => ({ date: d.date, value: d.totalG })), creatPeriod), [creatHistory, creatPeriod]);
  const creatBarMax = Math.max(...creatBars.map(b => b.value), 10, 1);

  // ── Creatine log: which date is currently shown in the dose list ──
  const selectedCreatDate = (creatPeriod !== 90 && creatSelectedIdx !== null && creatBars[creatSelectedIdx]?.date)
    ? creatBars[creatSelectedIdx]!.date as string
    : today;

  const { data: selectedDateSupplements = [] } = useQuery<any[]>({
    queryKey: ["/api/supplements", selectedCreatDate],
    queryFn:  () => apiRequest("GET", `/api/supplements?date=${selectedCreatDate}`),
    enabled:  creatOpen && selectedCreatDate !== today,
  });

  const creatLogEntries = (selectedCreatDate === today ? supplements : selectedDateSupplements)
    .filter((s: any) => s.supplement === "creatine");
  const calBars   = useMemo(() => buildChartBars(calHistory.map(d => ({ date: d.date, value: d.calories, logged: d.logged })), calPeriod), [calHistory, calPeriod]);
  const calBarMax = Math.max(...calBars.map(b => b.value), calTarget, 1);
  // Averages leave out today (still in progress) and days with nothing logged (missed logging).
  // A day the user marked as "didn't eat" is logged, at 0.
  const calLogged = calBars.filter(b => (b.logged ?? b.value > 0) && !b.isToday);
  const calAvg    = calLogged.length ? Math.round(calLogged.reduce((s, b) => s + b.value, 0) / calLogged.length) : 0;
  const weightBars  = useMemo(() => buildChartBars(
    [...measurements].reverse().map((m: any) => ({ date: m.date, value: gramsToLbs(m.weightGrams) })),
    weightPeriod,
    { rawPoints: weightPeriod === 90, interpolate: true },
  ), [measurements, weightPeriod]);
  const weightBarMax = Math.max(...weightBars.map(b => b.value), 1);
  const weightBarMin = Math.min(...weightBars.filter(b => b.value > 0).map(b => b.value), weightBarMax);
  // Tight axis bounds: pad 2 lbs above and below the actual range (min 5 lb spread)
  const weightAxisSpread = Math.max(weightBarMax - weightBarMin, 5);
  const weightAxisMax    = Math.ceil(weightBarMax  + Math.max(weightAxisSpread * 0.08, 1));
  const weightAxisMin    = Math.max(0, Math.floor(weightBarMin - Math.max(weightAxisSpread * 0.08, 1)));

  const workoutDates = new Set(recentWorkouts.map((w: any) => w.date));

  // ── Workouts page: sessions per day (7/30 days) or per week (90 days) ──
  const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
  const workoutBars = useMemo((): ChartBar[] => {
    const now = new Date();
    const cutoff = new Date(now); cutoff.setDate(now.getDate() - (workoutPeriod - 1));
    const cutoffStr = ymd(cutoff);
    const byDate: Record<string, number> = {};
    workoutHistory.filter(w => w.date >= cutoffStr).forEach(w => { byDate[w.date] = (byDate[w.date] ?? 0) + 1; });
    if (workoutPeriod === 90) {
      const start = new Date(now); start.setDate(now.getDate() - 89);
      const bars: ChartBar[] = [];
      let total = 0, first: Date | null = null, prevMonth = -1;
      for (let i = 0; i < 90; i++) {
        const d = new Date(start); d.setDate(start.getDate() + i);
        if (!first) first = d;
        total += byDate[ymd(d)] ?? 0;
        if ((i + 1) % 7 === 0 || i === 89) {
          const month = first.getMonth();
          bars.push({ value: total, label: MONTH_ABBR[month], showLabel: month !== prevMonth, isToday: false });
          prevMonth = month; total = 0; first = null;
        }
      }
      return bars;
    }
    return buildChartBars(Object.entries(byDate).map(([date, value]) => ({ date, value })), workoutPeriod);
  }, [workoutHistory, workoutPeriod]);
  const workoutBarMax = Math.max(...workoutBars.map(b => b.value), 1);
  const workoutSessions = workoutBars.reduce((s, b) => s + b.value, 0);
  const workoutThisWeek = useMemo(() => {
    const d = new Date(); d.setDate(d.getDate() - 6);
    return workoutHistory.filter(w => w.date >= ymd(d)).length;
  }, [workoutHistory]);
  // Month-by-month calendar, newest first (always includes this month)
  const workoutMonths = useMemo(() => {
    const byMonth: Record<string, Record<number, string>> = {};
    workoutHistory.forEach(w => {
      const ym = w.date.substring(0, 7), day = parseInt(w.date.split("-")[2]);
      (byMonth[ym] ??= {})[day] ??= w.name || "Workout";
    });
    byMonth[ymd(new Date()).substring(0, 7)] ??= {};
    return Object.keys(byMonth).sort().reverse().map(ym => {
      const [year, month] = ym.split("-").map(Number);
      return { ym, year, month, daysInMonth: new Date(year, month, 0).getDate(), firstDay: new Date(year, month - 1, 1).getDay(), byDay: byMonth[ym] };
    });
  }, [workoutHistory]);

  // Streak — use local date to match how workouts are stored
  let streak = 0;
  for (let i = 0; i <= 60; i++) {
    const d = new Date(); d.setDate(d.getDate() - i);
    const ds = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
    if (workoutDates.has(ds)) streak++;
    else if (i > 0) break;
  }

  // Streak milestone celebration
  useEffect(() => {
    if (!STREAK_MILESTONES.includes(streak)) return;
    (async () => {
      const stored = await AsyncStorage.getItem(LAST_CELEBRATED_STREAK_KEY);
      const last = stored ? parseInt(stored, 10) : 0;
      if (streak > last) {
        setStreakCelebration(streak);
        await AsyncStorage.setItem(LAST_CELEBRATED_STREAK_KEY, String(streak));
      }
    })();
  }, [streak]);

  const activeGoals = (goals as any[]).filter((g: any) => g.isActive);

  // ── Off-track nudge computation ──────────────────────────────────
  const offTrackNudge = useMemo(() => {
    // Find active weight goals with deadlines
    const weightGoals = activeGoals.filter((g: any) =>
      (g.type === "weight_loss" || g.type === "weight_gain") && g.deadline
    );
    if (weightGoals.length === 0 || measurements.length < 2) return null;

    // Find two measurements at least 7 days apart
    const sorted = [...measurements].sort((a: any, b: any) =>
      new Date(b.date).getTime() - new Date(a.date).getTime()
    );
    const newest = sorted[0];
    const older = sorted.find((m: any) => {
      const daysDiff = (new Date(newest.date).getTime() - new Date(m.date).getTime()) / 86400000;
      return daysDiff >= 7;
    });
    if (!older) return null;

    const daysDiff = (new Date(newest.date).getTime() - new Date(older.date).getTime()) / 86400000;
    const changeLbs = (newest.weightGrams - older.weightGrams) / 453.592;
    const actualRatePerWeek = (changeLbs / daysDiff) * 7;

    for (const goal of weightGoals) {
      const targetLbs = goal.targetValue / 453.592;
      const startLbs = goal.startValue ? goal.startValue / 453.592 : null;
      if (!startLbs) continue;

      const daysLeft = (new Date(goal.deadline).getTime() - Date.now()) / 86400000;
      if (daysLeft <= 0) continue;

      const weeksLeft = daysLeft / 7;
      const remainingLbs = targetLbs - (newest.weightGrams / 453.592);
      if (weeksLeft <= 0) continue;

      const requiredRatePerWeek = remainingLbs / weeksLeft;
      if (Math.abs(requiredRatePerWeek) < 0.01) continue;

      // Off-track: actual rate < 50% of required rate
      const actualAbsolute = Math.abs(actualRatePerWeek);
      const requiredAbsolute = Math.abs(requiredRatePerWeek);
      const isBehind = goal.type === "weight_loss"
        ? actualRatePerWeek > -requiredAbsolute * 0.5
        : actualRatePerWeek < requiredAbsolute * 0.5;

      if (isBehind) {
        return {
          actualRate: Math.abs(actualRatePerWeek).toFixed(1),
          requiredRate: Math.abs(requiredRatePerWeek).toFixed(1),
          goalType: goal.type as "weight_loss" | "weight_gain",
        };
      }
    }
    return null;
  }, [activeGoals, measurements]);
  // ── Water: display count straight from server query ─────────────
  const waterCups = Math.round(
    mlToOz(water.reduce((s: number, e: any) => s + (e.amountMl ?? 0), 0)) / 8
  );

  // ── Mutations ──
  // Simple fire-and-refetch — no optimistic updates, no delta state.
  // Localhost round-trips are fast enough that the brief refresh is invisible.
  const addWater = useMutation({
    mutationFn: () =>
      apiRequest("POST", "/api/water", { date: today, amountMl: ozToMl(8) }),
    onSuccess: () => {
      if (health.authorized) health.writeWater(0.2366); // 8 oz ≈ 0.2366 L
    },
    onError:   (e: any) => console.error("❌ addWater failed:", e?.message ?? e),
    onSettled: () => qc.invalidateQueries({ queryKey: ["/api/water", today] }),
  });

  const removeWater = useMutation({
    mutationFn: (entryId: number) =>
      apiRequest("DELETE", `/api/water/${entryId}`),
    onSuccess: () => console.log("✅ water removed"),
    onError:   (e: any) => console.error("❌ removeWater failed:", e?.message ?? e),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["/api/water"] });
      qc.invalidateQueries({ queryKey: ["/api/water/history"] });
    },
  });

  // ── Water custom-time log ────────────────────────────────────────
  const [waterTimeOpen,  setWaterTimeOpen]  = useState(false);
  const [waterTimeStr,   setWaterTimeStr]   = useState(nowTimeStr);
  const [waterTimeOz,    setWaterTimeOz]    = useState("8");

  const addWaterAtTime = useMutation({
    mutationFn: (date: string) => apiRequest("POST", "/api/water", {
      date, amountMl: ozToMl(parseFloat(waterTimeOz) || 8),
      loggedAt: timeStrToISO(waterTimeStr, date),
    }),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["/api/water"] });
      qc.invalidateQueries({ queryKey: ["/api/water/history"] });
      setWaterTimeOpen(false);
    },
  });

  // ── Water history expanded view ──────────────────────────────────
  const [waterOpen,    setWaterOpen]    = useState(false);
  const [waterPeriod,  setWaterPeriod]  = useState<7 | 30 | 90>(30);
  const [chartWidth,        setChartWidth]        = useState(0);
  const [waterSelectedIdx,  setWaterSelectedIdx]  = useState<number | null>(null);
  const expandAnim   = useRef(new Animated.Value(0)).current;
  const contentAnim  = useRef(new Animated.Value(0)).current;
  const lineAnim     = useRef(new Animated.Value(0)).current;
  const insets = useSafeAreaInsets();
  const { width: SW, height: SH } = Dimensions.get("window");

  const { data: waterHistory = [] } = useQuery<{ date: string; totalMl: number }[]>({
    queryKey: ["/api/water/history", waterPeriod],
    queryFn:  () => apiRequest("GET", `/api/water/history?days=${waterPeriod}`),
    enabled:  waterOpen,
  });

  const openWaterHistory = useCallback(() => {
    setWaterOpen(true);
    expandAnim.setValue(0);
    contentAnim.setValue(0);
    Animated.sequence([
      Animated.spring(expandAnim, { toValue: 1, useNativeDriver: true, tension: 60, friction: 12 }),
      Animated.timing(contentAnim, { toValue: 1, duration: 180, useNativeDriver: true }),
    ]).start();
  }, [expandAnim, contentAnim]);

  const closeWaterHistory = useCallback(() => {
    Animated.parallel([
      Animated.timing(contentAnim, { toValue: 0, duration: 120, useNativeDriver: true }),
      Animated.timing(expandAnim,  { toValue: 0, duration: 250, useNativeDriver: true }),
    ]).start(() => setWaterOpen(false));
  }, [expandAnim, contentAnim]);

  // Derived water history stats
  const historyWithMl   = waterHistory.map(d => ({ ...d, cups: Math.round(mlToOz(Number(d.totalMl)) / 8) }));
  // Stats cover only the selected period, by the phone's own date (the server may send an extra day)
  const waterFrom       = (() => { const d = new Date(); d.setDate(d.getDate() - (waterPeriod - 1)); return d.toLocaleDateString("en-CA"); })();
  const waterInPeriod   = historyWithMl.filter(d => d.date >= waterFrom && d.date <= today && d.cups > 0);
  // Average leaves out today (still in progress) and days with nothing logged
  const waterPastDays   = waterInPeriod.filter(d => d.date !== today);
  const avgCups         = waterPastDays.length
    ? Math.round(waterPastDays.reduce((s, d) => s + d.cups, 0) / waterPastDays.length)
    : 0;
  const bestCups        = waterInPeriod.length ? Math.max(...waterInPeriod.map(d => d.cups)) : 0;
  const goalMetDays     = waterInPeriod.filter(d => d.cups >= targetCups).length;

  // Build chart bars (zero-filled days for 7/30, weekly aggregates for 90)
  const chartBars = useMemo(() => {
    const cupsByDate: Record<string, number> = {};
    historyWithMl.forEach(d => { cupsByDate[d.date] = d.cups; });

    if (waterPeriod === 90) {
      // Group into calendar weeks (Mon–Sun), oldest first
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - 89);
      // align to Monday of start week
      const weeks: { cups: number; label: string; showLabel: boolean; isToday: boolean }[] = [];
      let weekTotal = 0, weekDays = 0, weekFirstDate: Date | null = null;
      let prevMonth = -1;
      for (let i = 0; i < 90; i++) {
        const d = new Date(startDate);
        d.setDate(startDate.getDate() + i);
        if (!weekFirstDate) weekFirstDate = d;
        const ds = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
        weekTotal += (cupsByDate[ds] ?? 0);
        weekDays++;
        // Flush at end of each 7-day chunk or last day
        if (weekDays === 7 || i === 89) {
          const month = (weekFirstDate as Date).getMonth();
          const showLabel = month !== prevMonth;
          weeks.push({ cups: weekTotal / weekDays, label: MONTH_ABBR[month], showLabel, isToday: false });
          prevMonth = month;
          weekTotal = 0; weekDays = 0; weekFirstDate = null;
        }
      }
      return weeks;
    } else {
      // 7 or 30 days — one bar per day, zero-filled
      const todayDate = new Date();
      return Array.from({ length: waterPeriod }, (_, idx) => {
        const dayOffset = waterPeriod - 1 - idx; // idx=0 → oldest
        const d = new Date(todayDate);
        d.setDate(todayDate.getDate() - dayOffset);
        const ds = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
        const cups = cupsByDate[ds] ?? 0;
        const isToday = dayOffset === 0;
        let label = "", showLabel = false;
        if (waterPeriod === 7) {
          label = DAY_NAMES[d.getDay()];
          showLabel = true;
        } else {
          // 30 days: label every 5th bar (positions 0, 5, 10, 15, 20, 25, 29)
          label = String(d.getDate());
          showLabel = idx % 5 === 0 || idx === waterPeriod - 1;
        }
        return { cups, label, showLabel, isToday, date: ds };
      });
    }
  }, [historyWithMl, waterPeriod]);

  const chartMaxCups = Math.max(...chartBars.map(b => b.cups), targetCups, 1);

  // Pre-compute SVG polyline points + total path length for animation
  const { pts, pathLength, goalY } = useMemo(() => {
    if (chartWidth <= 0 || chartBars.length === 0) return { pts: "", pathLength: 0, goalY: 0 };
    const barGap  = waterPeriod === 30 ? 2 : 3;
    const barW    = (chartWidth - barGap * (chartBars.length - 1)) / chartBars.length;
    const CHART_H = 90, BAR_MAX_H = 78;
    const coords  = chartBars.map((b, i) => ({
      x: i * (barW + barGap) + barW / 2,
      y: CHART_H - Math.max((b.cups / chartMaxCups) * BAR_MAX_H, b.cups > 0 ? 3 : 2),
    }));
    const pts = coords.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
    let len = 0;
    for (let i = 1; i < coords.length; i++) {
      const dx = coords[i].x - coords[i - 1].x;
      const dy = coords[i].y - coords[i - 1].y;
      len += Math.sqrt(dx * dx + dy * dy);
    }
    const goalBarH = (targetCups / chartMaxCups) * BAR_MAX_H;
    return { pts, pathLength: Math.ceil(len) + 20, goalY: CHART_H - goalBarH };
  }, [chartBars, chartWidth, chartMaxCups, waterPeriod, targetCups]);

  // Reset water bar selection when period changes
  useEffect(() => { setWaterSelectedIdx(null); }, [waterPeriod]);

  // ── Water log: which date is currently shown in the log/edit list ──
  const selectedWaterDate = (waterPeriod !== 90 && waterSelectedIdx !== null && (chartBars[waterSelectedIdx] as any)?.date)
    ? (chartBars[waterSelectedIdx] as any).date as string
    : today;

  const { data: selectedDateWater = [] } = useQuery<any[]>({
    queryKey: ["/api/water", selectedWaterDate],
    queryFn:  () => apiRequest("GET", `/api/water?date=${selectedWaterDate}`),
    enabled:  waterOpen && selectedWaterDate !== today,
  });

  const waterLogEntries = selectedWaterDate === today ? water : selectedDateWater;

  // Animate line draw whenever the chart data or visibility changes
  useEffect(() => {
    if (pathLength > 0 && waterOpen) {
      lineAnim.setValue(0);
      Animated.timing(lineAnim, {
        toValue: 1,
        duration: 1400,
        useNativeDriver: false,
        easing: Easing.out(Easing.cubic),
        delay: 200,   // small pause after modal settles
      }).start();
    }
  }, [pathLength, waterOpen, waterPeriod]);

  const animDashOffset = (lineAnim as any).interpolate({
    inputRange:  [0, 1],
    outputRange: [pathLength, 0],
  });

  // Modal state for editing the water goal (cups)
  const [waterEditOpen, setWaterEditOpen]   = useState(false);
  const [waterEditCups, setWaterEditCups]   = useState("");
  const [waterGoalSaving, setWaterGoalSaving] = useState(false);

  function openWaterEditor() {
    setWaterEditCups(String(targetCups));
    setWaterEditOpen(true);
  }

  // Direct async save — no useMutation wrapper so there are no hidden
  // callback-ordering surprises.
  async function saveWaterGoal() {
    const parsed = parseInt(waterEditCups, 10);
    const cups   = Number.isFinite(parsed) && parsed > 0
      ? Math.min(40, parsed)
      : targetCups;
    setWaterGoalSaving(true);
    try {
      const data = await apiRequest<any>("PATCH", "/api/targets", {
        waterMl: Math.round(ozToMl(cups * 8)),
      });
      qc.setQueryData(["/api/targets"], data);
      qc.invalidateQueries({ queryKey: ["/api/targets"] });
      setWaterEditOpen(false);
    } catch (err: any) {
      console.error("saveWaterGoal failed:", err);
      Alert.alert("Could not save goal", err?.message ?? "Please try again");
    } finally {
      setWaterGoalSaving(false);
    }
  }

  const addCreatine = useMutation({
    mutationFn: () => apiRequest("POST", "/api/supplements", { date: today, supplement: "creatine", amountG: 2.5 }),
    onSuccess: () => console.log("✅ creatine added"),
    onError:   (e: any) => console.error("❌ addCreatine failed:", e?.message ?? e),
    onSettled: () => qc.invalidateQueries({ queryKey: ["/api/supplements", today] }),
  });

  const removeCreatine = useMutation({
    mutationFn: () => {
      const last = [...supplements].reverse().find(
        (s: any) => s.supplement === "creatine" && s.id > 0
      ) as any;
      if (!last) return Promise.resolve();
      return apiRequest("DELETE", `/api/supplements/${last.id}`);
    },
    onSuccess: () => console.log("✅ creatine removed"),
    onError:   (e: any) => console.error("❌ removeCreatine failed:", e?.message ?? e),
    onSettled: () => qc.invalidateQueries({ queryKey: ["/api/supplements", today] }),
  });

  // Add/remove a creatine dose for an arbitrary date (used in the expand modal
  // when a previous day's bar is selected).
  const addCreatineForDate = useMutation({
    mutationFn: (date: string) => apiRequest("POST", "/api/supplements", { date, supplement: "creatine", amountG: 2.5 }),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["/api/supplements"] });
      qc.invalidateQueries({ queryKey: ["/api/supplements/history"] });
    },
  });

  const removeSupplementEntry = useMutation({
    mutationFn: (entryId: number) => apiRequest("DELETE", `/api/supplements/${entryId}`),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["/api/supplements"] });
      qc.invalidateQueries({ queryKey: ["/api/supplements/history"] });
    },
  });

  // ── Today's workout: resume > done > today's routine day > pick one ──
  const todays = recentWorkouts.filter((w: any) => w.date === today);
  // Newest unfinished workout kept in this browser that still exists on the account
  const draft = drafts.find(d => recentWorkouts.some((w: any) => String(w.id) === d.workoutId && !w.completedAt));
  const inProgress = draft && recentWorkouts.find((w: any) => String(w.id) === draft.workoutId);
  const finished = todays.find((w: any) => w.completedAt);
  const day = activeRoutine?.currentDay;
  const isRest = day?.type === "rest" || day?.type === "active_recovery";

  const workoutCard = inProgress
    ? { title: inProgress.name, sub: "In progress", action: "Resume",
        go: () => router.push({
          pathname: "/workout/[workoutId]",
          params: { workoutId: String(inProgress.id), ...(draft?.templateId ? { templateId: draft.templateId } : {}) },
        }) }
    : finished
    ? { title: finished.name, sub: finished.durationMinutes ? `Done · ${finished.durationMinutes} min` : "Done", action: "View",
        go: () => router.push({ pathname: "/workout-detail/[workoutId]", params: { workoutId: String(finished.id) } }) }
    : day && isRest
    ? { title: day.dayLabel ?? "Rest day", sub: day.focus ?? "Recover well", action: "Routines",
        go: () => router.navigate("/(tabs)/workouts") }
    : day?.templateId != null
    ? { title: day.dayLabel ?? "Workout", sub: day.focus ?? "Up next in your routine", action: "Start",
        go: () => router.push({ pathname: "/routine/[templateId]", params: { templateId: String(day.templateId) } }) }
    : { title: "No workout planned", sub: "Pick a routine to get started", action: "Choose",
        go: () => router.navigate("/(tabs)/workouts") };
  const ghost = String((activeRoutine?.currentIndex ?? 0) + 1).padStart(2, "0");

  const caloriesLeft = Math.round(calTarget - totals.calories);
  const macros = [
    { label: "Protein", val: totals.protein, target: targets?.proteinG ?? 0 },
    { label: "Carbs",   val: totals.carbs,   target: targets?.carbsG ?? 0 },
    { label: "Fat",     val: totals.fat,     target: targets?.fatG ?? 0 },
  ];
  const week = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(); d.setDate(d.getDate() - (6 - i));
    return workoutDates.has(d.toLocaleDateString("en-CA"));
  });
  const dateLine = new Date().toLocaleDateString("en-US", { weekday: "long", day: "numeric", month: "long" });

  // Shorthand used by the detail modals below
  const card = C.card, border = C.line, text = C.text, muted = C.muted, sec = C.line;

  // ── Render ──
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top"]}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: 20, paddingBottom: 24, width: "100%", maxWidth: 560, alignSelf: "center" }}
        showsVerticalScrollIndicator={false}
      >
        {/* ── Header ── */}
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 22 }}>
          <BalunceMark size={30} color={C.text} />
          <Pressable
            onPress={() => router.navigate("/(tabs)/profile")}
            accessibilityLabel="Profile"
            style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: C.card, alignItems: "center", justifyContent: "center" }}
          >
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text }}>
              {(user?.name ?? "").slice(0, 1).toUpperCase()}
            </Text>
          </Pressable>
        </View>
        <Text style={{ fontFamily: "Sora-Bold", fontSize: 34, color: C.text, letterSpacing: -1 }}>Today</Text>
        <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.muted, marginBottom: 18 }}>{dateLine}</Text>

        {/* ── Weekly coach check-in reminder ── */}
        {(() => {
          const hasPlan = !!(coachPlan?.coach || coachPlan?.summary);
          const days = coachPlan?.checkedInAt ? Math.floor((Date.now() - new Date(coachPlan.checkedInAt).getTime()) / 86400000) : null;
          const due = hasPlan ? days === null || days >= 7 : !!targets;
          if (!due) return null;
          return (
            <Pressable
              onPress={() => router.navigate("/(tabs)/goals")}
              style={({ pressed }) => ({
                backgroundColor: C.card, borderRadius: 20, padding: 16, marginBottom: 10,
                flexDirection: "row", alignItems: "center", gap: 12, opacity: pressed ? 0.85 : 1,
              })}
            >
              <Sparkles size={18} color={C.text} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text }}>
                  {hasPlan ? "Weekly check-in due" : "Meet your coach"}
                </Text>
                <Text style={{ fontFamily: "Sora", fontSize: 11, color: C.muted, marginTop: 3, lineHeight: 16 }}>
                  {hasPlan
                    ? days === null ? "See where you stand and get this week's three actions." : `It's been ${days} days. See how your week went and get new actions.`
                    : "Get a plan and three actions for this week."}
                </Text>
              </View>
              <ChevronRight size={18} color={C.muted} />
            </Pressable>
          );
        })()}

        {/* ── Off-track nudge ── */}
        {offTrackNudge && (
          <Pressable
            onPress={() => router.navigate("/(tabs)/goals")}
            style={({ pressed }) => ({
              backgroundColor: C.text, borderRadius: 20, padding: 16, marginBottom: 10,
              flexDirection: "row", alignItems: "center", gap: 12, opacity: pressed ? 0.85 : 1,
            })}
          >
            <Sparkles size={18} color={C.bg} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.bg }}>Your coach has a suggestion</Text>
              <Text style={{ fontFamily: "Sora", fontSize: 11, color: paperA(0.7), marginTop: 3, lineHeight: 16 }}>
                You're at {offTrackNudge.actualRate} lbs/week; your goal needs {offTrackNudge.requiredRate}.
              </Text>
            </View>
            <ChevronRight size={18} color={C.bg} />
          </Pressable>
        )}

        {/* ── Finish setup ── */}
        {targetsFetched && !targets && (
          <Pressable
            onPress={() => router.push("/onboarding")}
            style={{ backgroundColor: C.text, borderRadius: 20, padding: 16, marginBottom: 10, flexDirection: "row", alignItems: "center" }}
          >
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.bg }}>Finish setting up</Text>
              <Text style={{ fontFamily: "Sora", fontSize: 11, color: paperA(0.7), marginTop: 3 }}>
                Answer a few questions to get your calorie targets.
              </Text>
            </View>
            <ChevronRight size={18} color={C.bg} />
          </Pressable>
        )}

        {/* ── Calories and macros (card → Calories page, each macro → Macros page) ── */}
        <Pressable
          onPress={() => setCalOpen(true)}
          accessibilityLabel="Calories details"
          style={({ pressed }) => ({ backgroundColor: C.card, borderRadius: 26, padding: 20, marginBottom: 10, opacity: pressed ? 0.85 : 1 })}
        >
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <View>
              <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: C.text }}>Calories</Text>
              <Text style={{ fontFamily: "Sora-Bold", fontSize: 46, color: C.text, letterSpacing: -1.5, marginTop: 6 }}>
                {Math.round(totals.calories).toLocaleString()}
              </Text>
              <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted }}>
                of {Math.round(calTarget).toLocaleString()} · {Math.abs(caloriesLeft).toLocaleString()} {caloriesLeft >= 0 ? "left" : "over"}
              </Text>
            </View>
            <Ring progress={calPct} size={92} stroke={9} />
          </View>
          <View style={{ flexDirection: "row", gap: 14, marginTop: 20 }}>
            {macros.map(m => (
              <Pressable key={m.label} onPress={() => setMacroOpen(true)} accessibilityLabel={`${m.label} details`}
                style={({ pressed }) => ({ flex: 1, opacity: pressed ? 0.6 : 1 })}>
                <Text style={{ fontFamily: "Sora", fontSize: 11, color: C.muted }}>{m.label}</Text>
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text, marginTop: 2 }}>
                  {Math.round(m.val)}
                  <Text style={{ fontFamily: "Sora", fontSize: 11, color: C.muted }}> / {Math.round(m.target)}g</Text>
                </Text>
                <View style={{ height: 4, borderRadius: 2, backgroundColor: C.line, marginTop: 7, overflow: "hidden" }}>
                  <View style={{ width: `${m.target > 0 ? Math.min(m.val / m.target, 1) * 100 : 0}%`, height: "100%", backgroundColor: C.text }} />
                </View>
              </Pressable>
            ))}
          </View>
        </Pressable>

        {/* ── Today's workout ── */}
        <Pressable
          onPress={workoutCard.go}
          style={({ pressed }) => ({
            backgroundColor: C.card, borderRadius: 26, padding: 20, marginBottom: 10, overflow: "hidden",
            opacity: pressed ? 0.85 : 1,
          })}
        >
          <Text style={{ position: "absolute", right: 6, bottom: -22, fontFamily: "Sora-Bold", fontSize: 96, color: inkA(0.06), letterSpacing: -4 }}>
            {ghost}
          </Text>
          <Text style={{ fontFamily: "Sora", fontSize: 11, color: C.muted }}>Today's workout</Text>
          <Text style={{ fontFamily: "Sora-Bold", fontSize: 20, color: C.text, marginTop: 4 }} numberOfLines={1}>{workoutCard.title}</Text>
          <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, marginTop: 2 }} numberOfLines={1}>{workoutCard.sub}</Text>
          <View style={{ alignSelf: "flex-start", backgroundColor: C.text, borderRadius: 20, paddingHorizontal: 22, paddingVertical: 9, marginTop: 14 }}>
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.bg }}>{workoutCard.action}</Text>
          </View>
        </Pressable>

        {/* ── Tiles ── */}
        <View style={{ flexDirection: "row", gap: 10, marginBottom: 10 }}>
          <Tile title="Water" Icon={Droplets} onPress={openWaterHistory}
            value={String(waterCups)} unit={`of ${targetCups} cups`}>
            <Ring progress={waterCups / targetCups} size={52} />
          </Tile>
          <Tile title="Weight" Icon={Scale} onPress={() => setWeightOpen(true)}
            value={latestWeight ? String(gramsToLbs(latestWeight.weightGrams)) : "—"}
            unit={weeklyChange ? `${weeklyChange > 0 ? "+" : ""}${weeklyChange.toFixed(1)} this wk` : "lbs"}>
            <WeightSparkline measurements={measurements} color={C.text} w={54} h={44} />
          </Tile>
        </View>
        <View style={{ flexDirection: "row", gap: 10 }}>
          <Tile title="Streak" Icon={Flame} onPress={() => setWorkoutOpen(true)}
            value={String(streak)} unit={streak === 1 ? "day" : "days"}>
            <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 3, height: 40 }}>
              {week.map((on, i) => (
                <View key={i} style={{ width: 5, borderRadius: 3, height: on ? 40 : 14, backgroundColor: on ? C.text : C.faint }} />
              ))}
            </View>
          </Tile>
          <Tile title="Creatine" Icon={Pill} onPress={() => setCreatOpen(true)}
            value={String(Math.round(creatineGrams * 10) / 10)} unit="of 5 g">
            <Ring progress={creatineGrams / 5} size={52} />
          </Tile>
        </View>
      </ScrollView>

      {/* ── Workouts detail page ──────────────────────────────────── */}
      <ExpandCardModal
        visible={workoutOpen} onClose={() => setWorkoutOpen(false)}
        bgColor={C.bg} isDark={isDark}
        glowColor={LIME}
        title="Workouts" icon={<Dumbbell size={18} color={C.text} />}
        period={workoutPeriod} onPeriodChange={setWorkoutPeriod}
        chartBars={workoutBars} chartMaxValue={workoutBarMax}
        chartLabel={workoutPeriod === 90 ? "SESSIONS / WEEK" : "DAILY SESSIONS"}
        noWeeklyAvgLabel
        formatValue={(v) => `${Math.round(v)} session${Math.round(v) !== 1 ? "s" : ""}`}
        stats={[
          { label: "THIS PERIOD", value: String(workoutSessions), unit: "sessions" },
          { label: "THIS WEEK",   value: String(workoutThisWeek), unit: "sessions" },
          { label: "STREAK",      value: String(streak),          unit: streak === 1 ? "day" : "days" },
        ]}
        logSection={
          <View style={{ marginTop: 8 }}>
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: inkA(0.4), letterSpacing: 0.6, marginBottom: 18 }}>WORKOUT CALENDAR</Text>
            {workoutMonths.map(({ ym, year, month, daysInMonth, firstDay, byDay }) => (
              <View key={ym} style={{ marginBottom: 26 }}>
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
                    const ds = `${year}-${String(month).padStart(2,"0")}-${String(day).padStart(2,"0")}`;
                    const name = byDay[day];
                    const isTodayCell = ds === today;
                    return (
                      <View key={day} style={{ width: "14.28%", alignItems: "center", marginBottom: 7 }}>
                        <View style={{
                          width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center",
                          backgroundColor: name ? C.text : "transparent",
                          borderWidth: isTodayCell && !name ? 1 : 0, borderColor: inkA(0.3),
                        }}>
                          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 10, color: name ? C.bg : isTodayCell ? C.text : inkA(0.45) }}>{day}</Text>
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
          </View>
        }
      >
        <View style={{ alignItems: "center", marginBottom: 28, marginTop: 8 }}>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 72, color: C.text, lineHeight: 76, letterSpacing: -2 }}>{workoutSessions}</Text>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: inkA(0.5) }}>
            session{workoutSessions !== 1 ? "s" : ""} in {workoutPeriod} days
          </Text>
          {streak > 0 && (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5, marginTop: 8 }}>
              <Flame size={14} color={C.text} />
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text }}>{streak}-day streak</Text>
            </View>
          )}
        </View>
      </ExpandCardModal>

      {/* ── Calories detail page ──────────────────────────────────── */}
      <ExpandCardModal
        visible={calOpen} onClose={() => setCalOpen(false)}
        bgColor={C.bg} isDark={isDark}
        glowColor={LIME}
        title="Calories" icon={<Flame size={18} color={C.text} />}
        period={calPeriod} onPeriodChange={setCalPeriod}
        chartBars={calBars} chartMaxValue={calBarMax}
        goalValue={Math.round(calTarget)}
        chartLabel="DAILY CALORIES"
        formatValue={(v) => `${Math.round(v).toLocaleString()} kcal`}
        stats={[
          { label: "AVG / DAY", value: calAvg ? calAvg.toLocaleString() : "—", unit: "kcal" },
          { label: "BEST DAY",  value: Math.round(Math.max(...calBars.map(b => b.value), 0)).toLocaleString(), unit: "kcal" },
          { label: "ON TARGET", value: String(calLogged.filter(b => b.value >= calTarget * 0.85 && b.value <= calTarget * 1.1).length), unit: `of ${calPeriod}d` },
        ]}
      >
        <View style={{ alignItems: "center", marginBottom: 28, marginTop: 8 }}>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 72, color: C.text, lineHeight: 76, letterSpacing: -2 }}>{Math.round(totals.calories).toLocaleString()}</Text>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: inkA(0.5) }}>
            of {Math.round(calTarget).toLocaleString()} kcal today · {Math.abs(caloriesLeft).toLocaleString()} {caloriesLeft >= 0 ? "left" : "over"}
          </Text>
          <View style={{ width: "70%", height: 6, backgroundColor: inkA(0.15), borderRadius: 3, marginTop: 12, overflow: "hidden" }}>
            <View style={{ width: `${Math.min(calPct, 1) * 100}%` as any, height: "100%", backgroundColor: caloriesLeft < 0 ? C.danger : C.text, borderRadius: 3 }} />
          </View>
        </View>
      </ExpandCardModal>

      {/* ── Macro detail page (opened by tapping Protein / Carbs / Fat) ── */}
      <MacroExpandModal
        visible={macroOpen} onClose={() => setMacroOpen(false)}
        period={macrosPeriod} onPeriodChange={setMacrosPeriod}
        history={macroHistory}
        todayProtein={Math.round(totals.protein)} todayCarbs={Math.round(totals.carbs)} todayFat={Math.round(totals.fat)}
        targetProtein={Math.round(targets?.proteinG ?? 0)} targetCarbs={Math.round(targets?.carbsG ?? 0)} targetFat={Math.round(targets?.fatG ?? 0)}
      />

      {/* ── Water history expanded view ─────────────────────────── */}
      <Modal visible={waterOpen} transparent animationType="none" onRequestClose={closeWaterHistory} statusBarTranslucent>
        <Animated.View style={{
          position: "absolute", top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: C.bg,
          transform: [{ scale: expandAnim.interpolate({ inputRange: [0, 1], outputRange: [0.06, 1] }) }],
          borderRadius: expandAnim.interpolate({ inputRange: [0, 0.6, 1], outputRange: [999, 40, 0] }),
        }}>
          <Animated.View style={{ flex: 1, opacity: contentAnim }}>
            {/* Inside a full-screen pop-up SafeAreaView doesn't get the status-bar inset (Android draws under
                it, and on web the header sat 12px from the edge, under the browser's blurred top bar),
                so pad by the app-level insets instead. */}
            <View style={{ flex: 1, paddingTop: insets.top + (Platform.OS === "web" ? 24 : 0), paddingBottom: insets.bottom }}>
              {/* Header */}
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 24, paddingTop: 8, paddingBottom: 16 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                  <Droplets size={20} color={inkA(0.55)} />
                  <Text style={{ fontFamily: "Sora-Bold", fontSize: 22, color: C.text }}>Water</Text>
                </View>
                <Pressable onPress={closeWaterHistory} hitSlop={12}
                  style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: inkA(0.12), alignItems: "center", justifyContent: "center" }}>
                  <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 18, color: C.text, lineHeight: 20 }}>×</Text>
                </Pressable>
              </View>

              <ScrollView contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>

                {/* Today stat */}
                <View style={{ alignItems: "center", marginBottom: 28 }}>
                  <Text style={{ ...(DOT as any), fontSize: 72, color: C.text, lineHeight: 76 }}>{waterCups}</Text>
                  <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: inkA(0.5) }}>of {targetCups} cups today</Text>
                  {/* progress bar */}
                  <View style={{ width: "70%", height: 6, backgroundColor: inkA(0.15), borderRadius: 3, marginTop: 12, overflow: "hidden" }}>
                    <View style={{ width: `${Math.min(waterCups / targetCups, 1) * 100}%` as any, height: "100%", backgroundColor: C.text, borderRadius: 3 }} />
                  </View>
                </View>

                {/* Summary stats */}
                <View style={{ flexDirection: "row", gap: 10, marginBottom: 24 }}>
                  {[
                    { label: "AVG / DAY",  value: `${avgCups}` , unit: "cups" },
                    { label: "BEST DAY",   value: `${bestCups}`, unit: "cups" },
                    { label: "GOAL MET",   value: `${goalMetDays}`, unit: `of ${waterPeriod}d` },
                  ].map(s => (
                    <View key={s.label} style={{ flex: 1, backgroundColor: inkA(0.1), borderRadius: 16, padding: 12, alignItems: "center" }}>
                      <Text style={{ ...(DOT as any), fontSize: 24, color: C.text, lineHeight: 28 }}>{s.value}</Text>
                      <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 9, color: inkA(0.45), letterSpacing: 0.5, marginTop: 2 }}>{s.unit}</Text>
                      <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 8, color: inkA(0.35), letterSpacing: 0.5, marginTop: 1 }}>{s.label}</Text>
                    </View>
                  ))}
                </View>

                {/* Period selector */}
                <View style={{ flexDirection: "row", backgroundColor: inkA(0.1), borderRadius: 12, padding: 3, marginBottom: 20 }}>
                  {([7, 30, 90] as const).map(p => (
                    <Pressable key={p} onPress={() => setWaterPeriod(p)} style={{
                      flex: 1, paddingVertical: 7, borderRadius: 10, alignItems: "center",
                      backgroundColor: waterPeriod === p ? inkA(0.18) : "transparent",
                    }}>
                      <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: waterPeriod === p ? C.text : inkA(0.4) }}>
                        {p === 7 ? "7 Days" : p === 30 ? "30 Days" : "90 Days"}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                {/* Bar chart + glow line overlay */}
                {chartBars.length > 0 ? (
                  <View style={{ marginBottom: 24 }}>
                    <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: inkA(0.4), letterSpacing: 0.6, marginBottom: 10 }}>
                      {waterPeriod === 90 ? "WEEKLY AVG (CUPS/DAY)" : "DAILY INTAKE"}
                    </Text>

                    {/* Y-axis + Chart row */}
                    <View style={{ flexDirection: "row" }}>
                      {/* Y-axis labels */}
                      <View style={{ width: 34, height: 90, marginRight: 4 }}>
                        <Text style={{ position: "absolute", top: 4, right: 2, fontFamily: "Sora-SemiBold", fontSize: 8, color: inkA(0.3), textAlign: "right" }}>
                          {chartMaxCups}
                        </Text>
                        <Text style={{ position: "absolute", top: 41, right: 2, fontFamily: "Sora-SemiBold", fontSize: 8, color: inkA(0.3), textAlign: "right" }}>
                          {Math.round(chartMaxCups / 2)}
                        </Text>
                        <Text style={{ position: "absolute", top: 76, right: 2, fontFamily: "Sora-SemiBold", fontSize: 8, color: inkA(0.3), textAlign: "right" }}>
                          0
                        </Text>
                      </View>

                      {/* Chart area: bars + SVG overlay stacked */}
                      <View
                        style={{ flex: 1, height: 90 }}
                        onLayout={e => setChartWidth(e.nativeEvent.layout.width)}
                      >
                        {/* Bars (Pressable for tap-to-tooltip) */}
                        <View style={{ flexDirection: "row", alignItems: "flex-end", gap: waterPeriod === 30 ? 2 : 3, height: 90, position: "absolute", left: 0, right: 0, top: 0 }}>
                          {chartBars.map((b, i) => {
                            const pct = b.cups / chartMaxCups;
                            const metGoal = b.cups >= targetCups;
                            const dimmed = waterSelectedIdx !== null && waterSelectedIdx !== i;
                            return (
                              <Pressable
                                key={i}
                                onPress={() => setWaterSelectedIdx((prev: number | null) => prev === i ? null : i)}
                                style={{ flex: 1, justifyContent: "flex-end", height: 90 }}
                              >
                                <View style={{
                                  width: "100%", borderRadius: 3,
                                  height: Math.max(pct * 78, b.cups > 0 ? 3 : 2),
                                  backgroundColor: b.isToday ? C.text : metGoal ? inkA(0.5) : inkA(0.15),
                                  opacity: dimmed ? 0.3 : 1,
                                }} />
                              </Pressable>
                            );
                          })}
                        </View>

                        {/* SVG: grid lines + goal line + animated glow */}
                        {chartWidth > 0 && (
                          <Svg width={chartWidth} height={90} style={{ position: "absolute", left: 0, top: 0 }} pointerEvents="none">
                            {/* Horizontal grid lines at 100% and 50% */}
                            <SvgLine x1={0} y1={12} x2={chartWidth} y2={12} stroke={inkA(1)} strokeOpacity={0.07} strokeWidth={1} />
                            <SvgLine x1={0} y1={51} x2={chartWidth} y2={51} stroke={inkA(1)} strokeOpacity={0.07} strokeWidth={1} />

                            {/* Goal horizontal line */}
                            <SvgLine x1={0} y1={goalY} x2={chartWidth} y2={goalY}
                              stroke={inkA(0.25)} strokeWidth={10} />
                            <SvgLine x1={0} y1={goalY} x2={chartWidth} y2={goalY}
                              stroke={inkA(0.55)} strokeWidth={1.5} strokeDasharray="5,5" />

                            {/* Animated glow line — 4 layers for neon bloom, drawn left→right */}
                            {pathLength > 0 && (
                              <>
                                <AnimatedPolyline points={pts} fill="none"
                                  stroke={inkA(0.06)} strokeWidth={18}
                                  strokeLinecap="round" strokeLinejoin="round"
                                  strokeDasharray={pathLength} strokeDashoffset={animDashOffset} />
                                <AnimatedPolyline points={pts} fill="none"
                                  stroke={inkA(0.18)} strokeWidth={9}
                                  strokeLinecap="round" strokeLinejoin="round"
                                  strokeDasharray={pathLength} strokeDashoffset={animDashOffset} />
                                <AnimatedPolyline points={pts} fill="none"
                                  stroke={inkA(0.45)} strokeWidth={4}
                                  strokeLinecap="round" strokeLinejoin="round"
                                  strokeDasharray={pathLength} strokeDashoffset={animDashOffset} />
                                <AnimatedPolyline points={pts} fill="none"
                                  stroke={C.text} strokeWidth={1.5}
                                  strokeLinecap="round" strokeLinejoin="round"
                                  strokeDasharray={pathLength} strokeDashoffset={animDashOffset} />
                              </>
                            )}
                          </Svg>
                        )}

                        {/* Tap tooltip */}
                        {waterSelectedIdx !== null && chartWidth > 0 && (() => {
                          const b = chartBars[waterSelectedIdx];
                          if (!b || b.cups === 0) return null;
                          const gap = waterPeriod === 30 ? 2 : 3;
                          const barW = (chartWidth - gap * (chartBars.length - 1)) / chartBars.length;
                          const cx = waterSelectedIdx * (barW + gap) + barW / 2;
                          const barH = Math.max((b.cups / chartMaxCups) * 78, 3);
                          const tipW = 80;
                          const tipX = Math.max(0, Math.min(cx - tipW / 2, chartWidth - tipW));
                          const tipTop = Math.max(2, 90 - barH - 40);
                          return (
                            <View pointerEvents="none" style={{ position: "absolute", left: tipX, top: tipTop, width: tipW, alignItems: "center" }}>
                              <View style={{ backgroundColor: C.text, borderRadius: 8, paddingHorizontal: 9, paddingVertical: 5 }}>
                                <Text style={{ color: C.bg, fontSize: 11, fontFamily: "Sora-SemiBold", textAlign: "center" }}>
                                  {b.cups} cup{b.cups === 1 ? "" : "s"}
                                </Text>
                              </View>
                              <View style={{ width: 0, height: 0, borderLeftWidth: 5, borderRightWidth: 5, borderTopWidth: 6, borderStyle: "solid", borderLeftColor: "transparent", borderRightColor: "transparent", borderTopColor: inkA(0.88) }} />
                            </View>
                          );
                        })()}
                      </View>
                    </View>

                    {/* X-axis labels (offset to align with chart, past y-axis) */}
                    <View style={{ flexDirection: "row", gap: waterPeriod === 30 ? 2 : 3, marginTop: 5, marginLeft: 38 }}>
                      {chartBars.map((b, i) => (
                        <View key={i} style={{ flex: 1, alignItems: "center" }}>
                          {b.showLabel ? (
                            <Text style={{
                              width: 32, marginHorizontal: -16, textAlign: "center", whiteSpace: "nowrap", fontFamily: "Sora-SemiBold",
                              fontSize: waterPeriod === 7 ? 9 : 8,
                              color: b.isToday ? C.text : inkA(0.35),
                            } as any}>{b.label}</Text>
                          ) : null}
                        </View>
                      ))}
                    </View>

                    {/* Legend */}
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 14, marginTop: 8, marginLeft: 38 }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                        <View style={{ width: 16, height: 2, backgroundColor: C.text, opacity: 0.7 }} />
                        <Text style={{ fontFamily: "Sora", fontSize: 10, color: inkA(0.4) }}>Goal: {targetCups} cups</Text>
                      </View>
                    </View>
                  </View>
                ) : (
                  <View style={{ alignItems: "center", paddingVertical: 32 }}>
                    <Text style={{ fontFamily: "Sora", fontSize: 13, color: inkA(0.4) }}>No data for this period yet</Text>
                  </View>
                )}

                {/* Log for selected date */}
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: inkA(0.4), letterSpacing: 0.6, marginBottom: 10 }}>
                  {selectedWaterDate === today ? "TODAY'S LOG" : `LOG — ${formatDate(selectedWaterDate).toUpperCase()}`}
                </Text>
                {waterLogEntries.length === 0 ? (
                  <Text style={{ fontFamily: "Sora", fontSize: 13, color: inkA(0.4) }}>
                    {selectedWaterDate === today ? "Nothing logged yet today." : "Nothing logged this day."}
                  </Text>
                ) : (
                  [...waterLogEntries].reverse().map((e: any, i: number) => (
                    <View key={e.id ?? i} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 10, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: inkA(0.1) }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                        <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: inkA(0.12), alignItems: "center", justifyContent: "center" }}>
                          <Droplets size={14} color={inkA(0.5)} />
                        </View>
                        <Text style={{ fontFamily: "Sora-Medium", fontSize: 14, color: C.text }}>
                          {mlToOz(e.amountMl)} oz
                        </Text>
                      </View>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: inkA(0.5) }}>
                          {fmtTime(e.loggedAt) || "—"}
                        </Text>
                        <Pressable
                          onPress={() => removeWater.mutate(e.id)}
                          hitSlop={8}
                          style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}
                        >
                          <Trash2 size={14} color={inkA(0.4)} />
                        </Pressable>
                      </View>
                    </View>
                  ))
                )}

                {/* Log water at a custom time */}
                {!waterTimeOpen ? (
                  <Pressable
                    onPress={() => { setWaterTimeStr(nowTimeStr()); setWaterTimeOz("8"); setWaterTimeOpen(true); }}
                    style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 14, opacity: pressed ? 0.6 : 1 })}
                  >
                    <Plus size={14} color={inkA(0.5)} />
                    <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: inkA(0.5) }}>
                      {selectedWaterDate === today ? "Log at custom time" : `Add entry for ${formatDate(selectedWaterDate)}`}
                    </Text>
                  </Pressable>
                ) : (
                  <View style={{ marginTop: 14, backgroundColor: inkA(0.06), borderRadius: 14, padding: 14, gap: 10 }}>
                    <View style={{ flexDirection: "row", gap: 8 }}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 10, color: inkA(0.45), letterSpacing: 0.6, marginBottom: 4 }}>AMOUNT (OZ)</Text>
                        <TextInput
                          value={waterTimeOz} onChangeText={setWaterTimeOz}
                          keyboardType="decimal-pad"
                          style={{ backgroundColor: C.card, borderRadius: 10, padding: 10, fontFamily: "Sora-Bold", fontSize: 18, color: C.text, textAlign: "center" }}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 10, color: inkA(0.45), letterSpacing: 0.6, marginBottom: 4 }}>TIME</Text>
                        <TextInput
                          value={waterTimeStr} onChangeText={setWaterTimeStr}
                          keyboardType="numbers-and-punctuation"
                          style={{ backgroundColor: C.card, borderRadius: 10, padding: 10, fontFamily: "Sora-SemiBold", fontSize: 16, color: C.text, textAlign: "center" }}
                        />
                      </View>
                    </View>
                    <View style={{ flexDirection: "row", gap: 8 }}>
                      <Pressable onPress={() => setWaterTimeOpen(false)} style={{ flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: "center", backgroundColor: inkA(0.1) }}>
                        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text }}>Cancel</Text>
                      </Pressable>
                      <Pressable
                        onPress={() => addWaterAtTime.mutate(selectedWaterDate)}
                        disabled={addWaterAtTime.isPending}
                        style={({ pressed }) => ({ flex: 2, paddingVertical: 10, borderRadius: 10, alignItems: "center", backgroundColor: C.text, opacity: (pressed || addWaterAtTime.isPending) ? 0.7 : 1 })}
                      >
                        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.bg }}>
                          {addWaterAtTime.isPending ? "Logging…" : "Log Water"}
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                )}

              </ScrollView>
            </View>
          </Animated.View>
        </Animated.View>
      </Modal>

      {/* ── Creatine expand modal ───────────────────────────────── */}
      <ExpandCardModal
        visible={creatOpen} onClose={() => setCreatOpen(false)}
        bgColor={C.bg} isDark={isDark}
        glowColor={C.text}
        title="Creatine" icon={<Pill size={18} color={C.text} />}
        period={creatPeriod} onPeriodChange={setCreatPeriod}
        chartBars={creatBars} chartMaxValue={creatBarMax}
        onSelectedIndexChange={setCreatSelectedIdx}
        goalValue={5}
        chartLabel="DAILY DOSE"
        formatValue={(v) => `${v.toFixed(1)}g`}
        stats={[
          { label: "DAYS TAKEN", value: String(creatBars.filter(b=>b.value>=5).length), unit: `of ${creatPeriod}d` },
          { label: "AVG DOSE",   value: creatBars.filter(b=>b.value>0).length ? (creatBars.filter(b=>b.value>0).reduce((s,b)=>s+b.value,0)/creatBars.filter(b=>b.value>0).length).toFixed(1) : "—", unit: "g/day" },
          { label: "TODAY",      value: creatineGrams > 0 ? `${creatineGrams.toFixed(1)}` : "0", unit: "g" },
        ]}
        logSection={
          <View style={{ marginTop: 8 }}>
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: inkA(0.4), letterSpacing: 0.6, marginBottom: 10 }}>
              {selectedCreatDate === today ? "TODAY'S DOSES" : `DOSES — ${formatDate(selectedCreatDate).toUpperCase()}`}
            </Text>
            {creatLogEntries.length === 0 ? (
              <Text style={{ fontFamily: "Sora", fontSize: 13, color: inkA(0.4), marginBottom: 10 }}>
                {selectedCreatDate === today ? "Nothing logged yet today." : "Nothing logged this day."}
              </Text>
            ) : (
              creatLogEntries.map((s: any, i: number) => (
                <View key={s.id ?? i} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 10, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: inkA(0.1) }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                    <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: inkA(0.1), alignItems: "center", justifyContent: "center" }}>
                      <Pill size={14} color={inkA(0.5)} />
                    </View>
                    <Text style={{ fontFamily: "Sora-Medium", fontSize: 14, color: C.text }}>
                      {s.amountG != null ? `${s.amountG}g` : "—"}
                    </Text>
                  </View>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                    <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: inkA(0.5) }}>
                      {fmtTime(s.loggedAt) || "—"}
                    </Text>
                    <Pressable
                      onPress={() => removeSupplementEntry.mutate(s.id)}
                      hitSlop={8}
                      style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}
                    >
                      <Trash2 size={14} color={inkA(0.4)} />
                    </Pressable>
                  </View>
                </View>
              ))
            )}
            {selectedCreatDate !== today && (
              <Pressable
                onPress={() => addCreatineForDate.mutate(selectedCreatDate)}
                disabled={addCreatineForDate.isPending}
                style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 6, opacity: (pressed || addCreatineForDate.isPending) ? 0.6 : 1 })}
              >
                <Plus size={14} color={inkA(0.5)} />
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: inkA(0.5) }}>Add 2.5g dose for {formatDate(selectedCreatDate)}</Text>
              </Pressable>
            )}
          </View>
        }
      >
        <View style={{ alignItems: "center", marginBottom: 28, marginTop: 8 }}>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 72, color: C.text, lineHeight: 76 }}>{creatineGrams.toFixed(1)}</Text>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: inkA(0.5) }}>of 5g today</Text>
          <View style={{ flexDirection: "row", gap: 6, marginTop: 14 }}>
            {Array.from({ length: 4 }).map((_, i) => (
              <View key={i} style={{ width: 36, height: 6, borderRadius: 3, backgroundColor: creatineGrams >= (i+1)*2.5 ? "rgba(0,0,0,0.45)" : inkA(0.15) }} />
            ))}
          </View>
        </View>
      </ExpandCardModal>


      {/* ── Body Weight expand modal ────────────────────────────── */}
      <ExpandCardModal
        visible={weightOpen} onClose={() => setWeightOpen(false)}
        bgColor={C.bg} isDark={isDark}
        glowColor={LIME}
        title="Body Weight" icon={<TrendingDown size={18} color={C.text} />}
        period={weightPeriod} onPeriodChange={setWeightPeriod}
        chartBars={weightBars} chartMaxValue={weightAxisMax} chartMinValue={weightAxisMin}
        chartLabel="WEIGHT TREND"
        formatValue={(v) => `${parseFloat(v.toFixed(1))} lbs`}
        stats={[
          { label: "CURRENT", value: latestWeight ? String(gramsToLbs(latestWeight.weightGrams)) : "—", unit: "lbs" },
          { label: "THIS WEEK", value: weeklyChange !== null ? `${weeklyChange > 0 ? "+" : ""}${weeklyChange.toFixed(1)}` : "—", unit: "lbs" },
          { label: "ENTRIES", value: String(measurements.length), unit: `last ${weightPeriod}d` },
        ]}
      >
        <View style={{ alignItems: "center", marginBottom: 28, marginTop: 8 }}>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 72, color: C.text, lineHeight: 76 }}>{latestWeight ? gramsToLbs(latestWeight.weightGrams) : "—"}</Text>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: inkA(0.5) }}>lbs</Text>
          {weeklyChange !== null && (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5, marginTop: 8 }}>
              {weeklyChange < 0 ? <TrendingDown size={16} color={C.text} /> : weeklyChange > 0 ? <TrendingUp size={16} color={C.danger} /> : null}
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: weeklyChange < 0 ? C.text : weeklyChange > 0 ? C.danger : C.muted }}>
                {weeklyChange === 0 ? "No change" : `${weeklyChange > 0 ? "+" : ""}${weeklyChange.toFixed(1)} lbs this week`}
              </Text>
            </View>
          )}
        </View>
      </ExpandCardModal>

      {/* ── Streak milestone celebration ─────────────────────────── */}
      <CelebrationModal
        visible={streakCelebration !== null}
        title="Streak Milestone!"
        lines={[`🔥 ${streakCelebration}-day streak!`]}
        onDismiss={() => setStreakCelebration(null)}
      />

      {/* ── Water goal editor modal ─────────────────────────────── */}
      <Modal
        visible={waterEditOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setWaterEditOpen(false)}
      >
        <Pressable
          onPress={() => setWaterEditOpen(false)}
          style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "center", alignItems: "center", padding: 24 }}
        >
          <Pressable
            onPress={() => { /* swallow taps so they don't dismiss */ }}
            style={{ backgroundColor: card, borderRadius: 20, padding: 20, width: "100%", maxWidth: 340, borderWidth: 1, borderColor: border }}
          >
            <Text style={{ fontFamily: "Sora-Bold", fontSize: 18, color: text, marginBottom: 4 }}>
              Daily water goal
            </Text>
            <Text style={{ fontFamily: "Sora", fontSize: 12, color: muted, marginBottom: 16 }}>
              How many 8 oz cups do you want to drink each day?
            </Text>
            <TextInput
              value={waterEditCups}
              onChangeText={setWaterEditCups}
              keyboardType="number-pad"
              autoFocus
              maxLength={2}
              style={{
                backgroundColor: sec, borderRadius: 12, padding: 14,
                color: text, fontFamily: "Sora-Bold", fontSize: 28,
                textAlign: "center", marginBottom: 4,
              }}
            />
            <Text style={{ fontFamily: "Sora", fontSize: 11, color: muted, textAlign: "center", marginBottom: 16 }}>
              cups (1 cup ≈ 8 oz / 237 ml)
            </Text>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <Pressable
                onPress={() => setWaterEditOpen(false)}
                style={({ pressed }) => ({
                  flex: 1, paddingVertical: 12, borderRadius: 12,
                  borderWidth: 1, borderColor: border, alignItems: "center",
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: muted }}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={saveWaterGoal}
                disabled={waterGoalSaving}
                style={({ pressed }) => ({
                  flex: 1, paddingVertical: 12, borderRadius: 12,
                  backgroundColor: BLUE, alignItems: "center",
                  opacity: (pressed || waterGoalSaving) ? 0.6 : 1,
                })}
              >
                <Text style={{ fontFamily: "Sora-Bold", fontSize: 14, color: C.bg }}>
                  {waterGoalSaving ? "Saving…" : "Save"}
                </Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}
