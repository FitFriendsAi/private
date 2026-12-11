/**
 * Trophy Case — every badge, grouped by category, with motion: badges pop in,
 * spring when tapped, new ones get a confetti welcome, and locked ones show how
 * close you are. Route: /badges
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { View, Text, ScrollView, Pressable, ActivityIndicator, Animated, Easing, Modal, Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { ChevronLeft, X } from "lucide-react-native";
import { apiRequest } from "@/lib/api";
import { type BadgeDef, type BadgeCategory } from "@shared/badges";
import { C, inkA } from "@/lib/theme";
import { BadgeEmblem } from "@/components/badges/BadgeEmblem";

type Progress = { current: number; target: number; unit: string } | null;
type Badge = BadgeDef & { earned: boolean; earnedAt: string | null; progress?: Progress };

const NATIVE = Platform.OS !== "web";
const SEEN_KEY = "trophy_seen_ids";
const CATEGORY_LABELS: Record<BadgeCategory, string> = {
  strength: "Strength", streak: "Streaks", volume: "Volume", consistency: "Consistency",
  steps: "Steps", distance: "Running & walking",
};
const CATEGORY_ORDER: BadgeCategory[] = ["strength", "streak", "volume", "consistency", "steps", "distance"];

const frac = (p: Progress) => (p && p.target > 0 ? Math.max(0, Math.min(1, p.current / p.target)) : 0);
function fmtAmount(v: number, unit: string): string {
  if (unit === "lb" && v >= 10_000) return `${v >= 1_000_000 ? (v / 1_000_000).toFixed(1) + "M" : Math.round(v / 1000) + "K"} lb`;
  if (unit === "lb") return `${Math.round(v * 10) / 10} lb`;
  if (unit === "km" || unit === "mi") return `${Math.round(v * 10) / 10} ${unit}`;
  if (unit === "steps") return `${v >= 1_000_000 ? +(v / 1_000_000).toFixed(1) + "M" : Math.round(v).toLocaleString()} steps`;
  if (unit === "days" || unit === "runs") return `${Math.round(v)} ${Math.round(v) === 1 ? unit.slice(0, -1) : unit}`;
  return `${Math.round(v)} ${unit}`;
}
const toGo = (p: Progress) => (p ? `${fmtAmount(Math.max(0, p.target - p.current), p.unit)} to go` : "");

export default function BadgesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { data: badges, isLoading } = useQuery<Badge[]>({
    queryKey: ["/api/badges"],
    queryFn: () => apiRequest("GET", "/api/badges"),
  });

  // Badges earned since the last visit get a NEW tag and a confetti welcome
  const [newIds, setNewIds] = useState<Set<string>>(new Set());
  const [welcome, setWelcome] = useState<Badge[] | null>(null);
  const [detail, setDetail] = useState<Badge | null>(null);
  useEffect(() => {
    if (!badges) return;
    (async () => {
      const earned = badges.filter(b => b.earned).map(b => b.id);
      const raw = await AsyncStorage.getItem(SEEN_KEY);
      if (raw == null) { await AsyncStorage.setItem(SEEN_KEY, JSON.stringify(earned)); return; } // first visit: nothing is "new"
      const seen = new Set<string>(JSON.parse(raw));
      const fresh = earned.filter(id => !seen.has(id));
      if (fresh.length) {
        setNewIds(new Set(fresh));
        setTimeout(() => setWelcome(badges.filter(b => fresh.includes(b.id))), 700);
      }
      await AsyncStorage.setItem(SEEN_KEY, JSON.stringify(earned));
    })();
  }, [badges]);

  const grouped = useMemo(() => {
    const map = new Map<BadgeCategory, Badge[]>();
    for (const b of badges ?? []) {
      if (!map.has(b.category)) map.set(b.category, []);
      map.get(b.category)!.push(b);
    }
    return map;
  }, [badges]);

  const earnedCount = badges?.filter(b => b.earned).length ?? 0;
  const totalCount = badges?.length ?? 0;
  // Closest locked badge
  const next = useMemo(() => (badges ?? [])
    .filter(b => !b.earned && b.progress && b.progress.current > 0)
    .sort((a, b) => frac(b.progress!) - frac(a.progress!))[0], [badges]);

  let order = 0; // stagger index across the whole page

  return (
    <View style={{ flex: 1, backgroundColor: C.bg, paddingBottom: insets.bottom }}>
      {/* Header: padded clear of the status bar (on web, of the browser's blurred top bar) */}
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 20, paddingBottom: 14 }}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/progress"))} hitSlop={10} accessibilityLabel="Back"
          style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1, marginLeft: -6, width: 32, height: 32, justifyContent: "center" })}>
          <ChevronLeft size={26} color={C.text} />
        </Pressable>
        <Text style={{ fontFamily: "Sora-Bold", fontSize: 30, color: C.text, letterSpacing: -0.8, marginTop: 6 }}>Trophy Case</Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginTop: 8 }}>
          <Bar value={totalCount ? earnedCount / totalCount : 0} height={8} delay={200} />
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text }}>{earnedCount}/{totalCount}</Text>
        </View>
      </View>

      {isLoading ? (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <ActivityIndicator color={C.text} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40, width: "100%", maxWidth: 560, alignSelf: "center" }}>
          {next && <NextUp badge={next} onPress={() => setDetail(next)} />}

          {CATEGORY_ORDER.map(category => {
            const items = grouped.get(category);
            if (!items?.length) return null;
            const earnedInCat = items.filter(b => b.earned).length;
            return (
              <View key={category} style={{ marginTop: 22 }}>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 6, paddingHorizontal: 4 }}>
                  <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text, letterSpacing: 0.5 }}>{CATEGORY_LABELS[category].toUpperCase()}</Text>
                  <Text style={{ fontFamily: "Sora-Medium", fontSize: 12, color: C.muted }}>{earnedInCat}/{items.length}</Text>
                </View>
                <View style={{ flexDirection: "row", flexWrap: "wrap", borderTopWidth: 1, borderTopColor: C.line, paddingTop: 6 }}>
                  {items.map(b => (
                    <BadgeTile key={b.id} badge={b} index={order++} isNew={newIds.has(b.id)} onPress={() => setDetail(b)} />
                  ))}
                </View>
              </View>
            );
          })}
        </ScrollView>
      )}

      <BadgeDetail badge={detail} onClose={() => setDetail(null)} />
      <Welcome badges={welcome} onClose={() => setWelcome(null)} />
    </View>
  );
}

