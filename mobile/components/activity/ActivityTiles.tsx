/**
 * Home cards for steps, sleep, calories burned and distance, each opening a
 * detail page with history, the day's source, manual entry and Apple Health sync.
 */
import { useMemo, useState } from "react";
import { View, Text, Pressable, TextInput } from "react-native";
import { useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { Footprints, Moon, Zap, Route, ChevronRight, Plus, Pencil, Trash2, Timer } from "lucide-react-native";
import { apiRequest } from "@/lib/api";
import { C, inkA, isDark } from "@/lib/theme";
import { Tile } from "@/components/ui/Tile";
import { Ring } from "@/components/ui/Ring";
import { ExpandCardModal } from "@/components/ExpandCardModal";
import { buildChartBars } from "@/lib/chart-utils";
import { formatDate, todayStr } from "@/lib/utils";
import { useUnits, type Units } from "@/lib/weather";
import {
  useActivity, useDistanceBoard, kcalFor, sourceLabel, fmtSleep, parseSleep, distUnit, metersToUnit, unitToMeters, fmtDist,
  fmtDuration, parseDuration, fmtPace,
  ACTIVITY_KEY, type ActivityDay, type ActivityData, type DistanceEntry,
} from "@/lib/activity";

type Metric = "steps" | "sleep" | "kcal" | "distance";

export function ActivityTiles() {
  const { data } = useActivity();
  const units = useUnits();
  const { data: board } = useDistanceBoard(7);
  const [open, setOpen] = useState<Metric | null>(null);

  const today = todayStr();
  const t = data?.days.find(d => d.date === today);
  const goals = data?.goals ?? { steps: 10_000, sleepMinutes: 480 };
  const kcal = kcalFor(t);
  const myRank = board ? board.rows.findIndex(r => r.isMe) + 1 : 0;

  return (
    <>
      <View style={{ flexDirection: "row", gap: 10, marginTop: 10 }}>
        <Tile title="Steps" Icon={Footprints} onPress={() => setOpen("steps")}
          value={t?.steps != null ? t.steps.toLocaleString() : "—"} unit={`of ${goals.steps.toLocaleString()}`}>
          <Ring progress={(t?.steps ?? 0) / goals.steps} size={52} />
        </Tile>
        <Tile title="Sleep" Icon={Moon} onPress={() => setOpen("sleep")}
          value={fmtSleep(t?.sleepMinutes)} unit={`of ${fmtSleep(goals.sleepMinutes)} goal`}>
          <Ring progress={(t?.sleepMinutes ?? 0) / goals.sleepMinutes} size={52} />
        </Tile>
      </View>
      <View style={{ flexDirection: "row", gap: 10, marginTop: 10 }}>
        <Tile title="Burned" Icon={Zap} onPress={() => setOpen("kcal")}
          value={kcal.value.toLocaleString()} unit={kcal.source === "estimate" ? "kcal (est.)" : "kcal"}>
          <MiniBars values={lastDays(data, 7).map(d => kcalFor(d).value)} />
        </Tile>
        <Tile title="Distance" Icon={Route} onPress={() => setOpen("distance")}
          value={fmtDist(t?.distanceM ?? 0, units)}
          unit={board && board.rows.length > 1 ? `${distUnit(units)} · #${myRank} of ${board.rows.length}` : `${distUnit(units)} today`}>
          <MiniBars values={lastDays(data, 7).map(d => d?.distanceM ?? 0)} />
        </Tile>
      </View>

      {data && open && (
        <MetricDetail metric={open} data={data} units={units} onClose={() => setOpen(null)} />
      )}
    </>
  );
}

/** Last n days (oldest first), undefined where nothing was recorded. */
function lastDays(data: ActivityData | undefined, n: number): (ActivityDay | undefined)[] {
  const by = new Map((data?.days ?? []).map(d => [d.date, d]));
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(); d.setDate(d.getDate() - (n - 1 - i));
    return by.get(d.toLocaleDateString("en-CA"));
  });
}

