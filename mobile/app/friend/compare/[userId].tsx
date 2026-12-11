// Side-by-side comparison with a friend: period stats, muscle split and
// exercises you both do, with a head-to-head for each shared exercise.
import { useState } from "react";
import { View, Text, ScrollView, Pressable, Modal, ActivityIndicator } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import Svg, { Polygon, Line, Text as SvgText } from "react-native-svg";
import { ArrowLeft, ArrowUp, ArrowDown, ChevronRight, X } from "lucide-react-native";
import { apiRequest } from "@/lib/api";
import { useAuth } from "@/hooks/use-auth";
import { C, inkA } from "@/lib/theme";
import { PersonAvatar } from "@/components/social";

const PERIODS = [
  { key: 7, label: "7 days" },
  { key: 30, label: "30 days" },
  { key: 90, label: "90 days" },
  { key: 365, label: "1 year" },
  { key: 9999, label: "All time" },
] as const;

const AXES = [
  { key: "back", label: "Back" },
  { key: "chest", label: "Chest" },
  { key: "core", label: "Core" },
  { key: "shoulders", label: "Shoulders" },
  { key: "arms", label: "Arms" },
  { key: "legs", label: "Legs" },
] as const;
type Axis = typeof AXES[number]["key"];

type Totals = { workouts: number; minutes: number; volumeLbs: number };
type Gain = { name: string; pct: number; fromLbs: number; toLbs: number } | null;
type Side = Totals & { previous: Totals | null; split: Record<Axis, number>; bestGain: Gain };
type Stats = { period: number; me: Side; friend: Side; common: { name: string; muscle: string; meSets: number; friendSets: number }[] };
type ExSide = { heaviestLbs: number; bestSetLbs: number; bestSetText: string; mostReps: number; sets: number; sessions: number; perBodyweight: number | null; gainPct: number | null } | null;
type ExCompare = { name: string; muscle: string; me: ExSide; friend: ExSide };

const ME = C.text;
const THEM = inkA(0.22);

const fmtTime = (min: number) => {
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60), m = min % 60;
  return h >= 10 || m === 0 ? `${h}h` : `${h}h ${m}m`;
};
const fmtLbs = (n: number) => `${n.toLocaleString()} lbs`;
const titleCase = (s: string) => s ? s.charAt(0).toUpperCase() + s.slice(1) : "";

/** Each person's own change vs the previous period, in %. */
function change(cur: number, prev: number | undefined | null): number | null {
  if (prev == null || prev <= 0) return null;
  return Math.round(((cur - prev) / prev) * 100);
}
const fmtPct = (n: number) => `${n > 0 ? "+" : ""}${n}%`;

function ChangeTag({ pct }: { pct: number | null | undefined }) {
  if (pct == null) return <Text style={{ width: 48, textAlign: "right", fontFamily: "Sora", fontSize: 11, color: C.faint }}>—</Text>;
  const up = pct >= 0;
  return (
    <Text style={{ width: 48, textAlign: "right", fontFamily: "Sora-Medium", fontSize: 11, color: up ? C.text2 : C.danger }}>
      {up ? "▲" : "▼"}{Math.abs(pct)}%
    </Text>
  );
}

/** How far ahead the leader is, from your side: positive when you lead. */
function lead(me: number, them: number): number | null {
  if (me === them || Math.min(me, them) <= 0) return null;
  const pct = Math.round((Math.max(me, them) - Math.min(me, them)) / Math.min(me, them) * 100);
  return me > them ? pct : -pct;
}

function LeadTag({ me, them }: { me: number; them: number }) {
  const l = lead(me, them);
  if (l == null) return null;
  const up = l > 0;
  const Icon = up ? ArrowUp : ArrowDown;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
      <Icon size={13} color={up ? C.text : C.muted} strokeWidth={2.5} />
      <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: up ? C.text : C.muted }}>{Math.abs(l)}%</Text>
    </View>
  );
}