// ── Pieces ──────────────────────────────────────────────────────────────────

/** Progress bar that fills from empty when it appears. */
function Bar({ value, height = 6, delay = 0, track = inkA(0.08), fill = C.text }: { value: number; height?: number; delay?: number; track?: string; fill?: string }) {
  const w = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(w, { toValue: value, duration: 900, delay, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <View style={{ flex: 1, height, borderRadius: height / 2, backgroundColor: track, overflow: "hidden" }}>
      <Animated.View style={{ height, borderRadius: height / 2, backgroundColor: fill, width: w.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] }) }} />
    </View>
  );
}

/** Pops in (staggered), springs on press, and wiggles while NEW. */
function BadgeTile({ badge, index, isNew, onPress }: { badge: Badge; index: number; isNew: boolean; onPress: () => void }) {
  const appear = useRef(new Animated.Value(0)).current;
  const press = useRef(new Animated.Value(1)).current;
  const wiggle = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.spring(appear, { toValue: 1, delay: Math.min(index, 24) * 45, friction: 5, tension: 90, useNativeDriver: NATIVE }).start();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!isNew) return;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(wiggle, { toValue: 1, duration: 90, useNativeDriver: NATIVE }),
      Animated.timing(wiggle, { toValue: -1, duration: 180, useNativeDriver: NATIVE }),
      Animated.timing(wiggle, { toValue: 0, duration: 90, useNativeDriver: NATIVE }),
      Animated.delay(1600),
    ]));
    loop.start();
    return () => loop.stop();
  }, [isNew]); // eslint-disable-line react-hooks/exhaustive-deps

  const p = badge.progress ?? null;
  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => Animated.spring(press, { toValue: 0.88, friction: 6, tension: 300, useNativeDriver: NATIVE }).start()}
      onPressOut={() => Animated.spring(press, { toValue: 1, friction: 3, tension: 200, useNativeDriver: NATIVE }).start()}
      accessibilityLabel={`${badge.label}${badge.earned ? ", earned" : ", locked"}`}
      style={{ width: "33.33%", alignItems: "center", paddingVertical: 14, paddingHorizontal: 6 }}
    >
      <Animated.View style={{
        alignItems: "center", width: "100%", opacity: appear,
        transform: [
          { scale: Animated.multiply(appear.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }), press) },
          { rotate: wiggle.interpolate({ inputRange: [-1, 1], outputRange: ["-10deg", "10deg"] }) },
        ],
      }}>
        <BadgeEmblem id={badge.id} tier={badge.tier} earned={badge.earned} color={C.text} faint={C.faint} size={58} />
        {isNew && (
          <View style={{ position: "absolute", top: -4, right: 6, backgroundColor: C.text, borderRadius: 8, paddingHorizontal: 6, paddingVertical: 2 }}>
            <Text style={{ fontFamily: "Sora-Bold", fontSize: 8, color: C.bg, letterSpacing: 0.5 }}>NEW</Text>
          </View>
        )}
        <Text numberOfLines={2} style={{ fontFamily: "Sora-SemiBold", fontSize: 11, textAlign: "center", lineHeight: 14, marginTop: 10, color: badge.earned ? C.text : C.muted }}>
          {badge.label}
        </Text>
        {badge.earned ? (
          <Text style={{ fontFamily: "Sora", fontSize: 9, color: C.muted, marginTop: 3 }}>
            {badge.earnedAt ? new Date(badge.earnedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "Earned"}
          </Text>
        ) : p && p.current > 0 ? (
          <View style={{ width: "70%", marginTop: 6, flexDirection: "row" }}>
            <Bar value={frac(p)} height={4} delay={300 + Math.min(index, 24) * 45} />
          </View>
        ) : (
          <Text style={{ fontFamily: "Sora", fontSize: 9, color: C.muted, marginTop: 3 }}>Locked</Text>
        )}
      </Animated.View>
    </Pressable>
  );
}