function MiniBars({ values }: { values: number[] }) {
  const max = Math.max(...values, 1);
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 3, height: 40 }}>
      {values.map((v, i) => (
        <View key={i} style={{ width: 5, borderRadius: 3, height: Math.max(6, (v / max) * 40), backgroundColor: v > 0 ? (i === values.length - 1 ? C.text : inkA(0.45)) : C.faint }} />
      ))}
    </View>
  );
}

// ── Detail page ─────────────────────────────────────────────────────────────

const META: Record<Metric, { title: string; Icon: any; chart: string }> = {
  steps:    { title: "Steps", Icon: Footprints, chart: "DAILY STEPS" },
  sleep:    { title: "Sleep", Icon: Moon, chart: "HOURS ASLEEP" },
  kcal:     { title: "Calories burned", Icon: Zap, chart: "ACTIVE CALORIES" },
  distance: { title: "Distance", Icon: Route, chart: "DISTANCE" },
};

function MetricDetail({ metric, data, units, onClose }: { metric: Metric; data: ActivityData; units: Units; onClose: () => void }) {
  const router = useRouter();
  const [period, setPeriod] = useState<7 | 30 | 90>(7);
  const [selIdx, setSelIdx] = useState<number | null>(null);
  const today = todayStr();
  const { title, Icon, chart } = META[metric];
  const unit = distUnit(units);

  const valueOf = (d: ActivityDay | undefined): number => {
    if (!d) return 0;
    if (metric === "steps") return d.steps ?? 0;
    if (metric === "sleep") return (d.sleepMinutes ?? 0) / 60;
    if (metric === "kcal") return kcalFor(d).value;
    return metersToUnit(d.distanceM ?? 0, units);
  };
  const bars = useMemo(
    () => buildChartBars(data.days.map(d => ({ date: d.date, value: valueOf(d) })), period),
    [data, period, metric, units], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const goal = metric === "steps" ? data.goals.steps : metric === "sleep" ? data.goals.sleepMinutes / 60 : undefined;
  const max = Math.max(...bars.map(b => b.value), goal ?? 0, metric === "steps" ? 1000 : 1);

  const selDate = (period !== 90 && selIdx !== null && bars[selIdx]?.date) ? bars[selIdx].date! : today;
  const day = data.days.find(d => d.date === selDate);
  const recorded = bars.filter(b => b.value > 0);
  const avg = recorded.length ? recorded.reduce((s, b) => s + b.value, 0) / recorded.length : 0;
  const total = recorded.reduce((s, b) => s + b.value, 0);
  const best = recorded.length ? Math.max(...recorded.map(b => b.value)) : 0;

  const fmt = (v: number) => metric === "steps" ? Math.round(v).toLocaleString()
    : metric === "sleep" ? fmtSleep(Math.round(v * 60))
    : metric === "kcal" ? Math.round(v).toLocaleString()
    : v.toFixed(1);

  const stats = metric === "steps" ? [
    { label: "AVG / DAY", value: fmt(avg), unit: "steps" },
    { label: "BEST DAY", value: fmt(best), unit: "steps" },
    { label: "GOAL MET", value: String(recorded.filter(b => b.value >= data.goals.steps).length), unit: `of ${period}d` },
  ] : metric === "sleep" ? [
    { label: "AVG / NIGHT", value: fmt(avg), unit: "asleep" },
    { label: "LONGEST", value: fmt(best), unit: "asleep" },
    { label: "GOAL MET", value: String(recorded.filter(b => b.value * 60 >= data.goals.sleepMinutes).length), unit: `of ${period}d` },
  ] : metric === "kcal" ? [
    { label: "AVG / DAY", value: fmt(avg), unit: "kcal" },
    { label: "BEST DAY", value: fmt(best), unit: "kcal" },
    { label: "TOTAL", value: fmt(total), unit: "kcal" },
  ] : [
    { label: "TOTAL", value: total.toFixed(1), unit },
    { label: "AVG / DAY", value: avg.toFixed(1), unit },
    { label: "LONGEST", value: best.toFixed(1), unit },
  ];

  // Big number + source for the selected day
  const kc = kcalFor(day);
  const big = metric === "steps" ? (day?.steps != null ? day.steps.toLocaleString() : "—")
    : metric === "sleep" ? fmtSleep(day?.sleepMinutes)
    : metric === "kcal" ? kc.value.toLocaleString()
    : fmtDist(day?.distanceM ?? null, units);
  const sub = metric === "steps" ? `of ${data.goals.steps.toLocaleString()} steps`
    : metric === "sleep" ? `asleep · goal ${fmtSleep(data.goals.sleepMinutes)}`
    : metric === "kcal" ? "active kcal" : `${unit}`;
  const src = metric === "steps" ? day?.stepsSource : metric === "sleep" ? day?.sleepSource
    : metric === "kcal" ? kc.source : day?.distanceSource;
  const dayLabel = selDate === today ? (metric === "sleep" ? "LAST NIGHT" : "TODAY") : formatDate(selDate).toUpperCase();

  return (
    <ExpandCardModal
      visible onClose={onClose} bgColor={C.bg} isDark={isDark} glowColor={C.text}
      title={title} icon={<Icon size={18} color={C.text} />}
      period={period} onPeriodChange={setPeriod}
      chartBars={bars} chartMaxValue={max} goalValue={goal} chartLabel={chart}
      onSelectedIndexChange={setSelIdx}
      formatValue={(v) => metric === "distance" ? `${v.toFixed(1)} ${unit}` : fmt(v)}
      stats={stats}
      logSection={
        <View style={{ marginTop: 8 }}>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: inkA(0.4), letterSpacing: 0.6, marginBottom: 10 }}>{dayLabel}</Text>
          {metric === "distance"
            ? <DistanceLog date={selDate} day={day} units={units} />
            : <EntryRow metric={metric} date={selDate} day={day} units={units} />}
          {metric === "kcal" && (
            <Text style={{ fontFamily: "Sora", fontSize: 12, color: inkA(0.5), lineHeight: 18, marginTop: 10 }}>
              {kc.source === "estimate"
                ? `Estimated from your workouts (${day?.estimatedWorkoutKcal ?? 0} kcal, by length and how much you lifted) and your ${day?.steps ? "steps" : "distance"} (${day?.estimatedMoveKcal ?? 0} kcal), using your latest weight. Sync Apple Health to use your watch's number instead.`
                : "Active calories only, not the calories your body burns at rest."}
            </Text>
          )}
          <Pressable onPress={() => { onClose(); router.push("/health-sync"); }}
            style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 18, paddingVertical: 14, borderTopWidth: 1, borderTopColor: inkA(0.1), opacity: pressed ? 0.6 : 1 })}>
            <View>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text }}>
                {data.appleHealth.connected ? "Apple Health sync is on" : "Sync from Apple Health"}
              </Text>
              <Text style={{ fontFamily: "Sora", fontSize: 11, color: inkA(0.5), marginTop: 2 }}>
                {data.appleHealth.lastSyncAt ? `Last synced ${new Date(data.appleHealth.lastSyncAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`
                  : "iPhone, Apple Watch, and apps like Garmin, Oura and Whoop"}
              </Text>
            </View>
            <ChevronRight size={18} color={inkA(0.4)} />
          </Pressable>
        </View>
      }
    >
      <View style={{ alignItems: "center", marginBottom: 28, marginTop: 8 }}>
        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 64, color: C.text, lineHeight: 70 }}>{big}</Text>
        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: inkA(0.5) }}>{sub}</Text>
        {!!src && <Text style={{ fontFamily: "Sora", fontSize: 12, color: inkA(0.45), marginTop: 6 }}>{sourceLabel(src)}</Text>}
        {/* Same place as the Water and Creatine goals: right under the day's number */}
        {(metric === "steps" || metric === "sleep") && <GoalRow metric={metric} goals={data.goals} />}
      </View>
    </ExpandCardModal>
  );
}