function PairBars({ label, me, them, format, meP, themP, meChange, themChange, showChange, meNote, themNote, hideLead, meMissing, themMissing }: {
  label: string; me: number; them: number; format: (n: number) => string; meP: any; themP: any;
  /** Each person's own % change vs their previous period (shown in a column on the right) */
  meChange?: number | null; themChange?: number | null; showChange?: boolean;
  meNote?: string; themNote?: string; hideLead?: boolean;
  /** No value for this person (e.g. not enough sessions): shows "—" instead of a number */
  meMissing?: boolean; themMissing?: boolean;
}) {
  const max = Math.max(me, them, 1);
  const row = (v: number, color: string, person: any, bold: boolean, chg: number | null | undefined, note?: string, missing?: boolean) => (
    <View style={{ marginTop: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        {person ? <PersonAvatar person={person} size={22} /> : <View style={{ width: 22 }} />}
        <View style={{ flex: 1 }}>
          <View style={{ height: 10, borderRadius: 5, backgroundColor: color, width: `${Math.max((Math.max(v, 0) / max) * 100, v > 0 ? 3 : 1.5)}%` as any }} />
        </View>
        <Text numberOfLines={1} style={{ minWidth: 44, flexShrink: 0, textAlign: "right", fontFamily: bold ? "Sora-SemiBold" : "Sora", fontSize: 13, color: bold ? C.text : C.muted }}>{missing ? "—" : format(v)}</Text>
        {showChange ? <ChangeTag pct={chg} /> : null}
      </View>
      {note ? <Text numberOfLines={1} style={{ fontFamily: "Sora", fontSize: 11, color: C.muted, marginLeft: 32, marginTop: 3 }}>{note}</Text> : null}
    </View>
  );
  return (
    <View style={{ marginBottom: 20 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text }}>{label}</Text>
        {hideLead ? null : <LeadTag me={me} them={them} />}
      </View>
      {row(me, ME, meP, !meMissing && (themMissing || me >= them), meChange, meNote, meMissing)}
      {row(them, THEM, themP, !themMissing && (meMissing || them > me), themChange, themNote, themMissing)}
    </View>
  );
}

function Radar({ me, them, size = 280 }: { me: Record<Axis, number>; them: Record<Axis, number>; size?: number }) {
  const cx = size / 2, cy = size / 2, r = size * 0.3;
  const max = Math.max(1, ...AXES.map(a => Math.max(me[a.key] ?? 0, them[a.key] ?? 0)));
  // Back top-left, Chest top-right, Core right, Shoulders bottom-right, Arms bottom-left, Legs left
  const angle = (i: number) => (-2 * Math.PI) / 3 + (i * Math.PI) / 3;
  const pt = (i: number, f: number) => `${cx + Math.cos(angle(i)) * r * f},${cy + Math.sin(angle(i)) * r * f}`;
  const poly = (vals: Record<Axis, number>) => AXES.map((a, i) => pt(i, Math.max((vals[a.key] ?? 0) / max, 0.02))).join(" ");
  return (
    <Svg width={size} height={size}>
      {[0.25, 0.5, 0.75, 1].map(f => (
        <Polygon key={f} points={AXES.map((_, i) => pt(i, f)).join(" ")} fill="none" stroke={inkA(0.1)} strokeWidth={1} />
      ))}
      {AXES.map((_, i) => {
        const [x, y] = pt(i, 1).split(",").map(Number);
        return <Line key={i} x1={cx} y1={cy} x2={x} y2={y} stroke={inkA(0.08)} strokeWidth={1} />;
      })}
      <Polygon points={poly(them)} fill={inkA(0.07)} stroke={inkA(0.4)} strokeWidth={1.5} strokeDasharray="4,3" />
      <Polygon points={poly(me)} fill={inkA(0.14)} stroke={C.text} strokeWidth={2} />
      {AXES.map((a, i) => {
        const x = cx + Math.cos(angle(i)) * (r + 12), y = cy + Math.sin(angle(i)) * (r + 18) + 4;
        const anchor = Math.abs(Math.cos(angle(i))) < 0.2 ? "middle" : Math.cos(angle(i)) > 0 ? "start" : "end";
        return <SvgText key={a.key} x={x} y={y} fontSize={11} fill={C.muted} textAnchor={anchor as any} fontFamily="Sora">{a.label}</SvgText>;
      })}
    </Svg>
  );
}

function SectionTitle({ children }: { children: string }) {
  return <Text style={{ fontFamily: "Sora-Bold", fontSize: 18, color: C.text, marginBottom: 14 }}>{children}</Text>;
}

function ExerciseSheet({ friendId, name, meP, themP, onClose }: { friendId: number; name: string | null; meP: any; themP: any; onClose: () => void }) {
  const { data, isLoading } = useQuery<ExCompare>({
    queryKey: ["/api/friends", friendId, "compare-exercise", name],
    queryFn: () => apiRequest("GET", `/api/friends/${friendId}/compare/exercise?name=${encodeURIComponent(name!)}`),
    enabled: !!name,
  });
  const [mode, setMode] = useState<"actual" | "fair">("actual");
  const me = data?.me, them = data?.friend;
  const weighted = (me?.heaviestLbs ?? 0) > 0 || (them?.heaviestLbs ?? 0) > 0;
  const fair = weighted && mode === "fair";
  const bothBw = me?.perBodyweight != null && them?.perBodyweight != null;
  // Actual: heaviest weight actually lifted (most reps for bodyweight moves).
  // Fair: heaviest ÷ bodyweight, or each person's own gain when a weigh-in is missing.
  const score = (s: ExSide): number => {
    if (!s) return 0;
    if (!weighted) return s.mostReps;
    if (!fair) return s.heaviestLbs;
    return bothBw ? s.perBodyweight ?? 0 : s.gainPct ?? 0;
  };
  const tie = (s: ExSide) => s?.bestSetLbs ?? 0;
  const comparable = !(fair && !bothBw && (me?.gainPct == null || them?.gainPct == null));
  const winner = me && them && comparable
    ? score(me) !== score(them) ? (score(me) > score(them) ? "me" : "them")
      : !fair && tie(me) !== tie(them) ? (tie(me) > tie(them) ? "me" : "them") : null
    : null;
  const lbs = (n: number) => `${n.toLocaleString()} lbs`;
  const themName = themP?.name?.split(" ")[0] ?? "them";

  const person = (p: any, isWinner: boolean, mine: boolean) => (
    <View style={{ flex: 1, alignItems: "center" }}>
      <View style={{ borderRadius: 999, padding: 3, borderWidth: 2, borderColor: mine ? C.text : "transparent" }}>
        {p ? <PersonAvatar person={p} size={64} /> : <View style={{ width: 64, height: 64 }} />}
      </View>
      <Text numberOfLines={1} style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text, marginTop: 8 }}>{mine ? "You" : p?.name ?? ""}</Text>
      <View style={{ height: 24, marginTop: 6, justifyContent: "center" }}>
        {isWinner && (
          <View style={{ backgroundColor: C.text, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 }}>
            <Text style={{ fontFamily: "Sora-Bold", fontSize: 10, letterSpacing: 1, color: C.bg }}>STRONGER</Text>
          </View>
        )}
      </View>
    </View>
  );

  return (
    <Modal visible={!!name} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.35)" }} />
      <View style={{ backgroundColor: C.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 36, maxHeight: "85%" }}>
        <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 16 }}>
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, letterSpacing: 1, color: C.muted }}>STRENGTH</Text>
            <Text style={{ fontFamily: "Sora-Bold", fontSize: 20, color: C.text, marginTop: 2 }}>{name}</Text>
            {data?.muscle ? <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.muted, marginTop: 2 }}>{titleCase(data.muscle)} · all time</Text> : null}
          </View>
          <Pressable onPress={onClose} hitSlop={10}><X size={22} color={C.text} /></Pressable>
        </View>
        {isLoading || !data ? (
          <ActivityIndicator color={C.text} style={{ marginVertical: 40 }} />
        ) : (
          <ScrollView showsVerticalScrollIndicator={false}>
            <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 20 }}>
              {person(meP, winner === "me", true)}
              <Text style={{ fontFamily: "Sora-Bold", fontSize: 13, color: C.muted }}>VS</Text>
              {person(themP, winner === "them", false)}
            </View>
            {weighted && (
              <View style={{ flexDirection: "row", backgroundColor: C.card, borderRadius: 999, padding: 3, marginBottom: 18 }}>
                {(["actual", "fair"] as const).map(m => (
                  <Pressable key={m} onPress={() => setMode(m)}
                    style={{ flex: 1, paddingVertical: 8, borderRadius: 999, alignItems: "center", backgroundColor: mode === m ? C.text : "transparent" }}>
                    <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: mode === m ? C.bg : C.muted }}>{m === "actual" ? "Actual" : "Fair"}</Text>
                  </Pressable>
                ))}
              </View>
            )}
            {!weighted ? (
              <>
                <PairBars label="Most reps in a set" me={me?.mostReps ?? 0} them={them?.mostReps ?? 0} format={n => `${n} reps`} meP={meP} themP={themP} />
                <PairBars label="Sessions" me={me?.sessions ?? 0} them={them?.sessions ?? 0} format={n => String(n)} meP={meP} themP={themP} />
              </>
            ) : !fair ? (
              <>
                <PairBars label="Heaviest weight" me={me?.heaviestLbs ?? 0} them={them?.heaviestLbs ?? 0} format={lbs} meP={meP} themP={themP} />
                <PairBars label="Best set (volume)" me={me?.bestSetLbs ?? 0} them={them?.bestSetLbs ?? 0} format={lbs} meP={meP} themP={themP}
                  meNote={me?.bestSetText || undefined} themNote={them?.bestSetText || undefined} />
                <PairBars label="Sessions" me={me?.sessions ?? 0} them={them?.sessions ?? 0} format={n => String(n)} meP={meP} themP={themP} />
              </>
            ) : (
              <>
                {bothBw ? (
                  <PairBars label="Heaviest weight × bodyweight" me={me!.perBodyweight!} them={them!.perBodyweight!} format={n => `${n.toFixed(2)}×`} meP={meP} themP={themP} />
                ) : (
                  <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, lineHeight: 18, marginBottom: 16 }}>
                    Bodyweight comparison needs a weigh-in from {me?.perBodyweight == null && them?.perBodyweight == null ? "both of you" : me?.perBodyweight == null ? "you" : themName}.
                  </Text>
                )}
                <PairBars label="Gain since first session" me={me?.gainPct ?? 0} them={them?.gainPct ?? 0} format={fmtPct} meP={meP} themP={themP} hideLead
                  meMissing={me?.gainPct == null} themMissing={them?.gainPct == null}
                  meNote={me?.gainPct == null ? "Needs at least two sessions" : undefined} themNote={them?.gainPct == null ? "Needs at least two sessions" : undefined} />
                <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, lineHeight: 18 }}>
                  Fair compares you to your own body and starting point, so size and experience matter less. Heaviest weight is from any set, warm-ups left out.
                </Text>
              </>
            )}
          </ScrollView>
        )}
      </View>
    </Modal>
  );
}

