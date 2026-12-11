/**
 * The AI coach on the Goals & coach page.
 *  1. Coach card: status, a one-line headline, this week's three actions, one "Check in" button.
 *     Trackable actions show progress for the week; "What changed" lists moves since the last check-in.
 *  2. Rows that open in place: Nutrition targets, Training plan, Suggested changes, Goal outlook, Change history.
 *  3. Ask your coach: a saved conversation; any change the coach proposes waits for Approve.
 *  Approvals and dismissals are remembered on the server; approved changes can be undone from Change history.
 */
import { useEffect, useState } from "react";
import { View, Text, Pressable, TextInput, Modal, ActivityIndicator, Alert, Platform } from "react-native";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Sparkles, ChevronDown, ChevronRight, Utensils, Calendar, ListChecks, Target, Send, X, SlidersHorizontal, Check, History,
} from "lucide-react-native";
import { apiRequest } from "@/lib/api";
import { gramsToLbs } from "@/lib/utils";
import { C, inkA } from "@/lib/theme";

// ── Types (the plan is stored as JSON; older plans may lack `coach`) ──────────
type Prefs = {
  experience: "beginner" | "intermediate" | "advanced";
  duration: 30 | 45 | 60 | 90;
  equipment: "full_gym" | "dumbbells_cables" | "dumbbells_only" | "bodyweight";
  limitations?: string;
};
type Exercise = { name: string; sets: number; reps: string; weightNote?: string | null };
type Day = { day: string; focus: string; type: string; exercises?: Exercise[] };
type Feasibility = {
  goalId: number; goalLabel: string; status: "on_track" | "achievable" | "tight" | "not_achievable" | "no_deadline";
  requiredRatePerWeek?: string | null; currentRate?: string | null; assessment: string; suggestedDeadline?: string | null;
};
type AdjustOption = {
  type: "extend_deadline" | "adjust_nutrition"; label: string; description: string;
  goalId?: number; newDeadline?: string; newCalories?: number; newProteinG?: number; newCarbsG?: number; newFatG?: number;
};
type Action = string | { text: string; metric: "workouts" | "protein_days" | "calorie_days" | "food_log_days" | "weigh_ins" | "water_days" | "none"; target: number };
type Undo =
  | { kind: "targets"; calories: number; proteinG: number; carbsG: number; fatG: number; auto?: boolean }
  | { kind: "water"; waterMl: number; auto?: boolean }
  | { kind: "deadline"; goalId: number; deadline: string | null }
  | { kind: "weight"; templateExerciseId: number; weightGrams: number | null }
  | { kind: "routine"; templateId: number; exercises: { name: string; sets: number; reps: string }[] };
type HistoryEntry = { id: string; at: string; label: string; detail?: string; undo?: Undo; undone?: boolean };
type Plan = {
  coach?: { status: "on_track" | "behind" | "ahead" | "getting_started"; headline: string; actions: Action[] };
  changesSinceLast?: string[];
  conversation?: Turn[];
  history?: HistoryEntry[];
  resolved?: Record<string, "approved" | "dismissed">;
  summary?: string; priorityActions?: string[]; checkedInAt?: string; preferences?: Prefs;
  nutrition?: { calories: number; proteinG: number; carbsG: number; fatG: number; reasoning: string; tips: string[] };
  hydration?: { dailyOz: number; reasoning: string; tips: string[] };
  training?: { daysPerWeek: number; restDays: number; split: string; schedule: Day[]; reasoning: string; tips: string[] };
  goalFeasibility?: Feasibility[];
  progressAdjustment?: { needed: boolean; observation?: string; options: AdjustOption[] };
};
type Targets = { calories: number; proteinG: number; carbsG: number; fatG: number; waterMl?: number; isAuto?: boolean };
type Proposal = {
  kind: "nutrition" | "deadline" | "routine"; title: string; reason: string;
  calories?: number; proteinG?: number; carbsG?: number; fatG?: number;
  goalId?: number; newDeadline?: string;
  templateId?: number; templateName?: string; exercises?: { name: string; sets: number; reps: string; muscle?: string; action: string }[];
  before?: { name: string; sets: number; reps: string }[];
};
type AdaptiveProposal = {
  templateExerciseId: number; templateName: string; exerciseName: string;
  field: "targetWeightGrams"; currentValue: number | null; proposedValue: number; reason: string;
};
type Turn = { id: string; role: "user" | "coach"; text: string; at?: string; proposals?: Proposal[] };

const STATUS = {
  on_track: "On track", ahead: "Ahead of plan", behind: "Behind plan", getting_started: "Getting started",
} as const;
const OUTLOOK = {
  on_track: "On track", achievable: "Achievable", tight: "Tight", not_achievable: "Needs more time", no_deadline: "No deadline",
} as const;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmtDate = (iso: string) => { const d = new Date(iso.length === 10 ? iso + "T12:00:00" : iso); return `${MONTHS[d.getMonth()]} ${d.getDate()}`; };
const daysSince = (iso?: string) => iso ? Math.floor((Date.now() - new Date(iso).getTime()) / 86400000) : Infinity;
const kcal = (n: number) => Math.round(n).toLocaleString();

// ── Small building blocks ────────────────────────────────────────────────────
function Button({ label, onPress, busy, kind = "primary", disabled }: {
  label: string; onPress: () => void; busy?: boolean; kind?: "primary" | "secondary"; disabled?: boolean;
}) {
  const primary = kind === "primary";
  return (
    <Pressable
      onPress={onPress}
      disabled={busy || disabled}
      style={({ pressed }) => ({
        flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
        paddingVertical: 11, borderRadius: 12,
        backgroundColor: primary ? C.text : inkA(0.07),
        opacity: pressed || busy || disabled ? 0.6 : 1,
      })}
    >
      {busy ? <ActivityIndicator size="small" color={primary ? C.bg : C.text} /> : null}
      <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: primary ? C.bg : C.text }}>{label}</Text>
    </Pressable>
  );
}