// ── Distance: a list of runs/walks for the day, each with an optional time ──

function DistanceLog({ date, day, units }: { date: string; day: ActivityDay | undefined; units: Units }) {
  const qc = useQueryClient();
  const entries = day?.distanceEntries ?? [];
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const unit = distUnit(units);
  const logged = entries.reduce((s, e) => s + e.meters, 0);
  const device = day?.deviceDistanceM ?? null;

  const refresh = () => {
    qc.invalidateQueries({ queryKey: [ACTIVITY_KEY] });
    qc.invalidateQueries({ queryKey: ["/api/friends/distance-leaderboard"] });
  };
  const remove = async (id: number) => {
    try { await apiRequest("DELETE", `/api/activity/distance/${id}`); refresh(); } catch { /* list refreshes anyway */ }
  };

  return (
    <View>
      {entries.map((e, i) => editing === e.id ? (
        <DistanceForm key={e.id} date={date} units={units} entry={e} onDone={() => { setEditing(null); refresh(); }} onCancel={() => setEditing(null)} />
      ) : (
        <View key={e.id} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 12, borderTopWidth: i ? 1 : 0, borderTopColor: inkA(0.08) }}>
          <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: inkA(0.07), alignItems: "center", justifyContent: "center", marginRight: 12 }}>
            <Route size={16} color={C.text} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text }}>
              {fmtDist(e.meters, units, 2)} {unit}
              {e.durationSec ? <Text style={{ fontFamily: "Sora-Medium", color: inkA(0.55) }}>{`  ·  ${fmtDuration(e.durationSec)}`}</Text> : null}
            </Text>
            <Text style={{ fontFamily: "Sora", fontSize: 11, color: inkA(0.5), marginTop: 2 }}>
              {e.durationSec ? `${fmtPace(e.meters, e.durationSec, units)} /${unit} pace` : "No time added"}
            </Text>
          </View>
          <Pressable onPress={() => setEditing(e.id)} hitSlop={8} accessibilityLabel="Edit run" style={{ padding: 8 }}>
            <Pencil size={16} color={inkA(0.55)} />
          </Pressable>
          <Pressable onPress={() => remove(e.id)} hitSlop={8} accessibilityLabel="Delete run" style={{ padding: 8 }}>
            <Trash2 size={16} color={inkA(0.55)} />
          </Pressable>
        </View>
      ))}

      {editing === "new" || !entries.length ? (
        <View style={{ marginTop: entries.length ? 8 : 0 }}>
          <DistanceForm date={date} units={units} onDone={() => { setEditing(null); refresh(); }}
            onCancel={entries.length ? () => setEditing(null) : undefined} />
        </View>
      ) : (
        <Pressable onPress={() => setEditing("new")}
          style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, marginTop: 10, paddingVertical: 12, borderRadius: 12, borderWidth: 1, borderColor: inkA(0.15), borderStyle: "dashed", opacity: pressed ? 0.6 : 1 })}>
          <Plus size={15} color={C.text} />
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text }}>Add another</Text>
        </Pressable>
      )}

      {device != null && (
        <Text style={{ fontFamily: "Sora", fontSize: 12, color: inkA(0.5), lineHeight: 18, marginTop: 12 }}>
          {device >= logged
            ? `Apple Health counted ${fmtDist(device, units)} ${unit} today, which already includes anything you did with your phone or watch, so that's the day's total.`
            : `Your runs add up to more than Apple Health's ${fmtDist(device, units)} ${unit}, so the day's total uses your runs.`}
        </Text>
      )}
    </View>
  );
}

