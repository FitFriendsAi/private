import { useState } from "react";
import { ScrollView, View, Text, Pressable, Modal, TextInput, Alert, Platform } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api";
import { gramsToLbs, lbsToGrams } from "@/lib/utils";
import { Sparkles, Target, TrendingDown, TrendingUp, Dumbbell, Activity, Plus, X, CheckCircle2, Trash2, Search } from "lucide-react-native";
import { C, inkA } from "@/lib/theme";
import { CoachPanel } from "@/components/coach/CoachPanel";

// ── Goal types ────────────────────────────────────────────────────
const GOAL_TYPES = [
  { key: "weight_loss", label: "Lose weight",      Icon: TrendingDown },
  { key: "weight_gain", label: "Gain weight",      Icon: TrendingUp },
  { key: "strength",    label: "Lift heavier",     Icon: Dumbbell },
  { key: "body_comp",   label: "Body fat",         Icon: Activity },
] as const;
type GoalTypeKey = typeof GOAL_TYPES[number]["key"];
const goalType = (key: string) => GOAL_TYPES.find(t => t.key === key) ?? GOAL_TYPES[0];

type StrengthOption = { exerciseId: number; name: string; bestGrams: number };

function daysLeft(deadline: string | null | undefined): number | null {
  if (!deadline) return null;
  return Math.max(0, Math.ceil((new Date(deadline).getTime() - Date.now()) / 86400000));
}

/** mm/dd/yyyy or yyyy-mm-dd → yyyy-mm-dd; null if it isn't a real date. */
function toIsoDate(s: string): string | null {
  const t = s.trim();
  let y: number, m: number, d: number;
  const us = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  const iso = t.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (us) { m = +us[1]; d = +us[2]; y = +us[3]; }
  else if (iso) { y = +iso[1]; m = +iso[2]; d = +iso[3]; }
  else return null;
  const date = new Date(y, m - 1, d);
  if (date.getMonth() !== m - 1 || date.getDate() !== d) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Current value for a goal: latest weigh-in for weight goals, best lift for strength goals. */
function currentValue(goal: any, latestWeightGrams: number | null): number | null {
  if (goal.type === "weight_loss" || goal.type === "weight_gain") return latestWeightGrams;
  if (goal.type === "strength") return goal.currentValue ?? null;
  return null;
}

function goalProgress(goal: any, current: number | null): number {
  if (current == null || goal.startValue == null || !goal.targetValue) return 0;
  const total = goal.targetValue - goal.startValue;
  if (total === 0) return 1;
  return Math.max(0, Math.min((current - goal.startValue) / total, 1));
}

// ── Goal card ─────────────────────────────────────────────────────
function GoalCard({ goal, latestWeightGrams, onDelete, onLink }: {
  goal: any; latestWeightGrams: number | null; onDelete: (id: number) => void; onLink: (goal: any) => void;
}) {
  const t = goalType(goal.type);
  const current = currentValue(goal, latestWeightGrams);
  const progress = goalProgress(goal, current);
  const days = daysLeft(goal.deadline);
  const isLbs = goal.unit === "lbs";
  const fmt = (g: number) => isLbs ? `${gramsToLbs(g)} lbs` : `${g}${goal.unit ?? ""}`;
  const needsExercise = goal.type === "strength" && !goal.exerciseId;

  return (
    <View style={{ backgroundColor: C.card, borderRadius: 20, padding: 16, marginBottom: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: inkA(0.07), alignItems: "center", justifyContent: "center" }}>
          <t.Icon size={18} color={C.text} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 14, fontFamily: "Sora-SemiBold", color: C.text }} numberOfLines={1}>{goal.label}</Text>
          <Text style={{ fontSize: 11, fontFamily: "Sora", color: C.muted, marginTop: 1 }}>{t.label}</Text>
        </View>
        <Pressable onPress={() => onDelete(goal.id)} hitSlop={8} accessibilityLabel="Delete goal" style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1, padding: 4 })}>
          <Trash2 size={15} color={C.muted} />
        </Pressable>
      </View>

      <View style={{ flexDirection: "row", gap: 18, marginTop: 14 }}>
        {current != null && (
          <View>
            <Text style={{ fontSize: 10, fontFamily: "Sora-SemiBold", color: C.muted, letterSpacing: 0.6 }}>{goal.type === "strength" ? "BEST" : "NOW"}</Text>
            <Text style={{ fontSize: 16, fontFamily: "Sora-SemiBold", color: C.text }}>{fmt(current)}</Text>
          </View>
        )}
        {goal.targetValue > 0 && (
          <View>
            <Text style={{ fontSize: 10, fontFamily: "Sora-SemiBold", color: C.muted, letterSpacing: 0.6 }}>TARGET</Text>
            <Text style={{ fontSize: 16, fontFamily: "Sora-SemiBold", color: C.text }}>{fmt(goal.targetValue)}</Text>
          </View>
        )}
      </View>

      {current != null && goal.startValue != null && (
        <View style={{ marginTop: 12 }}>
          <View style={{ height: 5, backgroundColor: inkA(0.08), borderRadius: 3, overflow: "hidden" }}>
            <View style={{ width: `${Math.round(progress * 100)}%`, height: "100%", backgroundColor: C.text, borderRadius: 3 }} />
          </View>
          <Text style={{ fontSize: 10, color: C.muted, fontFamily: "Sora-Medium", marginTop: 4 }}>
            {progress >= 1 ? "Target reached" : `${Math.round(progress * 100)}% of the way`}
          </Text>
        </View>
      )}

      {needsExercise && (
        <Pressable onPress={() => onLink(goal)} style={({ pressed }) => ({ marginTop: 12, borderRadius: 12, paddingVertical: 10, alignItems: "center", backgroundColor: inkA(0.07), opacity: pressed ? 0.6 : 1 })}>
          <Text style={{ fontSize: 12, fontFamily: "Sora-SemiBold", color: C.text }}>Pick the exercise to track</Text>
        </Pressable>
      )}

      {days !== null && (
        <Text style={{ marginTop: 10, fontSize: 11, fontFamily: "Sora-SemiBold", color: days < 7 ? C.danger : C.muted }}>
          {days === 0 ? "Due today" : `${days} days left`}
        </Text>
      )}
    </View>
  );
}