function Row({ Icon, title, summary, badge, open, onToggle, children, last }: {
  Icon: any; title: string; summary: string; badge?: number; open: boolean; onToggle: () => void; children: React.ReactNode; last?: boolean;
}) {
  return (
    <View style={{ borderBottomWidth: last ? 0 : 1, borderBottomColor: C.line }}>
      <Pressable onPress={onToggle} accessibilityLabel={title}
        style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14, paddingHorizontal: 16, opacity: pressed ? 0.7 : 1 })}>
        <Icon size={18} color={C.text} />
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text }}>{title}</Text>
          <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, marginTop: 1 }} numberOfLines={1}>{summary}</Text>
        </View>
        {badge ? (
          <View style={{ minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, backgroundColor: C.text, alignItems: "center", justifyContent: "center" }}>
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: C.bg }}>{badge}</Text>
          </View>
        ) : null}
        {open ? <ChevronDown size={16} color={C.muted} /> : <ChevronRight size={16} color={C.muted} />}
      </Pressable>
      {open && <View style={{ paddingHorizontal: 16, paddingBottom: 16 }}>{children}</View>}
    </View>
  );
}

function Bullets({ items }: { items: string[] }) {
  return (
    <View style={{ gap: 4 }}>
      {items.map((t, i) => (
        <View key={i} style={{ flexDirection: "row", gap: 8 }}>
          <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted }}>•</Text>
          <Text style={{ flex: 1, fontFamily: "Sora", fontSize: 12, color: C.text, lineHeight: 18 }}>{t}</Text>
        </View>
      ))}
    </View>
  );
}

function SuggestionCard({ title, detail, reason, onApprove, onDismiss, busy, children }: {
  title: string; detail?: string; reason?: string; onApprove: () => void; onDismiss: () => void; busy?: boolean; children?: React.ReactNode;
}) {
  return (
    <View style={{ backgroundColor: inkA(0.05), borderRadius: 14, padding: 14, marginTop: 10 }}>
      <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text }}>{title}</Text>
      {detail ? <Text style={{ fontFamily: "Sora-Medium", fontSize: 12, color: C.text, marginTop: 4 }}>{detail}</Text> : null}
      {reason ? <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, marginTop: 4, lineHeight: 17 }}>{reason}</Text> : null}
      {children}
      <View style={{ flexDirection: "row", gap: 8, marginTop: 12 }}>
        <Button label="Approve" onPress={onApprove} busy={busy} />
        <Button label="Dismiss" kind="secondary" onPress={onDismiss} disabled={busy} />
      </View>
    </View>
  );
}

const pick = (t: Targets): Targets => ({ calories: t.calories, proteinG: t.proteinG, carbsG: t.carbsG, fatG: t.fatG });
const cupsOf = (ml?: number) => Math.round((ml ?? 0) / 236.6); // 1 cup = 8 oz
const macros = (t: Partial<Targets>) => `${kcal(t.calories ?? 0)} kcal · ${Math.round(t.proteinG ?? 0)}P / ${Math.round(t.carbsG ?? 0)}C / ${Math.round(t.fatG ?? 0)}F`;

// ── Panel ────────────────────────────────────────────────────────────────────
const localDate = (iso: string) => new Date(iso).toLocaleDateString("en-CA");
const actionText = (a: Action) => typeof a === "string" ? a : a.text;