function DistanceForm({ date, units, entry, onDone, onCancel }: {
  date: string; units: Units; entry?: DistanceEntry; onDone: () => void; onCancel?: () => void;
}) {
  const unit = distUnit(units);
  const [dist, setDist] = useState(entry ? fmtDist(entry.meters, units, 2) : "");
  const [time, setTime] = useState(entry?.durationSec ? fmtDuration(entry.durationSec) : "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const n = Number(dist.replace(/,/g, ""));
  const meters = dist.trim() && Number.isFinite(n) && n > 0 ? Math.round(unitToMeters(n, units)) : null;
  const secs = parseDuration(time);
  const timeBad = secs != null && (!Number.isFinite(secs) || secs <= 0);
  const preview = meters && secs && !timeBad
    ? `${fmtDuration(secs)} · ${fmtPace(meters, secs, units)} /${unit} pace` : null;

  const save = async () => {
    if (!meters) return setErr(`Enter a distance in ${unit}`);
    if (timeBad) return setErr("Time looks off. Try 32:15 or 1:05:00");
    setBusy(true); setErr(null);
    try {
      if (entry) await apiRequest("PATCH", `/api/activity/distance/${entry.id}`, { meters, durationSec: secs });
      else await apiRequest("POST", "/api/activity/distance", { date, meters, durationSec: secs });
      setDist(""); setTime("");
      onDone();
    } catch (e: any) { setErr(e?.message ?? "Couldn't save"); }
    finally { setBusy(false); }
  };

  const input = { fontFamily: "Sora", fontSize: 14, color: C.text, backgroundColor: inkA(0.07), borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11, outlineStyle: "none" } as any;
  return (
    <View>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: "Sora-Medium", fontSize: 11, color: inkA(0.5), marginBottom: 5 }}>Distance ({unit})</Text>
          <TextInput value={dist} onChangeText={setDist} placeholder="3.1" placeholderTextColor={inkA(0.35)}
            keyboardType="decimal-pad" accessibilityLabel={`Distance in ${unit}`} style={input} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: "Sora-Medium", fontSize: 11, color: inkA(0.5), marginBottom: 5 }}>Time (optional)</Text>
          <TextInput value={time} onChangeText={setTime} placeholder="28:30" placeholderTextColor={inkA(0.35)}
            keyboardType="numbers-and-punctuation" onSubmitEditing={save} accessibilityLabel="Run time" style={input} />
        </View>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 10 }}>
        <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 5 }}>
          {preview ? <><Timer size={13} color={inkA(0.5)} /><Text style={{ fontFamily: "Sora-Medium", fontSize: 12, color: inkA(0.6) }}>{preview}</Text></>
            : <Text style={{ fontFamily: "Sora", fontSize: 11, color: inkA(0.4) }}>Time as 28:30, 1:05:00 or 45 (minutes)</Text>}
        </View>
        {onCancel && (
          <Pressable onPress={onCancel} hitSlop={6} style={{ paddingHorizontal: 8, paddingVertical: 10 }}>
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: inkA(0.55) }}>Cancel</Text>
          </Pressable>
        )}
        <Pressable onPress={save} disabled={busy || !dist.trim()}
          style={({ pressed }) => ({ backgroundColor: C.text, borderRadius: 12, paddingHorizontal: 18, paddingVertical: 10, opacity: busy || !dist.trim() ? 0.4 : pressed ? 0.7 : 1 })}>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.bg }}>{entry ? "Save" : "Add"}</Text>
        </Pressable>
      </View>
      {err && <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.danger, marginTop: 6 }}>{err}</Text>}
    </View>
  );
}