/** "Next up": the locked badge you're closest to. */
function NextUp({ badge, onPress }: { badge: Badge; onPress: () => void }) {
  const bob = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(bob, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.sin), useNativeDriver: NATIVE }),
      Animated.timing(bob, { toValue: 0, duration: 1100, easing: Easing.inOut(Easing.sin), useNativeDriver: NATIVE }),
    ]));
    loop.start();
    return () => loop.stop();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const p = badge.progress!;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => ({ backgroundColor: C.text, borderRadius: 22, padding: 18, marginTop: 4, flexDirection: "row", alignItems: "center", gap: 16, opacity: pressed ? 0.9 : 1 })}>
      <Animated.View style={{ transform: [{ translateY: bob.interpolate({ inputRange: [0, 1], outputRange: [0, -5] }) }] }}>
        <BadgeEmblem id={badge.id} tier={badge.tier} earned colored={false} color={C.bg} faint={C.bg} size={52} />
      </Animated.View>
      <View style={{ flex: 1 }}>
        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 10, color: C.muted, letterSpacing: 0.8 }}>NEXT UP</Text>
        <Text style={{ fontFamily: "Sora-Bold", fontSize: 17, color: C.bg, marginTop: 2 }} numberOfLines={1}>{badge.label}</Text>
        <View style={{ flexDirection: "row", marginTop: 10 }}>
          <Bar value={frac(p)} height={6} delay={400} track="rgba(128,128,128,0.35)" fill={C.bg} />
        </View>
        <Text style={{ fontFamily: "Sora-Medium", fontSize: 11, color: C.muted, marginTop: 6 }}>
          {Math.round(frac(p) * 100)}% · {toGo(p)}
        </Text>
      </View>
    </Pressable>
  );
}