export function CoachPanel({ goals, targets }: { goals: any[]; targets: Targets | undefined }) {
  const qc = useQueryClient();
  const PLAN_KEY = ["/api/goals/ai-plan"];
  const { data: plan } = useQuery<Plan | null>({ queryKey: PLAN_KEY, queryFn: () => apiRequest("GET", "/api/goals/ai-plan") });
  const { data: activeRoutine } = useQuery<any | null>({ queryKey: ["/api/routine/active"], queryFn: () => apiRequest("GET", "/api/routine/active") });
  const { data: adaptive } = useQuery<{ proposals: AdaptiveProposal[]; notes: string[] }>({
    queryKey: ["/api/routine/adapt-proposals"],
    queryFn: () => apiRequest("GET", "/api/routine/adapt-proposals"),
    enabled: !!activeRoutine,
  });
  const hasPlan = !!(plan?.coach || plan?.summary);
  const since = plan?.checkedInAt ? localDate(plan.checkedInAt) : null;
  const { data: progress } = useQuery<{ counts: Record<string, number> }>({
    queryKey: ["/api/coach/progress", since],
    queryFn: () => apiRequest("GET", `/api/coach/progress?since=${since}`),
    enabled: !!since,
  });

  const patchPlan = (f: (p: Plan) => Plan) => qc.setQueryData<Plan | null>(PLAN_KEY, p => f(p ?? {}));
  const [open, setOpen] = useState<"nutrition" | "training" | "changes" | "outlook" | "history" | null>(null);
  const toggle = (k: NonNullable<typeof open>) => setOpen(open === k ? null : k);
  const [error, setError] = useState<string | null>(null);

  // ── Preferences ──
  const [showPrefs, setShowPrefs] = useState(false);
  const [prefs, setPrefs] = useState<Prefs>({ experience: "beginner", duration: 45, equipment: "full_gym", limitations: "" });
  useEffect(() => { if (plan?.preferences) setPrefs(p => ({ ...p, ...plan.preferences, limitations: plan.preferences?.limitations ?? "" })); }, [plan?.preferences]);

  // ── Check-in ──
  const checkIn = useMutation({
    mutationFn: (p: Prefs | null) => apiRequest<Plan>("POST", "/api/coach/check-in", p ? { preferences: { ...p, limitations: p.limitations?.trim() || undefined } } : {}, 180_000),
    onSuccess: (data) => {
      qc.setQueryData(PLAN_KEY, data);
      qc.invalidateQueries({ queryKey: ["/api/coach/progress"] });
      setShowPrefs(false); setError(null);
    },
    onError: (e: any) => { setShowPrefs(false); setError(e?.message ?? "The check-in didn't finish. Please try again."); },
  });
  const startCheckIn = () => (plan?.preferences ? checkIn.mutate(null) : setShowPrefs(true));

  // ── Approve / dismiss (remembered on the server, with undo for approvals) ──
  const resolved = plan?.resolved ?? {};
  const isOpen = (key: string) => !resolved[key];
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const refreshAfterChange = () => {
    for (const k of ["/api/targets", "/api/goals", "/api/templates", "/api/routine/adapt-proposals", "/api/coach/progress"]) qc.invalidateQueries({ queryKey: [k] });
  };
  const resolve = async (key: string, status: "approved" | "dismissed", entry?: { label: string; detail?: string; undo?: Undo }) => {
    patchPlan(p => ({ ...p, resolved: { ...(p.resolved ?? {}), [key]: status } }));
    try {
      const r = await apiRequest<{ resolved: Record<string, "approved" | "dismissed">; history: HistoryEntry[] }>("POST", "/api/coach/resolve", { key, status, entry });
      patchPlan(p => ({ ...p, resolved: r.resolved, history: r.history }));
    } catch { /* the change itself already happened; only the bookkeeping failed */ }
  };
  const approve = async (key: string, apply: () => Promise<unknown>, entry: { label: string; detail?: string; undo?: Undo }) => {
    setBusyKey(key);
    try {
      await apply();
      await resolve(key, "approved", entry);
      refreshAfterChange();
    } catch (e: any) {
      Alert.alert("Couldn't make that change", e?.message ?? "Please try again.");
    } finally { setBusyKey(null); }
  };

  // The change each kind of suggestion makes, and how to put it back
  const targetsChange = (t: Targets, why: string) => ({
    apply: () => apiRequest("PATCH", "/api/targets", { ...pick(t), __source: "coach", __reason: (why ?? "").slice(0, 200) }, 30_000),
    entry: {
      label: `Nutrition targets: ${macros(t)}`,
      detail: targets ? `Was ${macros(targets)}` : undefined,
      undo: targets ? { kind: "targets" as const, ...pick(targets), auto: !!targets.isAuto } : undefined,
    },
  });
  const waterChange = (waterMl: number, why: string) => ({
    apply: () => apiRequest("PATCH", "/api/targets", { waterMl, __source: "coach", __reason: (why ?? "").slice(0, 200) }, 30_000),
    entry: {
      label: `Water: ${cupsOf(waterMl)} cups a day`,
      detail: targets?.waterMl ? `Was ${cupsOf(targets.waterMl)} cups` : undefined,
      undo: targets?.waterMl ? { kind: "water" as const, waterMl: targets.waterMl, auto: !!targets.isAuto } : undefined,
    },
  });
  const deadlineChange = (goalId: number, deadline: string) => {
    const goal = goals.find(g => g.id === goalId);
    return {
      apply: () => apiRequest("PATCH", `/api/goals/${goalId}`, { deadline }),
      entry: { label: `${goal?.label ?? "Goal"}: deadline ${fmtDate(deadline)}`, detail: goal?.deadline ? `Was ${fmtDate(goal.deadline)}` : "Had no deadline", undo: { kind: "deadline" as const, goalId, deadline: goal?.deadline ?? null } },
    };
  };
  const routineChange = (p: Proposal) => ({
    apply: () => apiRequest("POST", "/api/routines/apply-adjustment", { templateId: p.templateId, exercises: p.exercises }, 30_000),
    entry: { label: `${p.templateName ?? "Routine"}: ${p.title}`, undo: p.before?.length ? { kind: "routine" as const, templateId: p.templateId!, exercises: p.before } : undefined },
  });
  const weightChange = (p: AdaptiveProposal) => ({
    apply: () => apiRequest("PATCH", `/api/template-exercises/${p.templateExerciseId}`, { [p.field]: p.proposedValue }),
    entry: { label: `${p.exerciseName}: ${gramsToLbs(p.proposedValue)} lbs`, detail: p.currentValue != null ? `Was ${gramsToLbs(p.currentValue)} lbs` : undefined, undo: { kind: "weight" as const, templateExerciseId: p.templateExerciseId, weightGrams: p.currentValue } },
  });

  const undo = async (h: HistoryEntry) => {
    const u = h.undo; if (!u) return;
    setBusyKey(`undo${h.id}`);
    try {
      // Targets that were automatic go back to automatic; your own numbers come back as they were
      if (u.kind === "targets" && u.auto) await apiRequest("POST", "/api/targets/recalculate", undefined, 30_000);
      else if (u.kind === "targets") await apiRequest("PATCH", "/api/targets", { calories: u.calories, proteinG: u.proteinG, carbsG: u.carbsG, fatG: u.fatG, __reason: "Undid a coach change" }, 30_000);
      else if (u.kind === "water" && u.auto) await apiRequest("POST", "/api/targets/recalculate", undefined, 30_000);
      else if (u.kind === "water") await apiRequest("PATCH", "/api/targets", { waterMl: u.waterMl, __reason: "Undid a coach change" }, 30_000);
      else if (u.kind === "deadline") await apiRequest("PATCH", `/api/goals/${u.goalId}`, { deadline: u.deadline });
      else if (u.kind === "weight") await apiRequest("PATCH", `/api/template-exercises/${u.templateExerciseId}`, { targetWeightGrams: u.weightGrams });
      else if (u.kind === "routine") await apiRequest("POST", "/api/routines/apply-adjustment", { templateId: u.templateId, exercises: u.exercises.map(e => ({ ...e, action: "keep" })) }, 30_000);
      const r = await apiRequest<{ history: HistoryEntry[] }>("POST", `/api/coach/history/${h.id}/undone`);
      patchPlan(p => ({ ...p, history: r.history }));
      refreshAfterChange();
    } catch (e: any) {
      Alert.alert("Couldn't undo", e?.message ?? "Please try again.");
    } finally { setBusyKey(null); }
  };

  // ── Follow the plan as a routine ──
  const followPlan = useMutation({
    mutationFn: () => apiRequest("POST", "/api/routine/apply"),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/routine/active"] }),
    onError: (e: any) => Alert.alert("Couldn't start the plan", e?.message ?? "Please try again."),
  });
  const stopPlan = useMutation({
    mutationFn: () => apiRequest("DELETE", "/api/routine/active"),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/routine/active"] }),
  });

  // ── Manual target editing ──
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ calories: "", proteinG: "", carbsG: "", fatG: "" });
  const [savingTargets, setSavingTargets] = useState(false);
  const startEdit = () => {
    setDraft({ calories: String(Math.round(targets?.calories ?? 2000)), proteinG: String(Math.round(targets?.proteinG ?? 150)), carbsG: String(Math.round(targets?.carbsG ?? 200)), fatG: String(Math.round(targets?.fatG ?? 65)) });
    setEditing(true);
  };
  const saveEdit = async () => {
    const t = { calories: parseInt(draft.calories), proteinG: parseInt(draft.proteinG), carbsG: parseInt(draft.carbsG), fatG: parseInt(draft.fatG) };
    if (Object.values(t).some(isNaN) || t.calories <= 0) return Alert.alert("Check the numbers", "Enter a number for each target.");
    setSavingTargets(true);
    try {
      await apiRequest("PATCH", "/api/targets", t, 30_000);
      qc.invalidateQueries({ queryKey: ["/api/targets"] });
      setEditing(false);
    } catch (e: any) { Alert.alert("Couldn't update targets", e?.message ?? "Please try again."); }
    finally { setSavingTargets(false); }
  };

  // ── Ask your coach (the conversation is saved with the plan) ──
  const conversation = plan?.conversation ?? [];
  const [question, setQuestion] = useState("");
  const [pendingQ, setPendingQ] = useState<string | null>(null);
  const [askError, setAskError] = useState<string | null>(null);
  const ask = useMutation({
    mutationFn: (message: string) => apiRequest<{ conversation: Turn[] }>("POST", "/api/coach/ask", { message }, 120_000),
    onMutate: (message) => { setPendingQ(message); setQuestion(""); setAskError(null); },
    onSuccess: (data) => patchPlan(p => ({ ...p, conversation: data.conversation })),
    onError: (e: any, message) => { setAskError(e?.message ?? "The coach couldn't answer. Please try again."); setQuestion(message); },
    onSettled: () => setPendingQ(null),
  });
  const send = () => { const q = question.trim(); if (q && !ask.isPending) ask.mutate(q); };
  const clearChat = async () => {
    try { await apiRequest("DELETE", "/api/coach/conversation"); patchPlan(p => ({ ...p, conversation: [] })); }
    catch (e: any) { Alert.alert("Couldn't clear the conversation", e?.message ?? "Please try again."); }
  };

  // ── Derived ──
  const status = plan?.coach?.status;
  const headline = plan?.coach?.headline ?? plan?.summary;
  const actions: Action[] = (plan?.coach?.actions ?? plan?.priorityActions ?? []).slice(0, 3);
  const weekOver = !!plan?.checkedInAt && daysSince(plan.checkedInAt) >= 7;
  const changesSinceLast = plan?.changesSinceLast ?? [];

  const stamp = plan?.checkedInAt ?? "earlier";
  const planTargets = plan?.nutrition;
  const options = (plan?.progressAdjustment?.needed ? plan.progressAdjustment.options : [])
    .map((o, i) => ({ o, key: `opt${i}@${stamp}` }))
    .filter(({ o, key }) => isOpen(key) && (o.type === "extend_deadline" ? goals.some(g => g.id === o.goalId && g.isActive && g.deadline !== o.newDeadline) : true));
  const targetsKey = `targets@${stamp}`;
  const showTargets = !!planTargets && !!targets && Math.abs(planTargets.calories - targets.calories) >= 50
    && isOpen(targetsKey) && !options.some(({ o }) => o.type === "adjust_nutrition");
  // The coach's water recommendation is its own suggestion (when it's at least a cup off your goal)
  const waterKey = `water@${stamp}`;
  // Snapped to whole cups so the suggestion, Home and the goals editor all show the same number
  const coachWaterMl = plan?.hydration?.dailyOz ? Math.round(Math.round(plan.hydration.dailyOz / 8) * 236.6) : undefined;
  const showWater = !!coachWaterMl && !!targets && Math.abs(coachWaterMl - (targets.waterMl ?? 0)) >= 237 && isOpen(waterKey);
  const weightBumps = (adaptive?.proposals ?? []).map(p => ({ p, key: `w${p.templateExerciseId}:${p.proposedValue}` })).filter(({ key }) => isOpen(key));
  const changeCount = (showTargets ? 1 : 0) + (showWater ? 1 : 0) + options.length + weightBumps.length;
  const history = plan?.history ?? [];

  const outlook = plan?.goalFeasibility ?? [];
  const onTrack = outlook.filter(f => f.status === "on_track" || f.status === "achievable").length;

  return (
    <View>
      {/* ── 1. Coach card ── */}
      <View style={{ backgroundColor: C.card, borderRadius: 24, padding: 20, marginBottom: 12 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Sparkles size={16} color={C.text} />
          <Text style={{ flex: 1, fontFamily: "Sora-SemiBold", fontSize: 12, color: C.text, letterSpacing: 0.6 }}>YOUR COACH</Text>
          {status ? (
            <View style={{ backgroundColor: status === "behind" ? C.text : inkA(0.08), borderRadius: 99, paddingHorizontal: 10, paddingVertical: 4 }}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: status === "behind" ? C.bg : C.text }}>{STATUS[status]}</Text>
            </View>
          ) : null}
        </View>

        {hasPlan && headline ? (
          <>
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 18, color: C.text, lineHeight: 25, marginTop: 12 }}>{headline}</Text>

            {changesSinceLast.length > 0 && (
              <View style={{ marginTop: 12, backgroundColor: inkA(0.05), borderRadius: 12, padding: 12 }}>
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: C.muted, letterSpacing: 0.6, marginBottom: 6 }}>WHAT CHANGED</Text>
                {changesSinceLast.map((c, i) => (
                  <Text key={i} style={{ fontFamily: "Sora", fontSize: 12, color: C.text, lineHeight: 18 }}>{c}</Text>
                ))}
              </View>
            )}

            {actions.length > 0 && (
              <>
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: C.muted, letterSpacing: 0.6, marginTop: 16, marginBottom: 8 }}>
                  {weekOver ? "LAST WEEK" : since ? `THIS WEEK · SINCE ${fmtDate(since).toUpperCase()}` : "THIS WEEK"}
                </Text>
                <View style={{ gap: 12 }}>
                  {actions.map((a, i) => {
                    const t = typeof a === "string" || a.metric === "none" || !(a.target > 0) ? null : a;
                    const count = t && progress ? Math.min(progress.counts[t.metric] ?? 0, t.target) : 0;
                    const done = !!t && count >= t.target;
                    return (
                      <View key={i} style={{ flexDirection: "row", gap: 10, alignItems: "flex-start" }}>
                        <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: C.text, alignItems: "center", justifyContent: "center", marginTop: 1 }}>
                          {done ? <Check size={13} color={C.bg} strokeWidth={3} /> : <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: C.bg }}>{i + 1}</Text>}
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontFamily: "Sora", fontSize: 14, color: done ? C.muted : C.text, lineHeight: 20 }}>{actionText(a)}</Text>
                          {t && progress ? (
                            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 6 }}>
                              <View style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: inkA(0.08), overflow: "hidden" }}>
                                <View style={{ width: `${(count / t.target) * 100}%`, height: "100%", backgroundColor: C.text }} />
                              </View>
                              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: C.muted }}>{done ? "Done" : `${count} of ${t.target}`}</Text>
                            </View>
                          ) : null}
                        </View>
                      </View>
                    );
                  })}
                </View>
              </>
            )}
          </>
        ) : (
          <Text style={{ fontFamily: "Sora", fontSize: 14, color: C.text, lineHeight: 21, marginTop: 12 }}>
            Your coach looks at your goals, weigh-ins, food and workouts, then tells you where you stand and the three things to focus on this week.
          </Text>
        )}

        {error ? <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.danger, marginTop: 12 }}>{error}</Text> : null}

        <Pressable onPress={startCheckIn} disabled={checkIn.isPending}
          style={({ pressed }) => ({ marginTop: 18, borderRadius: 14, paddingVertical: 14, backgroundColor: C.text, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, opacity: pressed || checkIn.isPending ? 0.7 : 1 })}>
          {checkIn.isPending ? <ActivityIndicator size="small" color={C.bg} /> : null}
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.bg }}>
            {checkIn.isPending ? "Checking in… this can take a minute" : !hasPlan ? "Start with your coach" : weekOver || !plan?.checkedInAt ? "Weekly check-in due" : "Check in with coach"}
          </Text>
        </Pressable>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 10 }}>
          <Text style={{ fontFamily: "Sora", fontSize: 11, color: C.muted }}>
            {plan?.checkedInAt ? `Last check-in ${fmtDate(plan.checkedInAt)}` : hasPlan ? "Plan from an earlier version" : "Takes about a minute"}
          </Text>
          {hasPlan ? (
            <Pressable onPress={() => setShowPrefs(true)} hitSlop={8} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 5, opacity: pressed ? 0.5 : 1 })}>
              <SlidersHorizontal size={12} color={C.muted} />
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: C.muted }}>Preferences</Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      {/* ── 2. Detail rows ── */}
      <View style={{ backgroundColor: C.card, borderRadius: 24, marginBottom: 12, overflow: "hidden" }}>
        <Row Icon={Utensils} title="Nutrition targets" open={open === "nutrition"} onToggle={() => toggle("nutrition")}
          summary={targets ? macros(targets) : "Not set yet"}>
          {editing ? (
            <View style={{ gap: 10 }}>
              {([["calories", "Calories", "kcal"], ["proteinG", "Protein", "g"], ["carbsG", "Carbs", "g"], ["fatG", "Fat", "g"]] as const).map(([k, label, unit]) => (
                <View key={k} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                  <Text style={{ width: 64, fontFamily: "Sora-SemiBold", fontSize: 12, color: C.text }}>{label}</Text>
                  <TextInput value={draft[k]} onChangeText={v => setDraft(d => ({ ...d, [k]: v }))} keyboardType="numeric"
                    style={{ flex: 1, backgroundColor: C.bg, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text, borderWidth: 1, borderColor: C.line, outlineStyle: "none" } as any} />
                  <Text style={{ width: 30, fontFamily: "Sora", fontSize: 11, color: C.muted }}>{unit}</Text>
                </View>
              ))}
              <View style={{ flexDirection: "row", gap: 8, marginTop: 4 }}>
                <Button label="Save" onPress={saveEdit} busy={savingTargets} />
                <Button label="Cancel" kind="secondary" onPress={() => setEditing(false)} />
              </View>
            </View>
          ) : (
            <>
              {targets ? (
                <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 12 }}>
                  {[["Calories", kcal(targets.calories), "kcal"], ["Protein", Math.round(targets.proteinG), "g"], ["Carbs", Math.round(targets.carbsG), "g"], ["Fat", Math.round(targets.fatG), "g"]].map(([l, v, u]) => (
                    <View key={l as string} style={{ alignItems: "center" }}>
                      <Text style={{ fontFamily: "Sora-Bold", fontSize: 20, color: C.text }}>{v}</Text>
                      <Text style={{ fontFamily: "Sora", fontSize: 10, color: C.muted }}>{u} {String(l).toLowerCase()}</Text>
                    </View>
                  ))}
                </View>
              ) : null}
              {plan?.nutrition?.reasoning ? <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, lineHeight: 18, marginBottom: 8 }}>{plan.nutrition.reasoning}</Text> : null}
              {plan?.nutrition?.tips?.length ? <Bullets items={plan.nutrition.tips} /> : null}
              {plan?.hydration ? (
                <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.text, marginTop: 10, lineHeight: 18 }}>
                  <Text style={{ fontFamily: "Sora-SemiBold" }}>Water: {plan.hydration.dailyOz} oz a day. </Text>{plan.hydration.reasoning}
                </Text>
              ) : null}
              <Pressable onPress={startEdit} hitSlop={6} style={({ pressed }) => ({ marginTop: 12, opacity: pressed ? 0.5 : 1 })}>
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text }}>Set my own targets</Text>
              </Pressable>
            </>
          )}
        </Row>

        <Row Icon={Calendar} title="Training plan" open={open === "training"} onToggle={() => toggle("training")}
          summary={plan?.training ? `${plan.training.split} · ${plan.training.daysPerWeek} days a week${activeRoutine ? " · following" : ""}` : "Check in to get a weekly plan"}>
          {plan?.training ? <TrainingPlan training={plan.training} /> : (
            <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted }}>Your coach builds a weekly schedule at your first check-in.</Text>
          )}
          {plan?.training ? (
            <View style={{ flexDirection: "row", marginTop: 14 }}>
              {activeRoutine
                ? <Button label="Stop following this plan" kind="secondary" onPress={() => stopPlan.mutate()} busy={stopPlan.isPending} />
                : <Button label="Follow this plan" onPress={() => followPlan.mutate()} busy={followPlan.isPending} />}
            </View>
          ) : null}
          {activeRoutine ? (
            <Text style={{ fontFamily: "Sora", fontSize: 11, color: C.muted, marginTop: 8, textAlign: "center" }}>Missed days roll forward. The Train tab shows what's next.</Text>
          ) : null}
        </Row>

        <Row Icon={ListChecks} title="Suggested changes" open={open === "changes"} onToggle={() => toggle("changes")} badge={changeCount}
          summary={changeCount ? `${changeCount} waiting for your OK` : "Nothing to review"}>
          {changeCount === 0 ? (
            <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted }}>Nothing to review right now. New suggestions appear after each check-in.</Text>
          ) : null}
          {plan?.progressAdjustment?.observation && options.length ? (
            <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.text, lineHeight: 18 }}>{plan.progressAdjustment.observation}</Text>
          ) : null}
          {options.map(({ o, key }) => {
            const change = o.type === "extend_deadline"
              ? deadlineChange(o.goalId!, o.newDeadline!)
              : targetsChange({ calories: o.newCalories!, proteinG: o.newProteinG!, carbsG: o.newCarbsG!, fatG: o.newFatG! }, o.description);
            return (
              <SuggestionCard key={key} title={o.label} reason={o.description}
                detail={o.type === "extend_deadline" && o.newDeadline ? `New deadline: ${fmtDate(o.newDeadline)}` : macros({ calories: o.newCalories, proteinG: o.newProteinG, carbsG: o.newCarbsG, fatG: o.newFatG })}
                busy={busyKey === key} onDismiss={() => resolve(key, "dismissed")} onApprove={() => approve(key, change.apply, change.entry)} />
            );
          })}
          {showTargets && planTargets ? (() => {
            const change = targetsChange(pick(planTargets), planTargets.reasoning);
            return (
              <SuggestionCard title="Use your coach's nutrition targets" detail={macros(planTargets)} reason={planTargets.reasoning}
                busy={busyKey === targetsKey} onDismiss={() => resolve(targetsKey, "dismissed")} onApprove={() => approve(targetsKey, change.apply, change.entry)} />
            );
          })() : null}
          {showWater ? (() => {
            const change = waterChange(coachWaterMl!, plan?.hydration?.reasoning ?? "");
            return (
              <SuggestionCard title={`Drink ${cupsOf(coachWaterMl)} cups of water a day`} detail={`Your goal is ${cupsOf(targets?.waterMl)} cups`} reason={plan?.hydration?.reasoning ?? ""}
                busy={busyKey === waterKey} onDismiss={() => resolve(waterKey, "dismissed")} onApprove={() => approve(waterKey, change.apply, change.entry)} />
            );
          })() : null}
          {weightBumps.map(({ p, key }) => {
            const change = weightChange(p);
            return (
              <SuggestionCard key={key} title={`${p.exerciseName}: go up to ${gramsToLbs(p.proposedValue)} lbs`}
                detail={`${p.templateName}${p.currentValue != null ? ` · now ${gramsToLbs(p.currentValue)} lbs` : ""}`} reason={p.reason}
                busy={busyKey === key} onApprove={() => approve(key, change.apply, change.entry)} onDismiss={() => resolve(key, "dismissed")} />
            );
          })}
        </Row>

        <Row Icon={Target} title="Goal outlook" open={open === "outlook"} onToggle={() => toggle("outlook")}
          summary={outlook.length ? `${onTrack} of ${outlook.length} goal${outlook.length === 1 ? "" : "s"} on track` : goals.some(g => g.isActive) ? "Check in to see your outlook" : "No active goals"}>
          {outlook.length === 0 ? (
            <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted }}>Add a goal with a deadline and check in to see whether you're on pace.</Text>
          ) : outlook.map((f, i) => (
            <View key={f.goalId} style={{ paddingVertical: 10, borderTopWidth: i ? 1 : 0, borderTopColor: C.line }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Text style={{ flex: 1, fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text }}>{f.goalLabel}</Text>
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: f.status === "not_achievable" ? C.danger : C.text }}>{OUTLOOK[f.status] ?? f.status}</Text>
              </View>
              <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, marginTop: 4, lineHeight: 17 }}>{f.assessment}</Text>
              {f.requiredRatePerWeek || f.currentRate ? (
                <Text style={{ fontFamily: "Sora", fontSize: 11, color: C.text, marginTop: 4 }}>
                  {f.requiredRatePerWeek ? `Needed: ${f.requiredRatePerWeek}` : ""}{f.requiredRatePerWeek && f.currentRate ? " · " : ""}{f.currentRate ? `Current: ${f.currentRate}` : ""}
                </Text>
              ) : null}
            </View>
          ))}
        </Row>

        <Row Icon={History} title="Change history" open={open === "history"} onToggle={() => toggle("history")} last
          summary={history.length ? `${history.length} approved change${history.length === 1 ? "" : "s"}` : "Changes you approve appear here"}>
          {history.length === 0 ? (
            <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted }}>When you approve a suggestion, it's listed here so you can undo it.</Text>
          ) : history.map((h, i) => (
            <View key={h.id} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10, borderTopWidth: i ? 1 : 0, borderTopColor: C.line }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: h.undone ? C.muted : C.text, textDecorationLine: h.undone ? "line-through" : "none" }}>{h.label}</Text>
                <Text style={{ fontFamily: "Sora", fontSize: 11, color: C.muted, marginTop: 2 }}>{fmtDate(h.at)}{h.detail ? ` · ${h.detail}` : ""}{h.undone ? " · Undone" : ""}</Text>
              </View>
              {h.undo && !h.undone ? (
                <Pressable onPress={() => undo(h)} disabled={!!busyKey}
                  style={({ pressed }) => ({ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10, backgroundColor: inkA(0.07), opacity: pressed || busyKey ? 0.6 : 1 })}>
                  {busyKey === `undo${h.id}` ? <ActivityIndicator size="small" color={C.text} /> : <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: C.text }}>Undo</Text>}
                </Pressable>
              ) : null}
            </View>
          ))}
        </Row>
      </View>

      {/* ── 3. Ask your coach ── */}
      <View style={{ backgroundColor: C.card, borderRadius: 24, padding: 16, marginBottom: 24 }}>
        <View style={{ flexDirection: "row", alignItems: "center", marginBottom: conversation.length || pendingQ ? 12 : 4 }}>
          <Text style={{ flex: 1, fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text }}>Ask your coach</Text>
          {conversation.length ? (
            <Pressable onPress={clearChat} hitSlop={8} style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: C.muted }}>Clear</Text>
            </Pressable>
          ) : null}
        </View>
        {conversation.length === 0 && !pendingQ ? (
          <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, marginBottom: 12, lineHeight: 17 }}>
            For example: "Make my workouts 30 minutes", "My shoulder hurts on bench" or "Am I eating enough protein?" Changes only happen when you approve them.
          </Text>
        ) : null}
        {conversation.map(t => (
          <View key={t.id} style={{ alignItems: t.role === "user" ? "flex-end" : "flex-start", marginBottom: 10 }}>
            <View style={{ maxWidth: "88%", borderRadius: 16, paddingHorizontal: 12, paddingVertical: 9, backgroundColor: t.role === "user" ? C.text : inkA(0.06) }}>
              <Text style={{ fontFamily: "Sora", fontSize: 13, lineHeight: 19, color: t.role === "user" ? C.bg : C.text }}>{t.text}</Text>
            </View>
            {(t.proposals ?? []).map((p, j) => {
              const key = `${t.id}:${j}`;
              const state = resolved[key];
              if (state) {
                return (
                  <Text key={key} style={{ alignSelf: "stretch", fontFamily: "Sora", fontSize: 11, color: C.muted, marginTop: 6 }}>
                    {state === "approved" ? "Approved" : "Dismissed"}: {p.title}
                  </Text>
                );
              }
              const change = p.kind === "nutrition" ? targetsChange({ calories: p.calories!, proteinG: p.proteinG!, carbsG: p.carbsG!, fatG: p.fatG! }, p.reason)
                : p.kind === "deadline" ? deadlineChange(p.goalId!, p.newDeadline!)
                : routineChange(p);
              return (
                <View key={key} style={{ alignSelf: "stretch" }}>
                  <SuggestionCard title={p.title} reason={p.reason}
                    detail={p.kind === "nutrition" ? macros(p) : p.kind === "deadline" && p.newDeadline ? `New deadline: ${fmtDate(p.newDeadline)}` : p.templateName ? `Routine: ${p.templateName}` : undefined}
                    busy={busyKey === key} onApprove={() => approve(key, change.apply, change.entry)} onDismiss={() => resolve(key, "dismissed")}>
                    {p.kind === "routine" && p.exercises ? (
                      <View style={{ marginTop: 8, gap: 3 }}>
                        {p.exercises.map((e, k) => (
                          <Text key={k} style={{ fontFamily: e.action === "keep" ? "Sora" : "Sora-SemiBold", fontSize: 12, color: e.action === "removed" ? C.muted : C.text, textDecorationLine: e.action === "removed" ? "line-through" : "none" }}>
                            {e.action === "added" ? "+ " : e.action === "removed" ? "− " : e.action === "modified" ? "~ " : "  "}{e.name} {e.sets}×{e.reps}
                          </Text>
                        ))}
                      </View>
                    ) : null}
                  </SuggestionCard>
                </View>
              );
            })}
          </View>
        ))}
        {pendingQ ? (
          <>
            <View style={{ alignItems: "flex-end", marginBottom: 10 }}>
              <View style={{ maxWidth: "88%", borderRadius: 16, paddingHorizontal: 12, paddingVertical: 9, backgroundColor: C.text }}>
                <Text style={{ fontFamily: "Sora", fontSize: 13, lineHeight: 19, color: C.bg }}>{pendingQ}</Text>
              </View>
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 10 }}>
              <ActivityIndicator size="small" color={C.muted} />
              <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted }}>Your coach is thinking…</Text>
            </View>
          </>
        ) : null}
        {askError ? <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.danger, marginBottom: 10 }}>{askError}</Text> : null}
        <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8 }}>
          <TextInput value={question} onChangeText={setQuestion} placeholder="Ask anything about your plan" placeholderTextColor={C.muted} multiline
            onKeyPress={(e: any) => { if (Platform.OS === "web" && e.nativeEvent.key === "Enter" && !e.nativeEvent.shiftKey) { e.preventDefault?.(); send(); } }}
            style={{ flex: 1, minHeight: 42, maxHeight: 120, backgroundColor: C.bg, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, fontFamily: "Sora", fontSize: 13, color: C.text, borderWidth: 1, borderColor: C.line, outlineStyle: "none" } as any} />
          <Pressable onPress={send} disabled={!question.trim() || ask.isPending} accessibilityLabel="Send"
            style={({ pressed }) => ({ width: 42, height: 42, borderRadius: 21, backgroundColor: C.text, alignItems: "center", justifyContent: "center", opacity: !question.trim() || ask.isPending || pressed ? 0.4 : 1 })}>
            <Send size={16} color={C.bg} />
          </Pressable>
        </View>
      </View>

      <PrefsModal visible={showPrefs} prefs={prefs} setPrefs={setPrefs} onClose={() => setShowPrefs(false)}
        busy={checkIn.isPending} onSubmit={() => checkIn.mutate(prefs)} firstTime={!hasPlan} />
    </View>
  );
}

