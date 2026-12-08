/**
 * Active workout session screen
 * Route: /workout/:workoutId?templateId=:templateId
 *
 * Features:
 *  - Elapsed timer
 *  - Open exercise shows record banner, last time / 30-day best, and set rows
 *  - Exercises can be linked into supersets, worked round by round
 *  - Rest timer bar (auto-starts after completing a set or round)
 *  - Add / remove / replace sets and exercises
 *  - Finish → saves sets, patches workout with duration
 */

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  View, Text, ScrollView, Pressable, TextInput, Modal,
  ActivityIndicator, KeyboardAvoidingView, Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api";
import { useTheme } from "@/hooks/use-theme";
import { useHealth } from "@/hooks/use-health";
import { gramsToLbs, lbsToGrams } from "@/lib/utils";
import { suggestNextWeight } from "@shared/training";
import { CelebrationModal } from "@/components/CelebrationModal";
import { ArrowLeft, Check, Plus, X, Search, Link2 } from "lucide-react-native";
import { C, inkA } from "@/lib/theme";
import {
  blocksOf, flatten, groupName, loadLinks, saveLinks, lastSession, exerciseStats,
  isLogged, type ActiveEx, type Exercise, type FieldSource, type Session, type SetEntry, type SetActions,
} from "@/components/workout/model";
import { ExerciseView } from "@/components/workout/ExerciseView";
import { SupersetView } from "@/components/workout/SupersetView";
import { RestBar, fmtRest } from "@/components/workout/RestBar";
import { loadDrafts, saveDraft, removeDraft, resumedElapsed } from "@/components/workout/draft";