export default function CompareScreen() {
  const { userId } = useLocalSearchParams<{ userId: string }>();
  const friendId = Number(userId);
  const router = useRouter();
  const { user } = useAuth();
  const [period, setPeriod] = useState<number>(30);
  const [showPeriods, setShowPeriods] = useState(false);
  const [exercise, setExercise] = useState<string | null>(null);

  const { data: friend } = useQuery<any>({
    queryKey: ["/api/friends", friendId],
    queryFn: () => apiRequest("GET", `/api/friends/${friendId}`),
    enabled: !!friendId,
  });
  const { data: me } = useQuery<any>({
    queryKey: ["/api/friends", user?.id],
    queryFn: () => apiRequest("GET", `/api/friends/${user!.id}`),
    enabled: !!user?.id,
  });
  const { data: stats, isLoading, error } = useQuery<Stats>({
    queryKey: ["/api/friends", friendId, "compare-stats", period],
    queryFn: () => apiRequest("GET", `/api/friends/${friendId}/compare/stats?period=${period}`),
    enabled: !!friendId,
  });
  const periodLabel = PERIODS.find(p => p.key === period)?.label ?? "";
  const firstName = (friend?.name ?? "").split(" ")[0] || "Them";

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top"]}>
      <View style={{ flexDirection: "row", alignItems: "center", padding: 16, gap: 12 }}>
        <Pressable onPress={() => router.back()} hitSlop={10} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
          <ArrowLeft size={24} color={C.text} />
        </Pressable>
        <Text style={{ fontFamily: "Sora-Bold", fontSize: 22, color: C.text, flex: 1 }}>Comparison</Text>
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 56 }} showsVerticalScrollIndicator={false}>
        {/* Period */}
        <Pressable onPress={() => setShowPeriods(s => !s)}
          style={({ pressed }) => ({ backgroundColor: C.card, borderRadius: 14, paddingVertical: 12, alignItems: "center", opacity: pressed ? 0.7 : 1 })}>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text }}>{period === 9999 ? "All time" : `Last ${periodLabel}`}  ▾</Text>
        </Pressable>
        {showPeriods && (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
            {PERIODS.map(p => (
              <Pressable key={p.key} onPress={() => { setPeriod(p.key); setShowPeriods(false); }}
                style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: p.key === period ? C.text : C.card }}>
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: p.key === period ? C.bg : C.text }}>{p.label}</Text>
              </Pressable>
            ))}
          </View>
        )}

        {/* VS */}
        <View style={{ flexDirection: "row", alignItems: "center", marginTop: 24, marginBottom: 28 }}>
          <View style={{ flex: 1, alignItems: "center" }}>
            <View style={{ borderRadius: 999, padding: 3, borderWidth: 2, borderColor: C.text }}>
              {me ? <PersonAvatar person={me} size={84} /> : <View style={{ width: 84, height: 84 }} />}
            </View>
            <Text numberOfLines={1} style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text, marginTop: 10 }}>You</Text>
          </View>
          <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: C.text, alignItems: "center", justifyContent: "center" }}>
            <Text style={{ fontFamily: "Sora-Bold", fontSize: 13, color: C.bg }}>VS</Text>
          </View>
          <View style={{ flex: 1, alignItems: "center" }}>
            <View style={{ borderRadius: 999, padding: 3, borderWidth: 2, borderColor: "transparent" }}>
              {friend ? <PersonAvatar person={friend} size={84} /> : <View style={{ width: 84, height: 84 }} />}
            </View>
            <Text numberOfLines={1} style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text, marginTop: 10 }}>{friend?.name ?? ""}</Text>
          </View>
        </View>

        {isLoading ? (
          <ActivityIndicator color={C.text} style={{ marginVertical: 40 }} />
        ) : error || !stats ? (
          <Text style={{ fontFamily: "Sora", fontSize: 14, color: C.muted, textAlign: "center", marginVertical: 40 }}>Couldn't load the comparison.</Text>
        ) : (
          <>
            {/* Muscle split */}
            <View style={{ backgroundColor: C.card, borderRadius: 20, padding: 18, marginBottom: 16 }}>
              <SectionTitle>Muscle split</SectionTitle>
              <View style={{ alignItems: "center" }}>
                <Radar me={stats.me.split} them={stats.friend.split} />
              </View>
              <View style={{ flexDirection: "row", justifyContent: "center", gap: 18, marginTop: 4 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <View style={{ width: 14, height: 3, backgroundColor: C.text, borderRadius: 2 }} />
                  <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.text }}>You</Text>
                </View>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <View style={{ width: 14, height: 3, backgroundColor: inkA(0.4), borderRadius: 2 }} />
                  <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted }}>{firstName}</Text>
                </View>
              </View>
              <Text style={{ fontFamily: "Sora", fontSize: 11, color: C.muted, textAlign: "center", marginTop: 8 }}>Working sets per muscle group</Text>
            </View>

            {/* Stats */}
            <View style={{ backgroundColor: C.card, borderRadius: 20, padding: 18, paddingBottom: 0, marginBottom: 16 }}>
              <SectionTitle>{period === 9999 ? "Stats · all time" : `Stats · last ${periodLabel}`}</SectionTitle>
              {(() => {
                const showChange = stats.me.previous != null;
                const chg = (side: Side, key: keyof Totals) => change(side[key], side.previous?.[key]);
                const gainNote = (g: Gain) => g ? `${g.name} · ${g.fromLbs} → ${g.toLbs} lbs` : "Not enough sessions on a shared exercise yet";
                return (
                  <>
                    <PairBars label="Workouts" me={stats.me.workouts} them={stats.friend.workouts} format={n => String(n)} meP={me} themP={friend}
                      showChange={showChange} meChange={chg(stats.me, "workouts")} themChange={chg(stats.friend, "workouts")} />
                    <PairBars label="Workout time" me={stats.me.minutes} them={stats.friend.minutes} format={fmtTime} meP={me} themP={friend}
                      showChange={showChange} meChange={chg(stats.me, "minutes")} themChange={chg(stats.friend, "minutes")} />
                    <PairBars label="Total volume" me={stats.me.volumeLbs} them={stats.friend.volumeLbs} format={fmtLbs} meP={me} themP={friend}
                      showChange={showChange} meChange={chg(stats.me, "volumeLbs")} themChange={chg(stats.friend, "volumeLbs")} />
                    <PairBars label="Biggest gain on a shared exercise" hideLead
                      me={stats.me.bestGain?.pct ?? 0} them={stats.friend.bestGain?.pct ?? 0} format={fmtPct} meP={me} themP={friend}
                      meMissing={!stats.me.bestGain} themMissing={!stats.friend.bestGain}
                      meNote={gainNote(stats.me.bestGain)} themNote={gainNote(stats.friend.bestGain)} />
                    {showChange && (
                      <Text style={{ fontFamily: "Sora", fontSize: 11, color: C.muted, marginTop: -8, marginBottom: 16, lineHeight: 16 }}>
                        ▲▼ is each person's change from the {periodLabel} before. Biggest gain compares the heaviest weight in this period with the best before it.
                      </Text>
                    )}
                  </>
                );
              })()}
            </View>

            {/* Exercises in common */}
            <View style={{ backgroundColor: C.card, borderRadius: 20, padding: 18, paddingBottom: 6 }}>
              <SectionTitle>Exercises in common</SectionTitle>
              {stats.common.length === 0 ? (
                <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.muted, marginBottom: 12 }}>
                  No exercises in common yet. Once you've both logged the same exercise, you can compare it here.
                </Text>
              ) : stats.common.map((ex, i) => (
                <Pressable key={ex.name} onPress={() => setExercise(ex.name)}
                  style={({ pressed }) => ({
                    flexDirection: "row", alignItems: "center", paddingVertical: 13,
                    borderTopWidth: i === 0 ? 0 : 1, borderTopColor: C.line, opacity: pressed ? 0.6 : 1,
                  })}>
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text }}>{ex.name}</Text>
                    <Text numberOfLines={1} style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, marginTop: 2 }}>
                      {ex.muscle ? `${titleCase(ex.muscle)} · ` : ""}you {ex.meSets} sets · {firstName} {ex.friendSets}
                    </Text>
                  </View>
                  <ChevronRight size={18} color={C.muted} />
                </Pressable>
              ))}
            </View>
          </>
        )}
      </ScrollView>

      <ExerciseSheet friendId={friendId} name={exercise} meP={me} themP={friend} onClose={() => setExercise(null)} />
    </SafeAreaView>
  );
}