// ── Training plan (inside its row) ───────────────────────────────────────────
function TrainingPlan({ training }: { training: NonNullable<Plan["training"]> }) {
  const [openDay, setOpenDay] = useState<number | null>(null);
  return (
    <View>
      <View style={{ gap: 4 }}>
        {training.schedule.map((d, i) => {
          const has = (d.exercises?.length ?? 0) > 0;
          const isOpen = openDay === i;
          return (
            <View key={i}>
              <Pressable onPress={() => has && setOpenDay(isOpen ? null : i)}
                style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 10, backgroundColor: inkA(0.04), opacity: pressed ? 0.7 : 1 })}>
                <Text style={{ width: 34, fontFamily: "Sora-SemiBold", fontSize: 11, color: d.type === "rest" ? C.muted : C.text }}>{d.day.slice(0, 3).toUpperCase()}</Text>
                <Text style={{ flex: 1, fontFamily: "Sora", fontSize: 12, color: d.type === "rest" ? C.muted : C.text }}>{d.focus}</Text>
                {has ? (isOpen ? <ChevronDown size={14} color={C.muted} /> : <ChevronRight size={14} color={C.muted} />) : null}
              </Pressable>
              {isOpen && has ? (
                <View style={{ paddingHorizontal: 12, paddingVertical: 8, gap: 6 }}>
                  {d.exercises!.map((ex, j) => (
                    <View key={j}>
                      <View style={{ flexDirection: "row" }}>
                        <Text style={{ flex: 1, fontFamily: "Sora-Medium", fontSize: 12, color: C.text }}>{ex.name}</Text>
                        <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted }}>{ex.sets}×{ex.reps}</Text>
                      </View>
                      {ex.weightNote ? <Text style={{ fontFamily: "Sora", fontSize: 11, color: C.muted, marginTop: 1, lineHeight: 15 }}>{ex.weightNote}</Text> : null}
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          );
        })}
      </View>
      {training.reasoning ? <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, lineHeight: 18, marginTop: 12, marginBottom: 6 }}>{training.reasoning}</Text> : null}
      {training.tips?.length ? <Bullets items={training.tips} /> : null}
    </View>
  );
}