// ── Manual entry for one day ─────────────────────────────────────────────────

function EntryRow({ metric, date, day, units }: { metric: Metric; date: string; day: ActivityDay | undefined; units: Units }) {
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const field = metric === "steps" ? "steps" : metric === "sleep" ? "sleepMinutes" : metric === "kcal" ? "activeKcal" : "distanceM";
  const manual = (metric === "steps" ? day?.stepsSource : metric === "sleep" ? day?.sleepSource : metric === "kcal" ? day?.activeKcalSource : day?.distanceSource) === "manual";
  const placeholder = metric === "steps" ? "Steps, e.g. 8500" : metric === "sleep" ? "Hours asleep, e.g. 7h 30m"
    : metric === "kcal" ? "Active kcal from your tracker" : `Distance in ${distUnit(units)}, e.g. 3.1`;

  const save = async (clear = false) => {
    let value: number | null = null;
    if (!clear) {
      const n = Number(text.replace(/,/g, ""));
      if (metric === "sleep") value = parseSleep(text);
      else if (metric === "distance") value = Number.isFinite(n) && text.trim() ? Math.round(unitToMeters(n, units)) : null;
      else value = Number.isFinite(n) && text.trim() ? Math.round(n) : null;
      if (value == null || value < 0) return setErr("Enter a number");
    }
    setBusy(true); setErr(null);
    try {
      await apiRequest("PUT", `/api/activity/${date}`, { [field]: value });
      setText("");
      qc.invalidateQueries({ queryKey: [ACTIVITY_KEY] });
      qc.invalidateQueries({ queryKey: ["/api/friends/distance-leaderboard"] });
    } catch (e: any) { setErr(e?.message ?? "Couldn't save"); }
    finally { setBusy(false); }
  };

  return (
    <View>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <TextInput value={text} onChangeText={setText} placeholder={placeholder} placeholderTextColor={inkA(0.4)}
          keyboardType={metric === "sleep" ? "default" : "decimal-pad"} onSubmitEditing={() => save()}
          style={{ flex: 1, fontFamily: "Sora", fontSize: 14, color: C.text, backgroundColor: inkA(0.07), borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11, outlineStyle: "none" } as any} />
        <Pressable onPress={() => save()} disabled={busy || !text.trim()}
          style={({ pressed }) => ({ backgroundColor: C.text, borderRadius: 12, paddingHorizontal: 16, justifyContent: "center", opacity: busy || !text.trim() ? 0.4 : pressed ? 0.7 : 1 })}>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.bg }}>Save</Text>
        </Pressable>
      </View>
      {manual && (
        <Pressable onPress={() => save(true)} disabled={busy} style={{ marginTop: 8, alignSelf: "flex-start" }}>
          <Text style={{ fontFamily: "Sora-Medium", fontSize: 12, color: inkA(0.5) }}>
            {metric === "kcal" ? "Remove my number (use the estimate)" : "Remove what I entered"}
          </Text>
        </Pressable>
      )}
      {err && <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.danger, marginTop: 6 }}>{err}</Text>}
    </View>
  );
}