// ── Helpers ───────────────────────────────────────────────────────
function fmtElapsed(secs: number): string {
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (h > 0) return `${h}:${pad(m)}:${pad(s)}`;
  return `${pad(m)}:${pad(s)}`;
}
function pad(n: number) { return String(n).padStart(2, "0"); }
// ── Screen ────────────────────────────────────────────────────────
export default function WorkoutSessionScreen() {
  const params = useLocalSearchParams<{ workoutId: string; templateId?: string; restSeconds?: string }>();
  const workoutId  = params.workoutId;
  const templateId = params.templateId;
  const router = useRouter();
  const { palette } = useTheme();
  const { card, cardBorder: border, text, muted, accent, accentText, bg } = palette;
  const qc = useQueryClient();
  const health = useHealth();

  const [draft] = useState(() => loadDrafts().find(d => d.workoutId === workoutId));
  const closed = useRef(false);   // finished or discarded: stop keeping a draft

  const [exercises,    setExercises]    = useState<ActiveEx[]>(() => draft?.exercises ?? []);
  const [elapsed,      setElapsed]      = useState(() => (draft ? resumedElapsed(draft) : 0));
  const [restSecs,     setRestSecs]     = useState<number | null>(null);
  const [restDefault,  setRestDefault]  = useState(() => draft?.restDefault ?? (Number(params.restSeconds) || 90));
  const [restTotal,    setRestTotal]    = useState(90);
  const [restPaused,   setRestPaused]   = useState(false);
  const [openUid,      setOpenUid]      = useState<string | null>(null);
  const uidCounter = useRef(Math.max(0, ...(draft?.exercises ?? []).map(a => Number(a.uid.slice(2)))));
  const populated  = useRef(!!draft);
  const newUid = () => `ex${++uidCounter.current}`;
  const [showAddEx,    setShowAddEx]    = useState(false);
  const [exSearch,     setExSearch]     = useState("");
  const [saving,       setSaving]       = useState(false);
  const [histories,    setHistories]    = useState<Record<number, Session[]>>({});
  const [confirm,      setConfirm]      = useState<{ title: string; body: string; ok: string; danger?: boolean; onOk?: () => void; onDiscard?: () => void } | null>(null);
  const [targetRepsByExerciseId, setTargetRepsByExerciseId] = useState<Record<number, string>>(() => draft?.targetReps ?? {});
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

  const loadHistory = useCallback((exerciseId: number) => {
    apiRequest<Session[]>("GET", `/api/exercises/${exerciseId}/history`)
      .then(hist => {
        if (hist?.length) setHistories(prev => ({ ...prev, [exerciseId]: hist }));
      })
      .catch(() => {});   // No previous data — that's fine
  }, []);

  // The most recent session per exercise (history arrives oldest first)
  const prevPerf = useMemo(() => {
    const out: Record<number, { date: string; sets: Session["setsData"] }> = {};
    for (const [id, hist] of Object.entries(histories)) {
      const last = lastSession(hist);
      if (last) out[Number(id)] = { date: last.date, sets: last.setsData };
    }
    return out;
  }, [histories]);

  useEffect(() => {
    draft?.exercises.forEach(ae => loadHistory(ae.exercise.id));
  }, [draft, loadHistory]);

  useEffect(() => {
    if (closed.current || !workoutId) return;
    saveDraft({ workoutId, templateId, exercises, targetReps: targetRepsByExerciseId, restDefault, elapsed });
  }, [workoutId, templateId, exercises, targetRepsByExerciseId, restDefault, elapsed]);

  // Populate exercises from template on load
  useEffect(() => {
    if (!template?.exercises?.length || populated.current) return;
    populated.current = true;
    const initial: ActiveEx[] = template.exercises
      .sort((a: any, b: any) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0))
      .map((te: any) => ({
        uid: newUid(),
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
            repsSource: te.targetReps ? "prev" : "empty",
            weightSource: "empty",
          })
        ),
      }));
    const links = loadLinks(templateId);
    initial.forEach((ae, i) => {
      const after = initial[i + 1];
      ae.linkNext = !!after && links.some(([a, b]) => a === ae.exercise.id && b === after.exercise.id);
    });
    setExercises(initial);
    setOpenUid(initial[0]?.uid ?? null);
    setTargetRepsByExerciseId(
      Object.fromEntries(
        template.exercises.map((te: any) => [te.exerciseId, te.targetReps ?? "8-12"])
      )
    );

    initial.forEach(ae => loadHistory(ae.exercise.id));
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
    if (restPaused) return;
    const id = setTimeout(() => setRestSecs(s => s !== null ? s - 1 : null), 1000);
    return () => clearTimeout(id);
  }, [restSecs, restPaused]);

  const startRest = (secs = restDefault) => { setRestSecs(secs); setRestTotal(secs); setRestPaused(false); };

  // ── Set actions ──
  const editEx = (uid: string, fn: (ae: ActiveEx) => ActiveEx) =>
    setExercises(prev => prev.map(ae => (ae.uid === uid ? fn(ae) : ae)));

  const setActions: SetActions = {
    toggle: (uid, si) => {
      const wasDone = exercises.find(a => a.uid === uid)?.sets[si]?.done;
      editEx(uid, ae => ({ ...ae, sets: ae.sets.map((s, j) => (j === si ? { ...s, done: !s.done } : s)) }));
      if (!wasDone) startRest();
    },
    update: (uid, si, field, val) =>
      editEx(uid, ae => ({
        ...ae,
        sets: ae.sets.map((s, j) =>
          j !== si ? s : { ...s, [field]: val, [field === "reps" ? "repsSource" : "weightSource"]: "user" }
        ),
      })),
    removeSet: (uid, si) =>
      editEx(uid, ae => (ae.sets.length <= 1 ? ae : { ...ae, sets: ae.sets.filter((_, j) => j !== si) })),
  };

  const withExtraSet = (ae: ActiveEx): ActiveEx => {
    const last = ae.sets[ae.sets.length - 1];
    return {
      ...ae,
      sets: [...ae.sets, {
        reps: last?.reps ?? "", weight: last?.weight ?? "", done: false,
        repsSource: last?.reps ? "prev" : "empty",
        weightSource: last?.weight ? "prev" : "empty",
      }],
    };
  };

  const addSets = (uids: string[]) =>
    setExercises(prev => prev.map(ae => (uids.includes(ae.uid) ? withExtraSet(ae) : ae)));

  // Drop the last set (or, for a superset, the last round)
  const removeLastSets = (uids: string[]) =>
    setExercises(prev => {
      const longest = Math.max(...prev.filter(a => uids.includes(a.uid)).map(a => a.sets.length));
      if (longest <= 1) return prev;
      return prev.map(ae =>
        uids.includes(ae.uid) && ae.sets.length === longest ? { ...ae, sets: ae.sets.slice(0, -1) } : ae
      );
    });

  const setRoundDone = (uids: string[], round: number, done: boolean) => {
    setExercises(prev => prev.map(ae =>
      uids.includes(ae.uid)
        ? { ...ae, sets: ae.sets.map((s, j) => (j === round ? { ...s, done } : s)) }
        : ae
    ));
    if (done) startRest();
  };

  const removeExercise = (uid: string) => {
    setExercises(prev => flatten(blocksOf(prev).map(b => b.filter(a => a.uid !== uid)).filter(b => b.length > 0)));
  };

  const moveBlock = (bi: number, dir: -1 | 1) => {
    setExercises(prev => {
      const blocks = blocksOf(prev);
      const j = bi + dir;
      if (j < 0 || j >= blocks.length) return prev;
      [blocks[bi], blocks[j]] = [blocks[j], blocks[bi]];
      return flatten(blocks);
    });
  };

  const applyLinks = (blocks: ActiveEx[][]) => {
    const next = flatten(blocks);
    setExercises(next);
    saveLinks(templateId, next);
  };

  const linkWithNext = (bi: number) => {
    const blocks = blocksOf(exercises);
    blocks.splice(bi, 2, [...blocks[bi], ...blocks[bi + 1]]);
    setOpenUid(blocks[bi][0].uid);
    applyLinks(blocks);
  };

  const unlink = (bi: number) => {
    const blocks = blocksOf(exercises);
    setOpenUid(blocks[bi][0].uid);
    blocks.splice(bi, 1, ...blocks[bi].map(a => [a]));
    applyLinks(blocks);
  };

  const openReplaceExercise = (uid: string) => {
    setReplacingIndex(exercises.findIndex(a => a.uid === uid));
    setShowAddEx(true);
  };

  const addExercise = (ex: Exercise) => {
    const empty = (): SetEntry => ({ reps: "", weight: "", done: false, repsSource: "empty" as FieldSource, weightSource: "empty" as FieldSource });
    if (replacingIndex !== null) {
      setExercises(prev => prev.map((ae, i) => i !== replacingIndex ? ae : {
        uid: ae.uid,
        linkNext: ae.linkNext,
        exercise: ex,
        templateExerciseId: undefined,
        sets: ae.sets.map(empty),
      }));
    } else {
      const uid = newUid();
      setExercises(prev => [...flatten(blocksOf(prev)), { uid, exercise: ex, sets: [empty(), empty(), empty()] }]);
      setOpenUid(uid);
    }
    loadHistory(ex.id);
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
          if (!isLogged(s)) continue;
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
      closed.current = true;
      removeDraft(workoutId);
      // Write workout to Apple Health silently
      if (health.authorized && durationMinutes > 0) {
        const startDate = new Date(Date.now() - elapsed * 1000).toISOString();
        health.writeWorkout({ startDate, durationMinutes });
      }
      qc.invalidateQueries({ queryKey: ["/api/workouts"] });

      // Same record rule as the on-screen banner
      const prLines: string[] = [];
      for (const { exercise, sets } of exercises) {
        const { prIndex } = exerciseStats(histories[exercise.id], sets);
        if (prIndex !== null) {
          prLines.push(`🎉 New PR: ${exercise.name} — ${sets[prIndex].weight} × ${sets[prIndex].reps}`);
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
      setConfirm({ title: "Couldn't save workout", body: e?.message ?? "Check your connection and try again.", ok: "OK" });
    } finally {
      setSaving(false);
    }
  }, [exercises, histories, elapsed, workoutId, qc, router, syncRoutineToTemplate]);

  const dismissCelebration = useCallback(() => {
    setCelebration(null);
    router.replace("/(tabs)/workouts");
  }, [router]);

  const confirmFinish = () => {
    const saved = exercises.reduce((n, ae) => n + ae.sets.filter(isLogged).length, 0);
    const summary = `${fmtElapsed(elapsed)} · ${exercises.length} exercise${exercises.length !== 1 ? "s" : ""} · ${saved ? `${saved} set${saved !== 1 ? "s" : ""} will be saved` : "no sets ticked or typed, so none will be saved"}`;
    if (templateId && routineChanged) {
      setRoutinePrompt({ body: summary });
    } else {
      setConfirm({
        title: "Finish Workout?",
        body: summary,
        ok: "Finish",
        onOk: () => finishWorkout(false),
      });
    }
  };

  // Drops the kept sets and the history entry that Start created
  const discard = async () => {
    setSaving(true);
    try {
      // A finished workout (reached again with Back, say) is history, never delete it here
      const current = await apiRequest<any>("GET", `/api/workouts/${workoutId}`);
      if (!current.completedAt) await apiRequest("DELETE", `/api/workouts/${workoutId}`);
      closed.current = true;
      removeDraft(workoutId);
      qc.invalidateQueries({ queryKey: ["/api/workouts"] });
      router.replace("/(tabs)/workouts");
    } catch (e: any) {
      setConfirm({ title: "Couldn't discard workout", body: e?.message ?? "Check your connection and try again.", ok: "OK" });
    } finally {
      setSaving(false);
    }
  };

  const leave = () => {
    const kept = exercises.some(a => a.sets.some(isLogged));
    setConfirm({
      title: "Leave Workout?",
      body: kept ? "Your sets are kept for a day. Resume from Home." : "Nothing is ticked or typed yet.",
      ok: "Leave",
      onOk: () => router.replace(kept ? "/(tabs)" : "/(tabs)/workouts"),
      onDiscard: discard,
    });
  };

  // ── Render ──
  const blocks = blocksOf(exercises);
  const unfinished = (b: ActiveEx[]) => b.some(a => a.sets.some(s => !s.done));
  const openIndex = (() => {
    const chosen = blocks.findIndex(b => b.some(a => a.uid === openUid));
    if (chosen >= 0) return chosen;
    const first = blocks.findIndex(unfinished);
    return first >= 0 ? first : 0;
  })();
  const blockLetter = (bi: number) =>
    String.fromCharCode(65 + blocks.slice(0, bi).filter(b => b.length > 1).length);
  const nextAfter = (bi: number) => {
    const order = [...blocks.slice(bi + 1), ...blocks.slice(0, bi)];
    const b = order.find(unfinished);
    if (!b) return undefined;
    return {
      name: b.length > 1 ? `${groupName(b.length)}` : b[0].exercise.name,
      go: () => setOpenUid(b[0].uid),
    };
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: bg }} edges={["top"]}>
      {/* ── Top bar ── */}
      <View style={{
        flexDirection: "row", alignItems: "center",
        paddingHorizontal: 16, paddingVertical: 12,
        borderBottomWidth: 1, borderBottomColor: border,
      }}>
        <Pressable
          onPress={leave}
          accessibilityLabel="Leave workout"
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
          contentContainerStyle={{ padding: 16, paddingBottom: 48, width: "100%", maxWidth: 560, alignSelf: "center" }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {blocks.map((block, bi) => {
            const first = block[0];
            const uids = block.map(a => a.uid);
            const move = {
              up: bi > 0 ? () => moveBlock(bi, -1) : undefined,
              down: bi < blocks.length - 1 ? () => moveBlock(bi, 1) : undefined,
            };
            const after = blocks[bi + 1];
            return (
              <View key={first.uid}>
                {bi !== openIndex ? (
                  <CollapsedBlock block={block} number={bi + 1} onPress={() => setOpenUid(first.uid)} />
                ) : block.length > 1 ? (
                  <SupersetView
                    items={block}
                    letter={blockLetter(bi)}
                    histories={histories}
                    restLabel={fmtRest(restDefault)}
                    actions={setActions}
                    onRoundDone={(round, done) => setRoundDone(uids, round, done)}
                    onAddRound={() => addSets(uids)}
                    onRemoveRound={() => removeLastSets(uids)}
                    onMove={move}
                    onUnlink={() => unlink(bi)}
                    onReplace={openReplaceExercise}
                    onRemove={removeExercise}
                    next={nextAfter(bi)}
                  />
                ) : (
                  <ExerciseView
                    item={first}
                    history={histories[first.exercise.id]}
                    suggestion={dismissedSuggestions[first.exercise.id] ? undefined : suggestions[first.exercise.id]}
                    onDismissSuggestion={() => setDismissedSuggestions(prev => ({ ...prev, [first.exercise.id]: true }))}
                    actions={setActions}
                    onAddSet={() => addSets(uids)}
                    onRemoveLastSet={() => removeLastSets(uids)}
                    onMove={move}
                    onReplace={() => openReplaceExercise(first.uid)}
                    onRemove={() => removeExercise(first.uid)}
                    next={nextAfter(bi)}
                  />
                )}

                {after ? (
                  <Pressable
                    onPress={() => linkWithNext(bi)}
                    style={({ pressed }) => ({
                      alignSelf: "center", flexDirection: "row", alignItems: "center", gap: 6,
                      borderWidth: 1, borderColor: C.line, borderRadius: 16,
                      paddingHorizontal: 12, paddingVertical: 6, marginBottom: 8, opacity: pressed ? 0.6 : 1,
                    })}
                  >
                    <Link2 size={13} color={muted} />
                    <Text style={{ fontFamily: "Sora-Medium", fontSize: 11, color: muted }}>
                      {block.length > 1 || after.length > 1 ? "Add to superset" : "Link as superset"}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            );
          })}

          {/* Add Exercise */}
          <Pressable
            onPress={() => setShowAddEx(true)}
            style={({ pressed }) => ({
              borderWidth: 1.5, borderStyle: "dashed", borderColor: C.line, marginTop: 8,
              borderRadius: 18, padding: 16, alignItems: "center",
              flexDirection: "row", justifyContent: "center", gap: 8,
              opacity: pressed ? 0.7 : 1,
            })}
          >
            <Plus size={18} color={muted} />
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: muted }}>Add Exercise</Text>
          </Pressable>
        </ScrollView>

        {restSecs !== null && (
          <View style={{ width: "100%", maxWidth: 560, alignSelf: "center" }}>
            <RestBar
              secs={restSecs}
              total={restTotal}
              paused={restPaused}
              length={restDefault}
              onPause={() => setRestPaused(p => !p)}
              onAdjust={d => setRestSecs(s => Math.max(0, (s ?? 0) + d))}
              onLength={d => { setRestDefault(d); startRest(d); }}
              onClose={() => setRestSecs(null)}
            />
          </View>
        )}
      </KeyboardAvoidingView>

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
              {confirm?.onOk && <Pressable
                onPress={() => setConfirm(null)}
                style={({ pressed }) => ({
                  flex: 1, paddingVertical: 13, borderRadius: 14,
                  backgroundColor: C.card, borderWidth: 1, borderColor: C.line,
                  alignItems: "center", opacity: pressed ? 0.7 : 1,
                })}
              >
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text }}>Cancel</Text>
              </Pressable>}
              <Pressable
                onPress={() => { const fn = confirm?.onOk; setConfirm(null); fn?.(); }}
                style={({ pressed }) => ({
                  flex: 1, paddingVertical: 13, borderRadius: 14,
                  backgroundColor: confirm?.danger ? C.danger : C.text, alignItems: "center",
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.bg }}>{confirm?.ok}</Text>
              </Pressable>
            </View>
            {confirm?.onDiscard && (
              <Pressable
                onPress={() => { const fn = confirm?.onDiscard; setConfirm(null); fn?.(); }}
                style={({ pressed }) => ({ alignItems: "center", paddingTop: 16, opacity: pressed ? 0.6 : 1 })}
              >
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.danger }}>Discard workout</Text>
              </Pressable>
            )}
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