// ── Preferences (asked before the first check-in; editable later) ───────────
function PrefsModal({ visible, prefs, setPrefs, onClose, onSubmit, busy, firstTime }: {
  visible: boolean; prefs: Prefs; setPrefs: (f: (p: Prefs) => Prefs) => void; onClose: () => void; onSubmit: () => void; busy: boolean; firstTime: boolean;
}) {
  const choice = (selected: boolean) => ({
    borderRadius: 14, borderWidth: 1.5, borderColor: selected ? C.text : C.line, backgroundColor: C.card,
  });
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.6)" }} />
      <View style={{ backgroundColor: C.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 20, paddingBottom: 40 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
          <Text style={{ fontFamily: "Sora-Bold", fontSize: 20, color: C.text }}>{firstTime ? "A few questions first" : "Coach preferences"}</Text>
          <Pressable onPress={onClose} hitSlop={8}><X size={22} color={C.muted} /></Pressable>
        </View>
        <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.muted, marginBottom: 18 }}>So your coach fits workouts and food to you.</Text>

        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: C.muted, letterSpacing: 0.6, marginBottom: 8 }}>EXPERIENCE</Text>
        <View style={{ flexDirection: "row", gap: 8, marginBottom: 16 }}>
          {([["beginner", "Beginner", "under 1 yr"], ["intermediate", "Intermediate", "1–3 yrs"], ["advanced", "Advanced", "3+ yrs"]] as const).map(([k, l, s]) => (
            <Pressable key={k} onPress={() => setPrefs(p => ({ ...p, experience: k }))} style={{ flex: 1, padding: 10, alignItems: "center", ...choice(prefs.experience === k) }}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text }}>{l}</Text>
              <Text style={{ fontFamily: "Sora", fontSize: 10, color: C.muted, marginTop: 2 }}>{s}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: C.muted, letterSpacing: 0.6, marginBottom: 8 }}>WORKOUT LENGTH</Text>
        <View style={{ flexDirection: "row", gap: 8, marginBottom: 16 }}>
          {([30, 45, 60, 90] as const).map(m => (
            <Pressable key={m} onPress={() => setPrefs(p => ({ ...p, duration: m }))} style={{ flex: 1, paddingVertical: 10, alignItems: "center", ...choice(prefs.duration === m) }}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text }}>{m}</Text>
              <Text style={{ fontFamily: "Sora", fontSize: 10, color: C.muted }}>min</Text>
            </Pressable>
          ))}
        </View>

        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: C.muted, letterSpacing: 0.6, marginBottom: 8 }}>EQUIPMENT</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 16 }}>
          {([["full_gym", "Full gym"], ["dumbbells_cables", "Dumbbells + cables"], ["dumbbells_only", "Dumbbells only"], ["bodyweight", "Bodyweight only"]] as const).map(([k, l]) => (
            <Pressable key={k} onPress={() => setPrefs(p => ({ ...p, equipment: k }))} style={{ width: "48%", flexGrow: 1, paddingVertical: 11, alignItems: "center", ...choice(prefs.equipment === k) }}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text }}>{l}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: C.muted, letterSpacing: 0.6, marginBottom: 8 }}>INJURIES OR LIMITS (OPTIONAL)</Text>
        <TextInput value={prefs.limitations ?? ""} onChangeText={v => setPrefs(p => ({ ...p, limitations: v }))}
          placeholder="e.g. bad lower back, no overhead pressing" placeholderTextColor={C.muted} multiline
          style={{ backgroundColor: C.bg, borderRadius: 14, padding: 12, minHeight: 54, fontFamily: "Sora", fontSize: 13, color: C.text, borderWidth: 1, borderColor: C.line, textAlignVertical: "top", marginBottom: 18, outlineStyle: "none" } as any} />

        <Pressable onPress={onSubmit} disabled={busy}
          style={({ pressed }) => ({ backgroundColor: C.text, borderRadius: 16, paddingVertical: 15, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, opacity: pressed || busy ? 0.7 : 1 })}>
          {busy ? <ActivityIndicator size="small" color={C.bg} /> : null}
          <Text style={{ fontFamily: "Sora-Bold", fontSize: 15, color: C.bg }}>{busy ? "Checking in… about a minute" : firstTime ? "Start my plan" : "Save and check in"}</Text>
        </Pressable>
      </View>
    </Modal>
  );
}