/** Small confetti burst in brand monochrome. */
function Confetti({ run }: { run: number }) {
  const pieces = useMemo(() => Array.from({ length: 30 }, (_, i) => ({
    angle: (i / 30) * Math.PI * 2 + Math.random() * 0.3,
    dist: 90 + Math.random() * 90,
    size: 5 + Math.random() * 6,
    round: i % 3 === 0,
    spin: (Math.random() - 0.5) * 900,
    shade: [C.text, C.text2, C.muted][i % 3],
  })), [run]); // eslint-disable-line react-hooks/exhaustive-deps
  const t = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!run) return;
    t.setValue(0);
    Animated.timing(t, { toValue: 1, duration: 1500, easing: Easing.out(Easing.quad), useNativeDriver: NATIVE }).start();
  }, [run]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!run) return null;
  return (
    <View pointerEvents="none" style={{ position: "absolute", left: "50%", top: "50%", width: 0, height: 0 }}>
      {pieces.map((pc, i) => (
        <Animated.View key={i} style={{
          position: "absolute", width: pc.size, height: pc.round ? pc.size : pc.size * 0.5, borderRadius: pc.round ? pc.size : 1,
          backgroundColor: pc.shade,
          opacity: t.interpolate({ inputRange: [0, 0.75, 1], outputRange: [1, 1, 0] }),
          transform: [
            { translateX: t.interpolate({ inputRange: [0, 1], outputRange: [0, Math.cos(pc.angle) * pc.dist] }) },
            // out, then falling a little
            { translateY: t.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, Math.sin(pc.angle) * pc.dist, Math.sin(pc.angle) * pc.dist + 60] }) },
            { rotate: t.interpolate({ inputRange: [0, 1], outputRange: ["0deg", `${pc.spin}deg`] }) },
          ],
        }} />
      ))}
    </View>
  );
}

/** Big emblem that springs in; confetti when earned, progress when locked. */
function BadgeDetail({ badge: incoming, onClose }: { badge: Badge | null; onClose: () => void }) {
  const last = useRef<Badge | null>(null);
  if (incoming) last.current = incoming;
  const badge = last.current;
  const pop = useRef(new Animated.Value(0)).current;
  const [burst, setBurst] = useState(0);
  useEffect(() => {
    if (!incoming) return;
    pop.setValue(0);
    Animated.spring(pop, { toValue: 1, friction: 4, tension: 70, useNativeDriver: NATIVE }).start();
    if (incoming.earned) setTimeout(() => setBurst(n => n + 1), 150);
  }, [incoming]); // eslint-disable-line react-hooks/exhaustive-deps
  const p = badge?.progress ?? null;
  return (
    <Modal visible={!!incoming} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center", padding: 28 }}>
        {badge && (
          <Pressable onPress={() => {}} style={{ width: "100%", maxWidth: 340, backgroundColor: C.bg, borderRadius: 28, padding: 26, alignItems: "center" }}>
            <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Close" style={{ position: "absolute", top: 14, right: 14, width: 32, height: 32, borderRadius: 16, backgroundColor: C.card, alignItems: "center", justifyContent: "center" }}>
              <X size={16} color={C.text} />
            </Pressable>
            <View style={{ marginTop: 10, marginBottom: 6 }}>
              <Confetti run={burst} />
              <Animated.View style={{ transform: [
                { scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) },
                { rotate: pop.interpolate({ inputRange: [0, 0.6, 1], outputRange: ["-25deg", "8deg", "0deg"] }) },
              ] }}>
                <BadgeEmblem id={badge.id} tier={badge.tier} earned={badge.earned} color={C.text} faint={C.faint} size={120} />
              </Animated.View>
            </View>
            <Text style={{ fontFamily: "Sora-Bold", fontSize: 22, color: C.text, textAlign: "center", marginTop: 10 }}>{badge.label}</Text>
            <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.text2, textAlign: "center", marginTop: 6, lineHeight: 19 }}>{badge.description}</Text>
            {badge.earned ? (
              <View style={{ marginTop: 16, backgroundColor: C.text, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7 }}>
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: C.bg }}>
                  Earned {badge.earnedAt ? new Date(badge.earnedAt).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : ""}
                </Text>
              </View>
            ) : p ? (
              <View style={{ width: "100%", marginTop: 18 }}>
                <View style={{ flexDirection: "row" }}><Bar value={frac(p)} height={10} delay={250} /></View>
                <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 8 }}>
                  <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: C.text }}>
                    {p.unit === "weeks" ? `${p.current} of ${p.target} weeks` : p.unit === "workouts" ? `${p.current} of ${p.target}` : `Best: ${fmtAmount(p.current, p.unit)}`}
                  </Text>
                  <Text style={{ fontFamily: "Sora-Medium", fontSize: 12, color: C.muted }}>{toGo(p)}</Text>
                </View>
              </View>
            ) : null}
          </Pressable>
        )}
      </Pressable>
    </Modal>
  );
}