/** A closed exercise or superset; tap to open it. */
function CollapsedBlock({ block, number, onPress }: { block: ActiveEx[]; number: number; onPress: () => void }) {
  const total = Math.max(...block.map(a => a.sets.length));
  const done = Array.from({ length: total }, (_, i) => i).filter(i => block.every(a => !a.sets[i] || a.sets[i].done)).length;
  const noun = block.length > 1 ? "rounds" : "sets";
  const status = done === total ? "Done" : done > 0 ? `${done} of ${total} ${noun}` : `${total} ${noun}`;
  const muscle = block[0].exercise.primaryMuscle ?? "";
  const lead = block.length > 1 ? groupName(block.length) : muscle.charAt(0).toUpperCase() + muscle.slice(1);
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => ({
        backgroundColor: C.card, borderRadius: 20, padding: 16, marginBottom: 8, overflow: "hidden",
        flexDirection: "row", alignItems: "center", gap: 12, opacity: pressed ? 0.7 : 1,
      })}
    >
      <Text pointerEvents="none" style={{
        position: "absolute", right: 8, top: 2,
        fontFamily: "Sora-Bold", fontSize: 52, color: inkA(0.07), letterSpacing: -2,
      }}>
        {String(number).padStart(2, "0")}
      </Text>
      {done === total && (
        <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: C.text, alignItems: "center", justifyContent: "center" }}>
          <Check size={13} color={C.bg} strokeWidth={3} />
        </View>
      )}
      <View style={{ flex: 1, minWidth: 0, paddingRight: 44 }}>
        {block.map(a => (
          <Text key={a.uid} style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text }} numberOfLines={1}>
            {a.exercise.name}
          </Text>
        ))}
        <Text style={{ fontFamily: "Sora", fontSize: 11, color: C.muted, marginTop: 2 }}>
          {[lead, status].filter(Boolean).join(" · ")}
        </Text>
      </View>
    </Pressable>
  );
}