function GoalRow({ metric, goals }: { metric: "steps" | "sleep"; goals: ActivityData["goals"] }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const current = metric === "steps" ? `${goals.steps.toLocaleString()} steps` : fmtSleep(goals.sleepMinutes);

  const save = async () => {
    const body = metric === "steps"
      ? { steps: Math.round(Number(text.replace(/,/g, ""))) }
      : { sleepMinutes: parseSleep(text) ?? NaN };
    if (!Number.isFinite(Object.values(body)[0])) return setErr("Enter a number");
    try {
      await apiRequest("PATCH", "/api/activity/goals", body);
      qc.invalidateQueries({ queryKey: [ACTIVITY_KEY] });
      setEditing(false); setText(""); setErr(null);
    } catch (e: any) { setErr(e?.message ?? "Couldn't save"); }
  };

  if (!editing) {
    return (
      <Pressable onPress={() => setEditing(true)} hitSlop={6} style={({ pressed }) => ({ marginTop: 14, alignSelf: "center", opacity: pressed ? 0.6 : 1, borderRadius: 999, borderWidth: 1, borderColor: inkA(0.15), paddingHorizontal: 14, paddingVertical: 7, flexDirection: "row", gap: 6 })}>
        <Text style={{ fontFamily: "Sora-Medium", fontSize: 12, color: C.text }}>Daily goal: {current}</Text>
        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: C.muted }}>· Edit</Text>
      </Pressable>
    );
  }
  return (
    <View style={{ marginTop: 14, alignSelf: "stretch" }}>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <TextInput value={text} onChangeText={setText} autoFocus onSubmitEditing={save}
          placeholder={metric === "steps" ? "Daily step goal, e.g. 10000" : "Sleep goal, e.g. 8h"} placeholderTextColor={inkA(0.4)}
          style={{ flex: 1, fontFamily: "Sora", fontSize: 14, color: C.text, backgroundColor: inkA(0.07), borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11, outlineStyle: "none" } as any} />
        <Pressable onPress={save} style={{ backgroundColor: C.text, borderRadius: 12, paddingHorizontal: 16, justifyContent: "center" }}>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.bg }}>Save</Text>
        </Pressable>
      </View>
      {err && <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.danger, marginTop: 6 }}>{err}</Text>}
    </View>
  );
}