/** Shown once when you open the case with badges you haven't seen yet. */
function Welcome({ badges: incoming, onClose }: { badges: Badge[] | null; onClose: () => void }) {
  // Keep showing the last badges while the pop-up fades out
  const last = useRef<Badge[] | null>(null);
  if (incoming?.length) last.current = incoming;
  const badges = last.current;
  const open = !!incoming?.length;
  const pop = useRef(new Animated.Value(0)).current;
  const [burst, setBurst] = useState(0);
  useEffect(() => {
    if (!open) return;
    pop.setValue(0);
    Animated.spring(pop, { toValue: 1, friction: 4, tension: 60, useNativeDriver: NATIVE }).start();
    setTimeout(() => setBurst(n => n + 1), 200);
  }, [incoming]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = (badges ?? []).slice(0, 3);
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.6)", alignItems: "center", justifyContent: "center", padding: 28 }}>
        <Animated.View style={{ width: "100%", maxWidth: 340, backgroundColor: C.bg, borderRadius: 28, padding: 26, alignItems: "center",
          transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }], opacity: pop }}>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: C.muted, letterSpacing: 1 }}>NEW IN YOUR TROPHY CASE</Text>
          <View style={{ flexDirection: "row", justifyContent: "center", gap: 6, marginTop: 18 }}>
            <Confetti run={burst} />
            {shown.map((b, i) => (
              <Animated.View key={b.id} style={{ transform: [{ translateY: pop.interpolate({ inputRange: [0, 1], outputRange: [40 + i * 20, 0] }) }] }}>
                <BadgeEmblem id={b.id} tier={b.tier} earned color={C.text} faint={C.faint} size={shown.length === 1 ? 110 : 72} />
              </Animated.View>
            ))}
          </View>
          <Text style={{ fontFamily: "Sora-Bold", fontSize: 22, color: C.text, textAlign: "center", marginTop: 16 }}>
            {badges && badges.length === 1 ? badges[0].label : `${badges?.length ?? 0} new badges!`}
          </Text>
          <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.text2, textAlign: "center", marginTop: 6, lineHeight: 19 }}>
            {badges && badges.length === 1 ? badges[0].description : shown.map(b => b.label).join(" · ") + (badges && badges.length > 3 ? ` and ${badges.length - 3} more` : "")}
          </Text>
          <Pressable onPress={onClose} style={({ pressed }) => ({ marginTop: 20, alignSelf: "stretch", height: 48, borderRadius: 14, backgroundColor: C.text, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.8 : 1 })}>
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.bg }}>Nice!</Text>
          </Pressable>
        </Animated.View>
      </Pressable>
    </Modal>
  );
}
