/**
 * Active workout session screen
 * Route: /workout/:workoutId?templateId=:templateId
 *
 * Features:
 *  - Elapsed timer
 *  - Exercises pre-loaded from template (if templateId provided)
 *  - Previous performance snippet per exercise
 *  - Set entry (weight + reps) with mark-complete checkbox
 *  - Rest timer overlay (auto-starts after completing a set)
 *  - Add / remove sets and exercises
 *  - Finish → saves sets, patches workout with duration
 */

import { useState, useEffect, useCallback, useMemo } from "react";
import {
  View, Text, ScrollView, Pressable, TextInput, Modal,
  ActivityIndicator, KeyboardAvoidingView, Platform, Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQuery, useQueries, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api";
import { useTheme } from "@/hooks/use-theme";
import { useHealth } from "@/hooks/use-health";
import { gramsToLbs, lbsToGrams } from "@/lib/utils";
import { suggestNextWeight, estimate1RM } from "@shared/training";
import { CelebrationModal } from "@/components/CelebrationModal";
import { ArrowLeft, Check, Plus, X, Search, Timer, ChevronDown, ChevronUp, Maximize2, Lightbulb, Repeat } from "lucide-react-native";
import Svg, { Circle, Line, G } from "react-native-svg";
import { C, inkA } from "@/lib/theme";

// ── Rest timer ring constants ──────────────────────────────────────
const SVG_SIZE  = 210;
const CX        = SVG_SIZE / 2;
const CY        = SVG_SIZE / 2;
const RING_R    = 82;
const RING_CIRC = 2 * Math.PI * RING_R;   // ≈ 515
const LIME      = C.text;
// Pre-compute static tick-mark endpoints (60 ticks, like a clock face)
const TICKS = Array.from({ length: 60 }, (_, i) => {
  const ang      = (i / 60) * Math.PI * 2 - Math.PI / 2;
  const isLong   = i % 5 === 0;
  const outerR   = 99;
  const innerR   = isLong ? 93 : 96;
  return {
    x1: CX + Math.cos(ang) * innerR,
    y1: CY + Math.sin(ang) * innerR,
    x2: CX + Math.cos(ang) * outerR,
    y2: CY + Math.sin(ang) * outerR,
    isLong,
  };
});

// ── Types ─────────────────────────────────────────────────────────
interface Exercise { id: number; name: string; primaryMuscle: string; category: string; equipment?: string; }
interface PrevPerf  { date: string; sets: { reps: number; weightGrams: number }[]; }
type FieldSource    = "prev" | "user" | "empty";
type SetEntry       = { reps: string; weight: string; done: boolean; repsSource: FieldSource; weightSource: FieldSource; };
interface ActiveEx  { exercise: Exercise; sets: SetEntry[]; templateExerciseId?: number; }

// ── Helpers ───────────────────────────────────────────────────────
function fmtElapsed(secs: number): string {
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (h > 0) return `${h}:${pad(m)}:${pad(s)}`;
  return `${pad(m)}:${pad(s)}`;
}
function pad(n: number) { return String(n).padStart(2, "0"); }
function fmtRest(secs: number): string {
  return `${Math.floor(secs / 60)}:${pad(secs % 60)}`;
}

// ── Screen ────────────────────────────────────────────────────────
export default function WorkoutSessionScreen() {
  const params = useLocalSearchParams<{ workoutId: string; templateId?: string }>();
  const workoutId  = params.workoutId;
  const templateId = params.templateId;
  const router = useRouter();
  const { palette } = useTheme();
  const { card, cardBorder: border, text, muted, accent, accentText, bg } = palette;
  const qc = useQueryClient();
  const health = useHealth();

  const [exercises,    setExercises]    = useState<ActiveEx[]>([]);
  const [elapsed,      setElapsed]      = useState(0);
  const [restSecs,     setRestSecs]     = useState<number | null>(null);
  const [restDefault,  setRestDefault]  = useState(90);
  const [showAddEx,    setShowAddEx]    = useState(false);
  const [exSearch,     setExSearch]     = useState("");
  const [saving,       setSaving]       = useState(false);
  const [prevPerf,     setPrevPerf]     = useState<Record<number, PrevPerf>>({});
  const [confirm,      setConfirm]      = useState<{ title: string; body: string; onOk: () => void } | null>(null);
  const [restMinimized, setRestMinimized] = useState(false);
  const [targetRepsByExerciseId, setTargetRepsByExerciseId] = useState<Record<number, string>>({});
  const [dismissedSuggestions, setDismissedSuggestions] = useState<Record<number, boolean>>({});
  const [celebration, setCelebration] = useState<{ title: string; lines: string[] } | null>(null);
  const [replacingIndex, setReplacingIndex] = useState<number | null>(null);
  const [routinePrompt, setRoutinePrompt] = useState<{ body: string } | null>(null);

  // ── Workout meta ──
  const { data: workout } = useQuery<any>({
    queryKey: ["/api/workouts", workoutId],
    queryFn: () => apiRequest("GET", `/api/workouts/${workoutId}`),
    enabled: !!workoutId,
  });

  // ── Template exercises ──
  const { data: template } = useQuery<any>({
    queryKey: ["/api/templates", templateId],
    queryFn: () => apiRequest("GET", `/api/templates/${templateId}`),
    enabled: !!templateId,
  });

  // ── Exercise search ──
  const { data: searchResults = [] } = useQuery<Exercise[]>({
    queryKey: ["/api/exercises", exSearch],
    queryFn: () => apiRequest("GET", `/api/exercises?search=${encodeURIComponent(exSearch)}&limit=50`),
    enabled: showAddEx,
  });

  // Populate exercises from template on load
  useEffect(() => {
    if (!template?.exercises?.length || exercises.length > 0) return;
    const initial: ActiveEx[] = template.exercises
      .sort((a: any, b: any) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0))
      .map((te: any) => ({
        exercise: {
          id:            te.exerciseId,
          name:          te.exerciseName ?? te.name ?? "Exercise",
          primaryMuscle: te.primaryMuscle ?? "",
          category:      te.category ?? "",
          equipment:     te.equipment ?? "",
        },
        templateExerciseId: te.id,
        sets: Array.from(
          { length: te.targetSets ?? 3 },
          (): SetEntry => ({
            reps: te.targetReps ? String(te.targetReps) : "",
            weight: "",
            done: false,
            repsSource: te.targetReps ? "user" : "empty",
            weightSource: "empty",
          })
        ),
      }));
    setExercises(initial);
    setTargetRepsByExerciseId(
      Object.fromEntries(
        template.exercises.map((te: any) => [te.exerciseId, te.targetReps ?? "8-12"])
      )
    );

    // Fetch previous performance for each exercise
    initial.forEach(async (ae) => {
      try {
        const hist = await apiRequest<any>(
          "GET", `/api/exercises/${ae.exercise.id}/history?limit=1`
        );
        const last = hist?.[0];
        if (last?.date) {
          setPrevPerf(prev => ({ ...prev, [ae.exercise.id]: { date: last.date, sets: last.setsData } }));
        }
      } catch {
        // No previous data — that's fine
      }
    });
  }, [template]);

  // Pre-fill empty weight/reps fields with previous performance, once it loads
  useEffect(() => {
    setExercises(prev => prev.map(ae => {
      const p = prevPerf[ae.exercise.id];
      if (!p) return ae;
      let changed = false;
      const sets = ae.sets.map((s, si) => {
        const pSet = p.sets[si];
        if (!pSet) return s;
        let next = s;
        if (s.weight === "" && s.weightSource !== "user") {
          next = { ...next, weight: String(gramsToLbs(pSet.weightGrams)), weightSource: "prev" };
          changed = true;
        }
        if (s.reps === "" && s.repsSource !== "user") {
          next = { ...next, reps: String(pSet.reps), repsSource: "prev" };
          changed = true;
        }
        return next;
      });
      return changed ? { ...ae, sets } : ae;
    }));
  }, [prevPerf]);

  // ── Progressive-overload suggestions ──
  const suggestions = useMemo(() => {
    const out: Record<number, { weightGrams: number; note: string }> = {};
    for (const ae of exercises) {
      const prev = prevPerf[ae.exercise.id];
      if (!prev?.sets?.length) continue;
      const suggestion = suggestNextWeight(
        prev.sets,
        targetRepsByExerciseId[ae.exercise.id],
        ae.exercise.equipment
      );
      if (suggestion) out[ae.exercise.id] = suggestion;
    }
    return out;
  }, [exercises, prevPerf, targetRepsByExerciseId]);

  // ── Elapsed timer ──
  useEffect(() => {
    const id = setInterval(() => setElapsed(s => s + 1), 1000);
    return () => clearInterval(id);
  }, []);

  // ── Rest countdown ──
  useEffect(() => {
    if (restSecs === null || restSecs <= 0) {
      if (restSecs === 0) setRestSecs(null);
      return;
    }
    const id = setTimeout(() => setRestSecs(s => s !== null ? s - 1 : null), 1000);
    return () => clearTimeout(id);
  }, [restSecs]);

  // ── Set actions ──
  const toggleDone = (ei: number, si: number) => {
    setExercises(prev => {
      const copy = prev.map((ae, i) =>
        i !== ei ? ae : {
          ...ae,
          sets: ae.sets.map((s, j) =>
            j !== si ? s : { ...s, done: !s.done }
          ),
        }
      );
      const wasNotDone = !prev[ei].sets[si].done;
      if (wasNotDone) { setRestSecs(restDefault); setRestMinimized(false); }
      return copy;
    });
  };

  const updateSet = (ei: number, si: number, field: "reps" | "weight", val: string) => {
    setExercises(prev =>
      prev.map((ae, i) =>
        i !== ei ? ae : {
          ...ae,
          sets: ae.sets.map((s, j) =>
            j !== si ? s : {
              ...s,
              [field]: val,
              [field === "reps" ? "repsSource" : "weightSource"]: "user",
            }
          ),
        }
      )
    );
  };

  const addSet = (ei: number) => {
    setExercises(prev =>
      prev.map((ae, i) => {
        if (i !== ei) return ae;
        const last = ae.sets[ae.sets.length - 1];
        return {
          ...ae,
          sets: [...ae.sets, {
            reps: last?.reps ?? "", weight: last?.weight ?? "", done: false,
            repsSource: last?.reps ? "user" : "empty",
            weightSource: last?.weight ? "user" : "empty",
          }],
        };
      })
    );
  };

  const removeSet = (ei: number, si: number) => {
    setExercises(prev =>
      prev.map((ae, i) => {
        if (i !== ei || ae.sets.length <= 1) return ae;
        return { ...ae, sets: ae.sets.filter((_, j) => j !== si) };
      })
    );
  };

  const removeExercise = (ei: number) => {
    setExercises(prev => prev.filter((_, i) => i !== ei));
  };

  const moveExercise = (ei: number, dir: -1 | 1) => {
    setExercises(prev => {
      const j = ei + dir;
      if (j < 0 || j >= prev.length) return prev;
      const copy = [...prev];
      [copy[ei], copy[j]] = [copy[j], copy[ei]];
      return copy;
    });
  };

  const openReplaceExercise = (ei: number) => {
    setReplacingIndex(ei);
    setShowAddEx(true);
  };

  const addExercise = (ex: Exercise) => {
    if (replacingIndex !== null) {
      setExercises(prev => prev.map((ae, i) => i !== replacingIndex ? ae : {
        exercise: ex,
        templateExerciseId: undefined,
        sets: ae.sets.map(() => ({ reps: "", weight: "", done: false, repsSource: "empty" as FieldSource, weightSource: "empty" as FieldSource })),
      }));
    } else {
      setExercises(prev => [
        ...prev,
        { exercise: ex, sets: [
          { reps: "", weight: "", done: false, repsSource: "empty", weightSource: "empty" },
          { reps: "", weight: "", done: false, repsSource: "empty", weightSource: "empty" },
          { reps: "", weight: "", done: false, repsSource: "empty", weightSource: "empty" },
        ]},
      ]);
    }
    // Fetch previous performance for the (new or replacement) exercise
    apiRequest<any>("GET", `/api/exercises/${ex.id}/history?limit=1`)
      .then(hist => {
        const last = hist?.[0];
        if (last?.date) setPrevPerf(p => ({ ...p, [ex.id]: { date: last.date, sets: last.setsData } }));
      })
      .catch(() => {});
    setShowAddEx(false);
    setExSearch("");
    setReplacingIndex(null);
  };

  // ── Has the exercise list/order changed from the template it was started from? ──
  const routineChanged = useMemo(() => {
    if (!templateId || !template?.exercises?.length) return false;
    const orig = [...template.exercises]
      .sort((a: any, b: any) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0))
      .map((te: any) => ({ templateExerciseId: te.id, exerciseId: te.exerciseId }));
    if (orig.length !== exercises.length) return true;
    return orig.some((o, i) =>
      o.templateExerciseId !== exercises[i].templateExerciseId || o.exerciseId !== exercises[i].exercise.id
    );
  }, [templateId, template, exercises]);

  // ── Apply the current exercise list/order back to the routine template ──
  const syncRoutineToTemplate = useCallback(async () => {
    if (!templateId) return;
    const origExercises: any[] = template?.exercises ?? [];
    const currentTemplateExerciseIds = new Set(
      exercises.map(ae => ae.templateExerciseId).filter((id): id is number => id != null)
    );
    // Remove template exercises that were dropped or replaced
    for (const te of origExercises) {
      if (!currentTemplateExerciseIds.has(te.id)) {
        await apiRequest("DELETE", `/api/template-exercises/${te.id}`);
      }
    }
    // Update order for kept exercises, add rows for new/replaced ones
    for (let i = 0; i < exercises.length; i++) {
      const ae = exercises[i];
      if (ae.templateExerciseId != null) {
        await apiRequest("PATCH", `/api/template-exercises/${ae.templateExerciseId}`, { orderIndex: i });
      } else {
        await apiRequest("POST", `/api/templates/${templateId}/exercises`, {
          exerciseId: ae.exercise.id,
          orderIndex: i,
          targetSets: ae.sets.length,
          targetReps: targetRepsByExerciseId[ae.exercise.id] ?? "8-12",
        });
      }
    }
    qc.invalidateQueries({ queryKey: ["/api/templates"] });
    qc.invalidateQueries({ queryKey: ["/api/templates", templateId] });
  }, [templateId, template, exercises, targetRepsByExerciseId, qc]);

  // ── Finish ──
  const finishWorkout = useCallback(async (updateRoutine: boolean) => {
    setSaving(true);
    try {
      if (updateRoutine) {
        await syncRoutineToTemplate();
      }
      for (const { exercise, sets } of exercises) {
        for (let i = 0; i < sets.length; i++) {
          const s = sets[i];
          // Skip sets that are still showing prefilled/empty defaults and weren't confirmed
          if (!s.done && s.weightSource !== "user" && s.repsSource !== "user") continue;
          await apiRequest("POST", `/api/workouts/${workoutId}/sets`, {
            exerciseId:  exercise.id,
            setNumber:   i + 1,
            reps:        parseInt(s.reps) || 0,
            weightGrams: lbsToGrams(parseFloat(s.weight) || 0),
            isWarmup:    false,
          });
        }
      }
      const completedAt     = new Date().toISOString();
      const startedAt       = new Date(Date.now() - elapsed * 1000).toISOString();
      const durationMinutes = Math.round(elapsed / 60);
      await apiRequest("PATCH", `/api/workouts/${workoutId}`, {
        startedAt,
        completedAt,
        durationMinutes,
      });
      // Write workout to Apple Health silently
      if (health.authorized && durationMinutes > 0) {
        const startDate = new Date(Date.now() - elapsed * 1000).toISOString();
        health.writeWorkout({ startDate, durationMinutes });
      }
      qc.invalidateQueries({ queryKey: ["/api/workouts"] });

      // Detect PRs: best est-1RM this session vs. best from last session
      const prLines: string[] = [];
      for (const { exercise, sets } of exercises) {
        const prev = prevPerf[exercise.id];
        if (!prev?.sets?.length) continue;
        const priorBest = Math.max(...prev.sets.map(s => estimate1RM(s.weightGrams, s.reps)));
        let thisBest = 0, thisBestSet: SetEntry | null = null;
        for (const s of sets.filter(x => x.done)) {
          const e1 = estimate1RM(lbsToGrams(parseFloat(s.weight) || 0), parseInt(s.reps) || 0);
          if (e1 > thisBest) { thisBest = e1; thisBestSet = s; }
        }
        if (thisBestSet && thisBest > priorBest) {
          prLines.push(`🎉 New PR: ${exercise.name} — ${thisBestSet.weight} × ${thisBestSet.reps}`);
        }
      }

      // Check for newly-earned badges (strength milestones, streaks, volume, etc.)
      let badgeLines: string[] = [];
      try {
        const newBadges = await apiRequest<{ emoji: string; label: string }[]>("POST", "/api/badges/check");
        badgeLines = newBadges.map(b => `${b.emoji} New Badge: ${b.label}`);
      } catch {
        // Non-critical — the workout is already saved either way.
      }

      const allLines = [...prLines, ...badgeLines];
      if (allLines.length > 0) {
        const title = prLines.length > 0 && badgeLines.length > 0
          ? "Records & Badges!"
          : badgeLines.length > 0 ? "New Badge!" : "Personal Records!";
        setCelebration({ title, lines: allLines });
      } else {
        router.replace("/(tabs)/workouts");
      }
    } catch (e: any) {
      Alert.alert("Error", e?.message ?? "Could not save workout.");
    } finally {
      setSaving(false);
    }
  }, [exercises, prevPerf, elapsed, workoutId, qc, router, syncRoutineToTemplate]);

  const dismissCelebration = useCallback(() => {
    setCelebration(null);
    router.replace("/(tabs)/workouts");
  }, [router]);

  const confirmFinish = () => {
    const doneSets = exercises.reduce((s, ae) => s + ae.sets.filter(x => x.done).length, 0);
    const summary = `${fmtElapsed(elapsed)} · ${exercises.length} exercise${exercises.length !== 1 ? "s" : ""} · ${doneSets} sets completed`;
    if (templateId && routineChanged) {
      setRoutinePrompt({ body: summary });
    } else {
      setConfirm({
        title: "Finish Workout?",
        body: summary,
        onOk: () => finishWorkout(false),
      });
    }
  };

  // ── Render ──
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: bg }} edges={["top"]}>
      {/* ── Top bar ── */}
      <View style={{
        flexDirection: "row", alignItems: "center",
        paddingHorizontal: 16, paddingVertical: 12,
        borderBottomWidth: 1, borderBottomColor: border,
      }}>
        <Pressable
          onPress={() => setConfirm({
            title: "Leave Workout?",
            body: "Unsaved sets will be lost.",
            onOk: () => router.replace("/(tabs)/workouts"),
          })}
          style={{ marginRight: 12 }}
        >
          <ArrowLeft size={22} color={text} />
        </Pressable>

        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 16, color: text }} numberOfLines={1}>
            {workout?.name ?? "Workout"}
          </Text>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: muted, letterSpacing: 1 }}>
            {fmtElapsed(elapsed)}
          </Text>
        </View>

        <Pressable
          onPress={confirmFinish}
          disabled={saving}
          style={({ pressed }) => ({
            backgroundColor: C.text, borderRadius: 14,
            paddingHorizontal: 14, paddingVertical: 8,
            flexDirection: "row", alignItems: "center", gap: 5,
            opacity: pressed || saving ? 0.7 : 1,
          })}
        >
          {saving
            ? <ActivityIndicator size="small" color={C.bg} />
            : <Check size={15} color={C.bg} />
          }
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.bg }}>Finish</Text>
        </Pressable>
      </View>

      {/* ── Exercise list ── */}
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        keyboardVerticalOffset={0}
      >
        <ScrollView
          contentContainerStyle={{ padding: 16, paddingBottom: restSecs !== null && !restMinimized ? 380 : 48 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {exercises.map((ae, ei) => {
            const prev      = prevPerf[ae.exercise.id];
            const doneCount = ae.sets.filter(s => s.done).length;
            return (
              <View key={ei} style={{
                backgroundColor: card, borderRadius: 18, padding: 14,
                borderWidth: 1, borderColor: border, marginBottom: 12, overflow: "hidden",
              }}>
                {/* Large faded exercise number */}
                <Text pointerEvents="none" style={{
                  position: "absolute", right: 8, bottom: -10,
                  fontFamily: "Sora-Bold", fontSize: 76, color: inkA(0.06), letterSpacing: -3,
                }}>
                  {String(ei + 1).padStart(2, "0")}
                </Text>

                {/* Exercise header */}
                <View style={{
                  flexDirection: "row", alignItems: "flex-start",
                  justifyContent: "space-between", marginBottom: 10,
                }}>
                  <View style={{ flex: 1, marginRight: 8 }}>
                    <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: text }}>
                      {ae.exercise.name}
                    </Text>
                    {ae.exercise.primaryMuscle ? (
                      <Text style={{
                        fontFamily: "Sora", fontSize: 11,
                        color: muted, textTransform: "capitalize", marginTop: 1,
                      }}>
                        {ae.exercise.primaryMuscle}
                      </Text>
                    ) : null}
                  </View>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                    <Pressable
                      onPress={() => moveExercise(ei, -1)}
                      disabled={ei === 0}
                      style={{ padding: 4, opacity: ei === 0 ? 0.3 : 1 }}
                    >
                      <ChevronUp size={16} color={muted} />
                    </Pressable>
                    <Pressable
                      onPress={() => moveExercise(ei, 1)}
                      disabled={ei === exercises.length - 1}
                      style={{ padding: 4, opacity: ei === exercises.length - 1 ? 0.3 : 1 }}
                    >
                      <ChevronDown size={16} color={muted} />
                    </Pressable>
                    <Pressable onPress={() => openReplaceExercise(ei)} style={{ padding: 4 }}>
                      <Repeat size={16} color={muted} />
                    </Pressable>
                    <Pressable onPress={() => removeExercise(ei)} style={{ padding: 4 }}>
                      <X size={16} color={muted} />
                    </Pressable>
                  </View>
                </View>

                {/* Progressive-overload suggestion */}
                {suggestions[ae.exercise.id] && !dismissedSuggestions[ae.exercise.id] && (
                  <Pressable
                    onPress={() => setDismissedSuggestions(prev => ({ ...prev, [ae.exercise.id]: true }))}
                    style={({ pressed }) => ({
                      flexDirection: "row", alignItems: "center", gap: 6,
                      backgroundColor: inkA(0.08), borderRadius: 10,
                      paddingVertical: 6, paddingHorizontal: 10, marginBottom: 8,
                      opacity: pressed ? 0.7 : 1,
                    })}
                  >
                    <Lightbulb size={12} color={C.text} />
                    <Text style={{ flex: 1, fontFamily: "Sora-Medium", fontSize: 11, color: C.text }}>
                      Try {gramsToLbs(suggestions[ae.exercise.id].weightGrams)} lbs — {suggestions[ae.exercise.id].note.charAt(0).toLowerCase() + suggestions[ae.exercise.id].note.slice(1)}
                    </Text>
                    <X size={12} color={C.text} />
                  </Pressable>
                )}

                {/* Column headers */}
                <View style={{ flexDirection: "row", gap: 6, marginBottom: 4, width: "100%" }}>
                  <Text style={{ width: 20, fontFamily: "Sora-SemiBold", fontSize: 9, color: muted, textAlign: "center", letterSpacing: 0.5 }}>
                    SET
                  </Text>
                  <Text style={{ width: 52, flexShrink: 0, fontFamily: "Sora-SemiBold", fontSize: 9, color: muted, textAlign: "center", letterSpacing: 0.5 }}>
                    PREV
                  </Text>
                  <Text style={{ flex: 1, minWidth: 0, fontFamily: "Sora-SemiBold", fontSize: 9, color: muted, textAlign: "center", letterSpacing: 0.5 }}>
                    LBS
                  </Text>
                  <Text style={{ flex: 1, minWidth: 0, fontFamily: "Sora-SemiBold", fontSize: 9, color: muted, textAlign: "center", letterSpacing: 0.5 }}>
                    REPS
                  </Text>
                  <View style={{ width: 32, flexShrink: 0 }} />
                </View>

                {/* Set rows */}
                {ae.sets.map((s, si) => {
                  const pSet = prev?.sets[si];
                  return (
                    <View key={si} style={{
                      flexDirection: "row", gap: 6, marginBottom: 7, alignItems: "center",
                      // Prevent row from overflowing card on narrow screens
                      width: "100%",
                    }}>
                      {/* Set number — fixed width */}
                      <Text style={{
                        width: 20, fontFamily: "Sora-SemiBold", fontSize: 13,
                        color: s.done ? C.text : muted, textAlign: "center",
                        flexShrink: 0,
                      }}>
                        {si + 1}
                      </Text>

                      {/* Previous performance for this set — fixed width */}
                      <Text style={{
                        width: 52, flexShrink: 0,
                        fontFamily: "Sora-Medium", fontSize: 12,
                        color: muted, textAlign: "center",
                      }} numberOfLines={1}>
                        {pSet ? `${gramsToLbs(pSet.weightGrams)}×${pSet.reps}` : "—"}
                      </Text>

                      {/* Weight — shrinkable */}
                      <TextInput
                        value={s.weight}
                        onChangeText={v => updateSet(ei, si, "weight", v)}
                        keyboardType="decimal-pad"
                        placeholder={pSet ? String(gramsToLbs(pSet.weightGrams)) : "0"}
                        placeholderTextColor={inkA(0.2)}
                        style={{
                          flex: 1, minWidth: 0,
                          backgroundColor: s.done ? inkA(0.07) : C.card,
                          borderRadius: 10, paddingVertical: 10, paddingHorizontal: 4,
                          textAlign: "center", fontFamily: "Sora-SemiBold", fontSize: 14,
                          color: s.weightSource === "prev" ? inkA(0.35) : text,
                          borderWidth: 1, borderColor: s.done ? inkA(0.3) : border,
                        }}
                      />

                      {/* Reps — shrinkable */}
                      <TextInput
                        value={s.reps}
                        onChangeText={v => updateSet(ei, si, "reps", v)}
                        keyboardType="number-pad"
                        placeholder={pSet ? String(pSet.reps) : "0"}
                        placeholderTextColor={inkA(0.2)}
                        style={{
                          flex: 1, minWidth: 0,
                          backgroundColor: s.done ? inkA(0.07) : C.card,
                          borderRadius: 10, paddingVertical: 10, paddingHorizontal: 4,
                          textAlign: "center", fontFamily: "Sora-SemiBold", fontSize: 14,
                          color: s.repsSource === "prev" ? inkA(0.35) : text,
                          borderWidth: 1, borderColor: s.done ? inkA(0.3) : border,
                        }}
                      />

                      {/* Done button — fixed, never shrinks */}
                      <Pressable
                        onPress={() => toggleDone(ei, si)}
                        onLongPress={() => {
                          if (ae.sets.length > 1) removeSet(ei, si);
                        }}
                        style={({ pressed }) => ({
                          width: 32, height: 32, borderRadius: 16, flexShrink: 0,
                          backgroundColor: s.done ? C.text : C.card,
                          borderWidth: 1.5,
                          borderColor: s.done ? C.text : border,
                          alignItems: "center", justifyContent: "center",
                          opacity: pressed ? 0.7 : 1,
                        })}
                      >
                        {s.done ? <Check size={15} color={C.bg} /> : null}
                      </Pressable>
                    </View>
                  );
                })}

                {/* Footer row */}
                <View style={{
                  flexDirection: "row", alignItems: "center",
                  justifyContent: "space-between", marginTop: 4,
                }}>
                  <Pressable
                    onPress={() => addSet(ei)}
                    style={({ pressed }) => ({
                      flexDirection: "row", alignItems: "center", gap: 4, opacity: pressed ? 0.7 : 1,
                    })}
                  >
                    <Plus size={13} color={muted} />
                    <Text style={{ fontFamily: "Sora-Medium", fontSize: 12, color: muted }}>
                      Add Set
                    </Text>
                  </Pressable>
                  <Text style={{
                    fontFamily: "Sora-Medium", fontSize: 11,
                    color: doneCount > 0 ? C.text : muted,
                  }}>
                    {doneCount}/{ae.sets.length} done
                  </Text>
                </View>
              </View>
            );
          })}

          {/* Add Exercise */}
          <Pressable
            onPress={() => setShowAddEx(true)}
            style={({ pressed }) => ({
              borderWidth: 1.5, borderStyle: "dashed", borderColor: C.line,
              borderRadius: 18, padding: 16, alignItems: "center",
              flexDirection: "row", justifyContent: "center", gap: 8,
              opacity: pressed ? 0.7 : 1,
            })}
          >
            <Plus size={18} color={muted} />
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: muted }}>Add Exercise</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* ── Rest Timer — minimized floating pill ── */}
      {restSecs !== null && restMinimized && (
        <Pressable
          onPress={() => setRestMinimized(false)}
          style={({ pressed }) => ({
            position: "absolute", bottom: 24, right: 20,
            width: 76, height: 76, borderRadius: 38,
            backgroundColor: C.card,
            borderWidth: 2.5, borderColor: restSecs <= 10 ? C.danger : LIME,
            alignItems: "center", justifyContent: "center",
            opacity: pressed ? 0.8 : 1,
            // simple glow via shadow (iOS/Android) — web ignores this gracefully
            shadowColor: restSecs <= 10 ? C.danger : LIME,
            shadowOffset: { width: 0, height: 0 },
            shadowOpacity: 0.7,
            shadowRadius: 12,
          })}
        >
          <Text style={{
            fontFamily: "Sora-SemiBold", fontSize: 13, letterSpacing: 0.5,
            color: restSecs <= 10 ? C.danger : LIME,
          }}>
            {fmtRest(restSecs)}
          </Text>
          <Maximize2 size={10} color={muted} style={{ marginTop: 3 }} />
        </Pressable>
      )}

      {/* ── Rest Timer — full ring overlay ── */}
      {restSecs !== null && !restMinimized && (() => {
        const progress    = restDefault > 0 ? Math.max(0, Math.min(1, restSecs / restDefault)) : 0;
        const dashOffset  = RING_CIRC * (1 - progress);
        const urgent      = restSecs <= 10;
        const ringColor   = urgent ? C.danger : LIME;

        return (
          <View style={{
            position: "absolute", bottom: 0, left: 0, right: 0,
            backgroundColor: C.card,
            borderTopLeftRadius: 26, borderTopRightRadius: 26,
            borderTopWidth: 1, borderColor: C.card,
            paddingTop: 10, paddingBottom: Platform.OS === "ios" ? 34 : 20,
            paddingHorizontal: 20, alignItems: "center",
          }}>
            {/* Header row: drag handle + minimize */}
            <View style={{ width: "100%", flexDirection: "row", alignItems: "center", marginBottom: 10 }}>
              <View style={{ flex: 1 }} />
              <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: C.line }} />
              <View style={{ flex: 1, alignItems: "flex-end" }}>
                <Pressable onPress={() => setRestMinimized(true)} style={{ padding: 4 }}>
                  <ChevronDown size={18} color={muted} />
                </Pressable>
              </View>
            </View>

            {/* Label */}
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5, marginBottom: 8 }}>
              <Timer size={12} color={muted} />
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 10, color: muted, letterSpacing: 1.2 }}>
                REST TIME
              </Text>
            </View>

            {/* ── SVG Ring ── */}
            <View style={{ width: SVG_SIZE, height: SVG_SIZE, alignItems: "center", justifyContent: "center" }}>
              <Svg width={SVG_SIZE} height={SVG_SIZE}>
                {/* Tick marks */}
                {TICKS.map((t, i) => (
                  <Line
                    key={i}
                    x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2}
                    stroke={t.isLong ? inkA(0.22) : inkA(0.1)}
                    strokeWidth={t.isLong ? 2 : 1}
                    strokeLinecap="round"
                  />
                ))}

                {/* Background track */}
                <Circle
                  cx={CX} cy={CY} r={RING_R}
                  fill="none"
                  stroke={inkA(0.06)}
                  strokeWidth={3}
                />

                {/* Glow layers (outer → inner) */}
                <G rotation="-90" origin={`${CX},${CY}`}>
                  {/* outer haze */}
                  <Circle cx={CX} cy={CY} r={RING_R} fill="none"
                    stroke={ringColor + "18"} strokeWidth={22}
                    strokeDasharray={`${RING_CIRC} ${RING_CIRC}`}
                    strokeDashoffset={dashOffset}
                    strokeLinecap="round"
                  />
                  {/* mid bloom */}
                  <Circle cx={CX} cy={CY} r={RING_R} fill="none"
                    stroke={ringColor + "45"} strokeWidth={10}
                    strokeDasharray={`${RING_CIRC} ${RING_CIRC}`}
                    strokeDashoffset={dashOffset}
                    strokeLinecap="round"
                  />
                  {/* inner glow */}
                  <Circle cx={CX} cy={CY} r={RING_R} fill="none"
                    stroke={ringColor + "aa"} strokeWidth={4}
                    strokeDasharray={`${RING_CIRC} ${RING_CIRC}`}
                    strokeDashoffset={dashOffset}
                    strokeLinecap="round"
                  />
                  {/* core */}
                  <Circle cx={CX} cy={CY} r={RING_R} fill="none"
                    stroke={ringColor} strokeWidth={2}
                    strokeDasharray={`${RING_CIRC} ${RING_CIRC}`}
                    strokeDashoffset={dashOffset}
                    strokeLinecap="round"
                  />
                </G>
              </Svg>

              {/* Time overlay — centered on top of SVG */}
              <View style={{
                position: "absolute", alignItems: "center", justifyContent: "center",
              }}>
                <Text style={{
                  fontFamily: "Sora-SemiBold", fontSize: 52, lineHeight: 56,
                  color: urgent ? C.danger : C.text,
                  letterSpacing: 2,
                }}>
                  {fmtRest(restSecs)}
                </Text>
                <Text style={{ fontFamily: "Sora-Medium", fontSize: 11, color: muted, letterSpacing: 0.5, marginTop: 2 }}>
                  {Math.round(progress * 100)}%
                </Text>
              </View>
            </View>

            {/* Controls */}
            <View style={{ flexDirection: "row", gap: 10, marginTop: 4 }}>
              {[
                { label: "−15s", onPress: () => setRestSecs(s => Math.max(0, (s ?? 0) - 15)) },
                { label: "Skip",  onPress: () => setRestSecs(null), primary: true },
                { label: "+15s", onPress: () => setRestSecs(s => (s ?? 0) + 15) },
              ].map((btn: any) => (
                <Pressable
                  key={btn.label}
                  onPress={btn.onPress}
                  style={({ pressed }) => ({
                    backgroundColor: btn.primary ? C.card : C.card,
                    borderRadius: 14, paddingHorizontal: btn.primary ? 28 : 18, paddingVertical: 10,
                    borderWidth: 1, borderColor: btn.primary ? C.line : C.card,
                    opacity: pressed ? 0.7 : 1,
                  })}
                >
                  <Text style={{
                    fontFamily: "Sora-SemiBold", fontSize: 14,
                    color: btn.primary ? C.text : C.muted,
                  }}>
                    {btn.label}
                  </Text>
                </Pressable>
              ))}
            </View>

            {/* Duration presets */}
            <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
              {[60, 90, 120, 180].map(d => (
                <Pressable
                  key={d}
                  onPress={() => { setRestDefault(d); setRestSecs(d); }}
                  style={({ pressed }) => ({
                    paddingHorizontal: 14, paddingVertical: 6, borderRadius: 12,
                    backgroundColor: restDefault === d ? inkA(0.12) : "transparent",
                    borderWidth: 1,
                    borderColor: restDefault === d ? LIME + "44" : "transparent",
                    opacity: pressed ? 0.7 : 1,
                  })}
                >
                  <Text style={{
                    fontFamily: "Sora-Medium", fontSize: 12,
                    color: restDefault === d ? LIME : muted,
                  }}>
                    {d / 60 < 1 ? `${d}s` : `${d / 60}m`}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        );
      })()}

      {/* ── PR Celebration ── */}
      <CelebrationModal
        visible={!!celebration}
        title={celebration?.title ?? ""}
        lines={celebration?.lines ?? []}
        onDismiss={dismissCelebration}
      />

      {/* ── Confirm Dialog ── */}
      <Modal visible={!!confirm} transparent animationType="fade">
        <View style={{
          flex: 1, backgroundColor: "rgba(0,0,0,0.6)",
          justifyContent: "center", alignItems: "center", padding: 32,
        }}>
          <View style={{
            backgroundColor: C.card, borderRadius: 20,
            padding: 24, width: "100%", maxWidth: 360,
            borderWidth: 1, borderColor: C.line,
          }}>
            <Text style={{ fontFamily: "Sora-Bold", fontSize: 18, color: C.text, marginBottom: 8 }}>
              {confirm?.title}
            </Text>
            <Text style={{ fontFamily: "Sora", fontSize: 14, color: C.text2, marginBottom: 24, lineHeight: 20 }}>
              {confirm?.body}
            </Text>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <Pressable
                onPress={() => setConfirm(null)}
                style={({ pressed }) => ({
                  flex: 1, paddingVertical: 13, borderRadius: 14,
                  backgroundColor: C.card, borderWidth: 1, borderColor: C.line,
                  alignItems: "center", opacity: pressed ? 0.7 : 1,
                })}
              >
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text }}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={() => { const fn = confirm?.onOk; setConfirm(null); fn?.(); }}
                style={({ pressed }) => ({
                  flex: 1, paddingVertical: 13, borderRadius: 14,
                  backgroundColor: C.danger, alignItems: "center",
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text }}>Confirm</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* ── Routine Changed Prompt ── */}
      <Modal visible={!!routinePrompt} transparent animationType="fade">
        <View style={{
          flex: 1, backgroundColor: "rgba(0,0,0,0.6)",
          justifyContent: "center", alignItems: "center", padding: 32,
        }}>
          <View style={{
            backgroundColor: C.card, borderRadius: 20,
            padding: 24, width: "100%", maxWidth: 360,
            borderWidth: 1, borderColor: C.line,
          }}>
            <Text style={{ fontFamily: "Sora-Bold", fontSize: 18, color: C.text, marginBottom: 8 }}>
              Finish Workout?
            </Text>
            <Text style={{ fontFamily: "Sora", fontSize: 14, color: C.text2, marginBottom: 8, lineHeight: 20 }}>
              {routinePrompt?.body}
            </Text>
            <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.text2, marginBottom: 20, lineHeight: 18 }}>
              You changed the exercises in this routine. Update the saved routine to match, or just save this workout.
            </Text>
            <View style={{ gap: 10 }}>
              <Pressable
                onPress={() => { setRoutinePrompt(null); finishWorkout(true); }}
                style={({ pressed }) => ({
                  paddingVertical: 13, borderRadius: 14,
                  backgroundColor: C.text, alignItems: "center",
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.bg }}>Update Routine</Text>
              </Pressable>
              <Pressable
                onPress={() => { setRoutinePrompt(null); finishWorkout(false); }}
                style={({ pressed }) => ({
                  paddingVertical: 13, borderRadius: 14,
                  backgroundColor: C.card, borderWidth: 1, borderColor: C.line,
                  alignItems: "center", opacity: pressed ? 0.7 : 1,
                })}
              >
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text }}>Just This Workout</Text>
              </Pressable>
              <Pressable
                onPress={() => setRoutinePrompt(null)}
                style={({ pressed }) => ({
                  paddingVertical: 13, borderRadius: 14,
                  alignItems: "center", opacity: pressed ? 0.7 : 1,
                })}
              >
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text2 }}>Cancel</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* ── Exercise Picker Modal ── */}
      <Modal visible={showAddEx} animationType="slide" presentationStyle="pageSheet">
        <View style={{ flex: 1, backgroundColor: bg }}>
          <View style={{
            padding: 16, flexDirection: "row", justifyContent: "space-between",
            alignItems: "center", borderBottomWidth: 1, borderBottomColor: border,
          }}>
            <Text style={{ fontFamily: "Sora-Bold", fontSize: 18, color: text }}>
              {replacingIndex !== null ? "Replace Exercise" : "Add Exercise"}
            </Text>
            <Pressable onPress={() => { setShowAddEx(false); setExSearch(""); setReplacingIndex(null); }}>
              <X size={22} color={text} />
            </Pressable>
          </View>
          <View style={{ padding: 16 }}>
            <View style={{
              flexDirection: "row", alignItems: "center", gap: 10,
              backgroundColor: C.card, borderRadius: 12,
              paddingHorizontal: 12, borderWidth: 1, borderColor: border,
            }}>
              <Search size={15} color={muted} />
              <TextInput
                value={exSearch}
                onChangeText={setExSearch}
                placeholder="Search exercises…"
                placeholderTextColor={muted}
                autoFocus
                style={{
                  flex: 1, paddingVertical: 12, color: text,
                  fontFamily: "Sora", fontSize: 14,
                }}
              />
            </View>
          </View>
          <ScrollView
            contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40 }}
            keyboardShouldPersistTaps="handled"
          >
            {searchResults.map((ex) => (
              <Pressable
                key={ex.id}
                onPress={() => addExercise(ex)}
                style={({ pressed }) => ({
                  backgroundColor: card, borderRadius: 14, padding: 14,
                  borderWidth: 1, borderColor: border, marginBottom: 8,
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <Text style={{ fontFamily: "Sora-Medium", fontSize: 14, color: text }}>
                  {ex.name}
                </Text>
                <Text style={{
                  fontFamily: "Sora", fontSize: 11, color: muted,
                  textTransform: "capitalize", marginTop: 2,
                }}>
                  {ex.primaryMuscle}{ex.primaryMuscle && ex.category ? " · " : ""}{ex.category}
                </Text>
              </Pressable>
            ))}
            {showAddEx && searchResults.length === 0 && (
              <Text style={{
                fontFamily: "Sora", fontSize: 13, color: muted,
                textAlign: "center", paddingVertical: 40,
              }}>
                {exSearch ? "No exercises found" : "Type to search exercises"}
              </Text>
            )}
          </ScrollView>
        </View>
      </Modal>
    </SafeAreaView>
  );
}