// ── Exercise picker (strength goals) ─────────────────────────────
function ExercisePicker({ options, selected, onSelect }: { options: StrengthOption[]; selected: number | null; onSelect: (o: StrengthOption) => void }) {
  const [q, setQ] = useState("");
  const shown = options.filter(o => o.name.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 40);
  if (options.length === 0) {
    return <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, marginBottom: 16 }}>Log a workout with this lift first, then set a goal for it.</Text>;
  }
  return (
    <View style={{ marginBottom: 16 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: C.bg, borderRadius: 12, paddingHorizontal: 12, borderWidth: 1, borderColor: C.line }}>
        <Search size={14} color={C.muted} />
        <TextInput value={q} onChangeText={setQ} placeholder="Search your exercises" placeholderTextColor={C.muted}
          style={{ flex: 1, paddingVertical: 10, fontFamily: "Sora", fontSize: 13, color: C.text, outlineStyle: "none" } as any} />
      </View>
      <ScrollView style={{ maxHeight: 200, marginTop: 8 }} nestedScrollEnabled>
        {shown.map(o => {
          const on = o.exerciseId === selected;
          return (
            <Pressable key={o.exerciseId} onPress={() => onSelect(o)}
              style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", paddingVertical: 10, paddingHorizontal: 12, borderRadius: 10, backgroundColor: on ? C.text : "transparent", opacity: pressed ? 0.7 : 1 })}>
              <Text style={{ flex: 1, fontFamily: "Sora-Medium", fontSize: 13, color: on ? C.bg : C.text }} numberOfLines={1}>{o.name}</Text>
              <Text style={{ fontFamily: "Sora", fontSize: 12, color: on ? C.bg : C.muted }}>best {gramsToLbs(o.bestGrams)} lbs</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const inputStyle = {
  backgroundColor: C.bg, borderRadius: 14, padding: 14, color: C.text, fontFamily: "Sora", fontSize: 14,
  borderWidth: 1, borderColor: C.line, outlineStyle: "none",
} as any;

// ── Screen ────────────────────────────────────────────────────────
export default function GoalsScreen() {
  const qc = useQueryClient();

  const { data: goals = [] }        = useQuery<any[]>({ queryKey: ["/api/goals"],        queryFn: () => apiRequest("GET", "/api/goals") });
  const { data: targets }           = useQuery<any>({   queryKey: ["/api/targets"],       queryFn: () => apiRequest("GET", "/api/targets") });
  const { data: measurements = [] } = useQuery<any[]>({ queryKey: ["/api/measurements"], queryFn: () => apiRequest("GET", "/api/measurements") });
  const { data: strengthOptions = [] } = useQuery<StrengthOption[]>({
    queryKey: ["/api/goals/strength-options"], queryFn: () => apiRequest("GET", "/api/goals/strength-options"),
  });

  const latestWeightGrams: number | null = measurements[0]?.weightGrams ?? null;
  const activeGoals = goals.filter((g: any) => g.isActive);
  const pastGoals   = goals.filter((g: any) => !g.isActive);

  // ── New goal ──
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedType, setSelectedType] = useState<GoalTypeKey>("weight_loss");
  const [labelText, setLabelText] = useState("");
  const [targetValueText, setTargetValueText] = useState("");
  const [deadlineText, setDeadlineText] = useState("");
  const [exercise, setExercise] = useState<StrengthOption | null>(null);

  function openModal() {
    setSelectedType("weight_loss"); setLabelText(""); setTargetValueText(""); setDeadlineText(""); setExercise(null);
    setModalOpen(true);
  }

  const refreshGoals = () => {
    qc.invalidateQueries({ queryKey: ["/api/goals"] });
    qc.invalidateQueries({ queryKey: ["/api/targets"] });
  };

  const createGoal = useMutation({
    mutationFn: (body: any) => apiRequest("POST", "/api/goals", body),
    onSuccess: () => { refreshGoals(); setModalOpen(false); },
    onError: (e: any) => Alert.alert("Could not save goal", e?.message ?? "Please try again"),
  });
  const deleteGoal = useMutation({
    mutationFn: (id: number) => apiRequest("DELETE", `/api/goals/${id}`),
    onSuccess: refreshGoals,
    onError: (e: any) => Alert.alert("Could not delete goal", e?.message ?? "Please try again"),
  });

  // ── Link an exercise to an existing strength goal ──
  const [linkGoal, setLinkGoal] = useState<any | null>(null);
  const linkExercise = useMutation({
    mutationFn: ({ goalId, exerciseId }: { goalId: number; exerciseId: number }) => apiRequest("PATCH", `/api/goals/${goalId}`, { exerciseId }),
    onSuccess: () => { refreshGoals(); setLinkGoal(null); },
    onError: (e: any) => Alert.alert("Couldn't link the exercise", e?.message ?? "Please try again"),
  });

  function confirmDelete(id: number) {
    if (Platform.OS === "web") {
      if (window.confirm("Delete this goal?")) deleteGoal.mutate(id);
    } else {
      Alert.alert("Delete goal", "Are you sure?", [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: () => deleteGoal.mutate(id) },
      ]);
    }
  }

  function handleCreate() {
    const rawVal = parseFloat(targetValueText);
    if (!targetValueText || isNaN(rawVal) || rawVal <= 0) return Alert.alert("Check the target", "Enter a target number.");
    const isStrength = selectedType === "strength";
    if (isStrength && !exercise) return Alert.alert("Pick an exercise", "Choose the lift this goal is for.");
    let deadline: string | undefined;
    if (deadlineText.trim()) {
      const iso = toIsoDate(deadlineText);
      if (!iso) return Alert.alert("Check the date", "Use mm/dd/yyyy, e.g. 03/01/2027.");
      deadline = iso;
    }
    const isBodyFat = selectedType === "body_comp";
    const body: any = {
      type: selectedType,
      label: labelText.trim() || (isStrength && exercise ? `${exercise.name} ${rawVal} lbs` : goalType(selectedType).label),
      targetValue: isBodyFat ? rawVal : lbsToGrams(rawVal),
      unit: isBodyFat ? "%" : "lbs",
      isActive: true,
      startDate: new Date().toISOString().slice(0, 10),
      deadline,
    };
    if (isStrength) body.exerciseId = exercise!.exerciseId; // the server sets the start from your best lift
    else if (!isBodyFat) body.startValue = latestWeightGrams ?? undefined;
    createGoal.mutate(body);
  }

  const label = (s: string) => (
    <Text style={{ fontSize: 11, fontFamily: "Sora-SemiBold", color: C.muted, letterSpacing: 0.6, marginBottom: 8 }}>{s}</Text>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top"]}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingBottom: 48 }} showsVerticalScrollIndicator={false}>

        <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 20, paddingTop: 4 }}>
          <View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Sparkles size={22} color={C.text} />
              <Text style={{ fontSize: 28, fontFamily: "Sora-Bold", color: C.text, letterSpacing: -0.5 }}>AI Coach</Text>
            </View>
            <Text style={{ fontSize: 13, fontFamily: "Sora", color: C.muted, marginTop: 2 }}>Your plan, check-ins, targets and goals</Text>
          </View>
          <Pressable onPress={openModal}
            style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: C.text, borderRadius: 22, paddingHorizontal: 16, paddingVertical: 10, opacity: pressed ? 0.8 : 1, marginTop: 4 })}>
            <Plus size={14} color={C.bg} strokeWidth={2.5} />
            <Text style={{ fontSize: 13, fontFamily: "Sora-SemiBold", color: C.bg }}>New goal</Text>
          </Pressable>
        </View>

        <CoachPanel goals={goals} targets={targets} />

        <Text style={{ fontSize: 11, fontFamily: "Sora-SemiBold", letterSpacing: 0.8, color: C.muted, marginBottom: 10 }}>ACTIVE GOALS</Text>
        {activeGoals.length === 0 ? (
          <View style={{ backgroundColor: C.card, borderRadius: 20, padding: 36, alignItems: "center", gap: 10, marginBottom: 20 }}>
            <Target size={30} color={C.muted} strokeWidth={1.5} />
            <Text style={{ fontSize: 14, fontFamily: "Sora-Medium", color: C.muted, textAlign: "center" }}>No active goals yet. Add one to get started.</Text>
          </View>
        ) : (
          <View style={{ marginBottom: 10 }}>
            {activeGoals.map((g: any) => (
              <GoalCard key={g.id} goal={g} latestWeightGrams={latestWeightGrams} onDelete={confirmDelete} onLink={setLinkGoal} />
            ))}
          </View>
        )}

        {pastGoals.length > 0 && (
          <>
            <Text style={{ fontSize: 11, fontFamily: "Sora-SemiBold", letterSpacing: 0.8, color: C.muted, marginBottom: 10, marginTop: 10 }}>COMPLETED</Text>
            {pastGoals.map((g: any) => (
              <View key={g.id} style={{ backgroundColor: C.card, borderRadius: 16, padding: 14, marginBottom: 8, flexDirection: "row", alignItems: "center", gap: 10 }}>
                <CheckCircle2 size={16} color={C.muted} />
                <Text style={{ fontSize: 13, fontFamily: "Sora-Medium", color: C.muted, flex: 1 }} numberOfLines={1}>{g.label}</Text>
              </View>
            ))}
          </>
        )}
      </ScrollView>

      {/* ── New goal ── */}
      <Modal visible={modalOpen} transparent animationType="slide" onRequestClose={() => setModalOpen(false)}>
        <Pressable onPress={() => setModalOpen(false)} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" }}>
          <Pressable onPress={() => {}} style={{ backgroundColor: C.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 20, paddingBottom: 40 }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 18 }}>
              <Text style={{ fontSize: 20, fontFamily: "Sora-Bold", color: C.text }}>New goal</Text>
              <Pressable onPress={() => setModalOpen(false)} hitSlop={8}><X size={20} color={C.muted} /></Pressable>
            </View>

            {label("GOAL")}
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 18 }}>
              {GOAL_TYPES.map(t => {
                const on = selectedType === t.key;
                return (
                  <Pressable key={t.key} onPress={() => setSelectedType(t.key)}
                    style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 11, width: "48%", flexGrow: 1, backgroundColor: on ? C.text : "transparent", borderWidth: 1.5, borderColor: on ? C.text : C.line, opacity: pressed ? 0.8 : 1 })}>
                    <t.Icon size={14} color={on ? C.bg : C.text} />
                    <Text style={{ fontSize: 13, fontFamily: "Sora-SemiBold", color: on ? C.bg : C.text }}>{t.label}</Text>
                  </Pressable>
                );
              })}
            </View>

            {selectedType === "strength" && (
              <>
                {label("EXERCISE")}
                <ExercisePicker options={strengthOptions} selected={exercise?.exerciseId ?? null} onSelect={setExercise} />
              </>
            )}

            <View style={{ flexDirection: "row", gap: 10, marginBottom: 16 }}>
              <View style={{ flex: 1 }}>
                {label(selectedType === "body_comp" ? "TARGET BODY FAT (%)" : selectedType === "strength" ? "WEIGHT TO LIFT (LBS)" : "TARGET WEIGHT (LBS)")}
                <TextInput value={targetValueText} onChangeText={setTargetValueText} keyboardType="decimal-pad" placeholderTextColor={C.muted}
                  placeholder={selectedType === "weight_loss" ? "175" : selectedType === "weight_gain" ? "185" : selectedType === "body_comp" ? "15" : exercise ? String(Math.round(gramsToLbs(exercise.bestGrams) + 10)) : "225"}
                  style={inputStyle} />
              </View>
              <View style={{ flex: 1 }}>
                {label("BY (OPTIONAL)")}
                <TextInput value={deadlineText} onChangeText={setDeadlineText} placeholder="mm/dd/yyyy" placeholderTextColor={C.muted}
                  keyboardType={Platform.OS === "web" ? "default" : "numbers-and-punctuation"} style={inputStyle} />
              </View>
            </View>

            {label("NAME (OPTIONAL)")}
            <TextInput value={labelText} onChangeText={setLabelText} placeholderTextColor={C.muted} style={{ ...inputStyle, marginBottom: 22 }}
              placeholder={selectedType === "strength" && exercise ? `${exercise.name} ${targetValueText || "…"} lbs` : goalType(selectedType).label} />

            <Pressable onPress={handleCreate} disabled={createGoal.isPending}
              style={({ pressed }) => ({ backgroundColor: C.text, borderRadius: 16, paddingVertical: 15, alignItems: "center", opacity: pressed || createGoal.isPending ? 0.7 : 1 })}>
              <Text style={{ fontSize: 15, fontFamily: "Sora-Bold", color: C.bg }}>{createGoal.isPending ? "Saving…" : "Create goal"}</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      {/* ── Link an exercise to a strength goal ── */}
      <Modal visible={!!linkGoal} transparent animationType="slide" onRequestClose={() => setLinkGoal(null)}>
        <Pressable onPress={() => setLinkGoal(null)} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" }}>
          <Pressable onPress={() => {}} style={{ backgroundColor: C.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 20, paddingBottom: 40 }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
              <Text style={{ fontSize: 20, fontFamily: "Sora-Bold", color: C.text }}>Which exercise?</Text>
              <Pressable onPress={() => setLinkGoal(null)} hitSlop={8}><X size={20} color={C.muted} /></Pressable>
            </View>
            <Text style={{ fontSize: 13, fontFamily: "Sora", color: C.muted, marginBottom: 14 }}>
              "{linkGoal?.label}" will track your best lift on this exercise.
            </Text>
            <ExercisePicker options={strengthOptions} selected={null}
              onSelect={o => linkGoal && linkExercise.mutate({ goalId: linkGoal.id, exerciseId: o.exerciseId })} />
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}
