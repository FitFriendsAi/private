import { useMemo, useState } from "react";
import { View, Text, ScrollView, Pressable, Modal, TextInput, ActivityIndicator } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Check, X } from "lucide-react-native";
import { apiRequest } from "@/lib/api";
import { todayStr } from "@/lib/utils";
import { C, inkA } from "@/lib/theme";

// ── Types & date helpers ─────────────────────────────────────────────────────

interface Task { id: number; date: string; title: string; time: string | null; done: boolean }
interface DoneWorkout { id: number; date: string; name: string; durationMinutes: number | null; completed: boolean }
interface Schedule { tasks: Task[]; workouts: DoneWorkout[] }

const DAY_NAMES = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const asDate = (iso: string) => new Date(`${iso}T12:00:00`);
function addDays(iso: string, n: number): string {
  const d = asDate(iso); d.setDate(d.getDate() + n);
  return d.toLocaleDateString("en-CA");
}
const daysBetween = (a: string, b: string) => Math.round((asDate(b).getTime() - asDate(a).getTime()) / 86_400_000);

/** "18:30" → "6:30 PM" */
function fmtTaskTime(t: string | null): string {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`;
}

/** "6pm", "6:30 p.m.", "18:30" → "18:30". undefined = empty, null = not a time. */
function parseTime(raw: string): string | null | undefined {
  const s = raw.trim().toLowerCase().replace(/\./g, "");
  if (!s) return undefined;
  let m = s.match(/^(\d{1,2})(?::?(\d{2}))?\s*(am|pm|a|p)$/);
  if (m) {
    let h = Number(m[1]); const min = Number(m[2] ?? 0);
    if (h < 1 || h > 12 || min > 59) return null;
    if (m[3].startsWith("p") && h !== 12) h += 12;
    if (m[3].startsWith("a") && h === 12) h = 0;
    return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
  }
  m = s.match(/^(\d{1,2}):(\d{2})$/);
  if (m && Number(m[1]) < 24 && Number(m[2]) < 60) return `${m[1].padStart(2, "0")}:${m[2]}`;
  return null;
}

/** "Call mom 6pm" → { title: "Call mom", time: "18:00" }. Only times with am/pm or a colon count. */
function splitTrailingTime(text: string): { title: string; time: string | null } {
  const m = text.trim().match(/^(.*\S)\s+(?:at\s+)?(\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)|\d{1,2}:\d{2})$/i);
  const t = m ? parseTime(m[2]) : null;
  return m && t ? { title: m[1], time: t } : { title: text.trim(), time: null };
}

// ── Screen ───────────────────────────────────────────────────────────────────

export default function ScheduleScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const today = todayStr();
  const [back, setBack] = useState(0);           // days shown before today
  const start = addDays(today, -back), end = addDays(today, 13);
  const [open, setOpen] = useState<Set<string>>(() => new Set([today]));
  const [sheet, setSheet] = useState<{ task: Task | null; date: string } | null>(null);

  const key = ["/api/schedule", start, end];
  const { data, isLoading } = useQuery<Schedule>({ queryKey: key, queryFn: () => apiRequest("GET", `/api/schedule?start=${start}&end=${end}`) });
  const { data: routine } = useQuery<any>({ queryKey: ["/api/routine/active"], queryFn: () => apiRequest("GET", "/api/routine/active") });

  const dates = useMemo(() => Array.from({ length: back + 14 }, (_, i) => addDays(start, i)), [start, back]);

  // Workouts: what was logged, and for today onward what the routine has next
  const todayDone = !!data?.workouts.some(w => w.date === today && w.completed);
  const plannedFor = (date: string) => {
    const days: any[] = routine?.days ?? [];
    const k = daysBetween(today, date);
    if (!days.length || k < 0 || (k === 0 && todayDone)) return null;
    return days[(routine.currentIndex + k - (todayDone ? 1 : 0)) % days.length] ?? null;
  };

  const toggleDay = (d: string) => setOpen(prev => { const n = new Set(prev); n.has(d) ? n.delete(d) : n.add(d); return n; });
  const refresh = () => qc.invalidateQueries({ queryKey: ["/api/schedule"] });

  const toggleTask = async (t: Task) => {
    qc.setQueryData<Schedule>(key, old => old && { ...old, tasks: old.tasks.map(x => x.id === t.id ? { ...x, done: !t.done } : x) });
    try { await apiRequest("PATCH", `/api/tasks/${t.id}`, { done: !t.done }); } finally { refresh(); }
  };
  const addTask = async (date: string, text: string) => {
    const { title, time } = splitTrailingTime(text);
    if (!title) return;
    await apiRequest("POST", "/api/tasks", { date, title, time });
    refresh();
  };

  const goBack = () => (router.canGoBack() ? router.back() : router.replace("/(tabs)"));

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top"]}>
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 22, paddingTop: 8, paddingBottom: 60, width: "100%", maxWidth: 560, alignSelf: "center" }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
          <Pressable onPress={goBack} hitSlop={10} accessibilityLabel="Back" style={{ marginLeft: -6, width: 32, height: 32, justifyContent: "center" }}>
            <ChevronLeft size={24} color={C.text} strokeWidth={1.75} />
          </Pressable>
          <Pressable onPress={() => setSheet({ task: null, date: today })} hitSlop={8}>
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text }}>Add task</Text>
          </Pressable>
        </View>
        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text }}>Schedule</Text>

        <Pressable onPress={() => setBack(b => b + 7)} hitSlop={6} style={{ marginTop: 4 }}>
          <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted }}>Show earlier days</Text>
        </Pressable>

        {isLoading ? <ActivityIndicator color={C.muted} style={{ marginTop: 80 }} /> : dates.map((date, i) => {
          const newMonth = i === 0 || date.slice(5, 7) !== dates[i - 1].slice(5, 7);
          return (
            <View key={date}>
              {newMonth && (
                <Text style={{ fontFamily: "Sora-Bold", fontSize: 30, color: C.faint, letterSpacing: -1, marginTop: i === 0 ? 10 : 30, marginBottom: 6 }}>
                  {MONTH_NAMES[Number(date.slice(5, 7)) - 1]}
                </Text>
              )}
              <DayRow
                date={date} today={today} expanded={open.has(date)} onToggle={() => toggleDay(date)}
                tasks={(data?.tasks ?? []).filter(t => t.date === date)}
                workouts={(data?.workouts ?? []).filter(w => w.date === date)}
                planned={plannedFor(date)}
                onToggleTask={toggleTask}
                onEditTask={(t) => setSheet({ task: t, date: t.date })}
                onAdd={(text) => addTask(date, text)}
                onOpenWorkout={(id) => router.push({ pathname: "/workout-detail/[workoutId]", params: { workoutId: String(id) } })}
                onOpenPlanned={(templateId) => router.push({ pathname: "/routine/[templateId]", params: { templateId: String(templateId) } })}
              />
            </View>
          );
        })}
      </ScrollView>

      {sheet && (
        <TaskSheet task={sheet.task} date={sheet.date} today={today}
          onClose={() => setSheet(null)} onSaved={() => { setSheet(null); refresh(); }} />
      )}
    </SafeAreaView>
  );
}

// ── Day row: rotated date on the side, weekday across the top ────────────────

const DATE_W = 54, DATE_H = 104, DATE_FS = 50;

function RotatedDate({ n, color }: { n: number; color: string }) {
  return (
    <View style={{ width: DATE_W, height: DATE_H }}>
      <Text style={{
        position: "absolute", width: DATE_H, height: DATE_W, lineHeight: DATE_W,
        left: (DATE_W - DATE_H) / 2, top: (DATE_H - DATE_W) / 2,
        fontFamily: "Sora-Bold", fontSize: DATE_FS, letterSpacing: -2, color, textAlign: "right",
        transform: [{ rotate: "-90deg" }],
      }}>{n}</Text>
    </View>
  );
}

function DayRow({ date, today, expanded, onToggle, tasks, workouts, planned, onToggleTask, onEditTask, onAdd, onOpenWorkout, onOpenPlanned }: {
  date: string; today: string; expanded: boolean; onToggle: () => void;
  tasks: Task[]; workouts: DoneWorkout[]; planned: any | null;
  onToggleTask: (t: Task) => void; onEditTask: (t: Task) => void; onAdd: (text: string) => Promise<void>;
  onOpenWorkout: (id: number) => void; onOpenPlanned: (templateId: number) => void;
}) {
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const past = date < today, isToday = date === today;
  const d = asDate(date);
  const ink = past ? C.muted : C.text;
  const doneCount = tasks.filter(t => t.done).length;
  const rest = planned && (planned.type === "rest" || planned.type === "active_recovery");

  const summary = [
    ...workouts.map(w => `${w.name}${w.completed ? " ✓" : ""}`),
    planned ? (rest ? (planned.dayLabel || "Rest day") : planned.dayLabel || "Workout") : null,
    tasks.length ? (doneCount ? `${doneCount} of ${tasks.length} done` : `${tasks.length} task${tasks.length > 1 ? "s" : ""}`) : null,
  ].filter(Boolean).join(" · ");

  const submit = async () => {
    if (!draft.trim() || saving) return;
    setSaving(true);
    try { await onAdd(draft); setDraft(""); } finally { setSaving(false); }
  };

  return (
    <View style={{ flexDirection: "row", borderTopWidth: 1, borderTopColor: C.line, paddingVertical: 16 }}>
      <Pressable onPress={onToggle} accessibilityLabel={`${DAY_NAMES[d.getDay()]} ${d.getDate()}`}>
        <RotatedDate n={d.getDate()} color={ink} />
      </Pressable>
      <View style={{ width: 1, height: DATE_H, backgroundColor: C.line, marginHorizontal: 14 }} />

      <View style={{ flex: 1, minHeight: DATE_H }}>
        <Pressable onPress={onToggle}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={{ fontFamily: "Sora-Bold", fontSize: 28, letterSpacing: -0.8, color: ink }} numberOfLines={1} adjustsFontSizeToFit>
              {DAY_NAMES[d.getDay()]}
            </Text>
            {isToday && <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: C.text }} />}
          </View>
          <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, marginTop: 2 }}>
            {`${MONTH_NAMES[d.getMonth()]} ${d.getDate()}`}{isToday ? " — Today" : ""}
          </Text>
          {!expanded && !!summary && (
            <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: C.text2, marginTop: 10 }} numberOfLines={1}>{summary}</Text>
          )}
        </Pressable>

        {expanded && (
          <View style={{ marginTop: 12 }}>
            {/* Workouts: logged, then planned */}
            {workouts.map(w => (
              <Item key={`w${w.id}`} kicker={w.completed ? "Workout done" : "Workout in progress"} title={w.name}
                sub={w.durationMinutes ? `${w.durationMinutes} min` : undefined} onPress={() => onOpenWorkout(w.id)} />
            ))}
            {planned && (
              <Item kicker={rest ? "Rest" : isToday ? "Today's workout" : "Planned workout"}
                title={planned.dayLabel || (rest ? "Rest day" : "Workout")} sub={planned.focus || undefined}
                onPress={!rest && planned.templateId != null ? () => onOpenPlanned(planned.templateId) : undefined} muted={!!rest} />
            )}

            {/* Tasks */}
            {tasks.map(t => (
              <View key={t.id} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 5 }}>
                <Pressable onPress={() => onToggleTask(t)} hitSlop={8} accessibilityRole="checkbox" accessibilityState={{ checked: t.done }}
                  style={{ width: 18, height: 18, borderRadius: 4, borderWidth: 1.5, borderColor: t.done ? C.text : inkA(0.45), backgroundColor: t.done ? C.text : "transparent", alignItems: "center", justifyContent: "center" }}>
                  {t.done && <Check size={12} color={C.bg} strokeWidth={3} />}
                </Pressable>
                <Pressable onPress={() => onEditTask(t)} style={{ flex: 1, flexDirection: "row", alignItems: "baseline", gap: 8 }}>
                  {t.time && <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: t.done ? C.muted : C.text }}>{fmtTaskTime(t.time)}</Text>}
                  <Text style={{ flex: 1, fontFamily: "Sora", fontSize: 15, color: t.done ? C.muted : C.text, textDecorationLine: t.done ? "line-through" : "none" }}>
                    {t.title}
                  </Text>
                </Pressable>
              </View>
            ))}

            <TextInput value={draft} onChangeText={setDraft} onSubmitEditing={submit} blurOnSubmit={false} editable={!saving}
              placeholder="Add a new task..." placeholderTextColor={C.muted} returnKeyType="done"
              style={{ fontFamily: "Sora", fontSize: 14, color: C.text, paddingVertical: 10, marginTop: 4, outlineStyle: "none" } as any} />
          </View>
        )}
      </View>
    </View>
  );
}

function Item({ kicker, title, sub, onPress, muted }: { kicker: string; title: string; sub?: string; onPress?: () => void; muted?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", marginBottom: 12, opacity: pressed ? 0.6 : 1 })}>
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: muted ? C.faint : C.text }} />
          <Text style={{ fontFamily: "Sora", fontSize: 11, color: C.muted }}>{kicker}</Text>
        </View>
        <Text style={{ fontFamily: "Sora-Bold", fontSize: 16, color: muted ? C.text2 : C.text, marginTop: 2 }} numberOfLines={1}>{title}</Text>
        {sub && <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, marginTop: 1 }} numberOfLines={1}>{sub}</Text>}
      </View>
      {onPress && <ChevronRight size={18} color={C.muted} />}
    </Pressable>
  );
}

// ── Add / edit task sheet ────────────────────────────────────────────────────

function TaskSheet({ task, date, today, onClose, onSaved }: {
  task: Task | null; date: string; today: string; onClose: () => void; onSaved: () => void;
}) {
  const [title, setTitle] = useState(task?.title ?? "");
  const [time, setTime] = useState(task?.time ? fmtTaskTime(task.time) : "");
  const [day, setDay] = useState(date < today && !task ? today : date);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Today plus the next 13 days, and the task's own date if it's earlier
  const choices = useMemo(() => {
    const list = Array.from({ length: 14 }, (_, i) => addDays(today, i));
    return day < today ? [day, ...list] : list;
  }, [today]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    const t = parseTime(time);
    if (!title.trim()) return setErr("Add a task name");
    if (t === null) return setErr("Use a time like 6:30 pm or 18:30");
    setBusy(true); setErr(null);
    try {
      const body = { title: title.trim(), time: t ?? null, date: day };
      if (task) await apiRequest("PATCH", `/api/tasks/${task.id}`, body);
      else await apiRequest("POST", "/api/tasks", body);
      onSaved();
    } catch (e: any) { setErr(e?.message ?? "Couldn't save"); setBusy(false); }
  };
  const remove = async () => {
    if (!task) return;
    setBusy(true);
    try { await apiRequest("DELETE", `/api/tasks/${task.id}`); onSaved(); }
    catch { setErr("Couldn't delete"); setBusy(false); }
  };

  const chipLabel = (iso: string) => {
    const k = daysBetween(today, iso);
    if (k === 0) return "Today";
    if (k === 1) return "Tomorrow";
    const d = asDate(iso);
    return `${DAY_NAMES[d.getDay()].slice(0, 3)} ${d.getDate()}`;
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: inkA(0.35) }} onPress={onClose} />
      <View style={{ backgroundColor: C.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 22, paddingBottom: 34, width: "100%", maxWidth: 560, alignSelf: "center" }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
          <Text style={{ fontFamily: "Sora-Bold", fontSize: 20, color: C.text }}>{task ? "Edit task" : "New task"}</Text>
          <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Close"><X size={20} color={C.text} /></Pressable>
        </View>

        <TextInput value={title} onChangeText={setTitle} placeholder="Task" placeholderTextColor={C.muted} autoFocus={!task}
          style={{ fontFamily: "Sora-Medium", fontSize: 16, color: C.text, backgroundColor: C.card, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 13, outlineStyle: "none" } as any} />
        <TextInput value={time} onChangeText={setTime} placeholder="Time (optional), e.g. 6:30 pm" placeholderTextColor={C.muted}
          style={{ fontFamily: "Sora", fontSize: 14, color: C.text, backgroundColor: C.card, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, marginTop: 10, outlineStyle: "none" } as any} />

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 14, marginHorizontal: -22 }} contentContainerStyle={{ paddingHorizontal: 22, gap: 8 }}>
          {choices.map(iso => {
            const on = iso === day;
            return (
              <Pressable key={iso} onPress={() => setDay(iso)}
                style={{ borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: on ? C.text : C.card }}>
                <Text style={{ fontFamily: "Sora-Medium", fontSize: 12, color: on ? C.bg : C.text }}>{chipLabel(iso)}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {err && <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.danger, marginTop: 12 }}>{err}</Text>}

        <Pressable onPress={save} disabled={busy}
          style={({ pressed }) => ({ marginTop: 18, backgroundColor: C.text, borderRadius: 999, paddingVertical: 15, alignItems: "center", opacity: pressed || busy ? 0.7 : 1 })}>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.bg }}>{task ? "Save" : "Add task"}</Text>
        </Pressable>
        {task && (
          <Pressable onPress={remove} disabled={busy} style={{ marginTop: 14, alignItems: "center" }}>
            <Text style={{ fontFamily: "Sora-Medium", fontSize: 14, color: C.danger }}>Delete task</Text>
          </Pressable>
        )}
      </View>
    </Modal>
  );
}
