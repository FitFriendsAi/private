/**
 * "Move these sets to…" — re-files this exercise's sets under another
 * exercise. Mainly for fixing sets an older Hevy import put on the wrong lift
 * (dumbbell bench filed under the barbell bench). The server only ever
 * touches the signed-in user's own sets.
 */
import React, { useEffect, useMemo, useState } from "react";
import { View, Text, Pressable, Modal, TextInput, ScrollView, ActivityIndicator } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { X, Check } from "lucide-react-native";
import { apiRequest } from "@/lib/api";
import { C, inkA, paperA } from "@/lib/theme";

type Scope = "session" | "range" | "all";
type HistoryRow = { date: string; sets: number };
type ExerciseLite = { id: number; name: string; equipment?: string | null; primaryMuscle?: string };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function MoveSetsSheet({
  visible, onClose, exerciseId, exerciseName, source, history, initialDate, onMoved,
}: {
  visible: boolean;
  onClose: () => void;
  exerciseId: number;
  exerciseName: string;
  /** The current exercise's details, copied onto a target created from the sheet. */
  source?: { primaryMuscle?: string | null; category?: string | null; equipment?: string | null };
  history: HistoryRow[];
  /** Preselect one session (from a "Move…" tap on a session card). */
  initialDate?: string | null;
  onMoved?: (result: { moved: number; toExerciseId: number; toExerciseName: string }) => void;
}) {
  const qc = useQueryClient();
  const dates = useMemo(() => [...history].map(h => h.date).sort().reverse(), [history]);

  const [scope, setScope] = useState<Scope>("session");
  const [date, setDate] = useState<string | null>(null);
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [importedOnly, setImportedOnly] = useState(true);
  const [search, setSearch] = useState("");
  const [target, setTarget] = useState<ExerciseLite | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset each time the sheet opens.
  useEffect(() => {
    if (!visible) return;
    setScope("session");
    setDate(initialDate ?? dates[0] ?? null);
    setFromDate(""); setToDate("");
    setImportedOnly(!initialDate);
    setSearch(""); setTarget(null);
    setConfirming(false); setBusy(false); setError(null);
  }, [visible, initialDate]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { setConfirming(false); setError(null); }, [scope, date, fromDate, toDate, importedOnly, target]);

  const { data: exercises = [] } = useQuery<ExerciseLite[]>({
    queryKey: ["/api/exercises"],
    queryFn: () => apiRequest("GET", "/api/exercises"),
    enabled: visible,
  });

  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    const words = q.split(/\s+/).filter(Boolean);
    return exercises
      .filter(e => e.id !== exerciseId)
      .filter(e => words.every(w => e.name.toLowerCase().includes(w)))
      .slice(0, 40);
  }, [exercises, search, exerciseId]);

  const rangeValid =
    (fromDate === "" || DATE_RE.test(fromDate)) &&
    (toDate === "" || DATE_RE.test(toDate)) &&
    (fromDate !== "" || toDate !== "") &&
    !(fromDate && toDate && fromDate > toDate);

  // How many sets the scope covers (before the imported-only filter, which only the server knows).
  const inScope = useMemo(() => {
    const rows = history.filter(h => {
      if (scope === "all") return true;
      if (scope === "session") return h.date === date;
      if (!rangeValid) return false;
      return (!fromDate || h.date >= fromDate) && (!toDate || h.date <= toDate);
    });
    return { sessions: rows.length, sets: rows.reduce((n, r) => n + (r.sets ?? 0), 0) };
  }, [history, scope, date, fromDate, toDate, rangeValid]);

  // Offer to create the target when nothing has exactly the typed name.
  const typedName = search.trim().replace(/\s+/g, " ");
  const canCreate = typedName.length >= 3 && !exercises.some(e => e.name.trim().toLowerCase() === typedName.toLowerCase());

  async function createTarget() {
    if (!canCreate || creating) return;
    setCreating(true); setError(null);
    try {
      const created = await apiRequest<ExerciseLite>("POST", "/api/exercises", {
        name: typedName,
        primaryMuscle: source?.primaryMuscle || "Other",
        secondaryMuscles: [],
        category: source?.category || "compound",
        equipment: source?.equipment || "other",
      });
      await qc.invalidateQueries({ queryKey: ["/api/exercises"] });
      setTarget(created);
    } catch (err: any) {
      setError(err?.message ?? "Couldn't create that exercise.");
    } finally {
      setCreating(false);
    }
  }

  const ready = !!target && inScope.sets > 0 && (scope !== "session" || !!date) && (scope !== "range" || rangeValid);

  async function submit() {
    if (!ready || !target) return;
    if (!confirming) { setConfirming(true); return; }
    setBusy(true); setError(null);
    try {
      const body =
        scope === "all" ? { toExerciseId: target.id, scope: "all", importedOnly } :
        scope === "session" ? { toExerciseId: target.id, scope: "range", fromDate: date, toDate: date, importedOnly } :
        { toExerciseId: target.id, scope: "range", fromDate: fromDate || undefined, toDate: toDate || undefined, importedOnly };
      const res = await apiRequest<{ moved: number; toExerciseId: number; toExerciseName: string }>(
        "POST", `/api/exercises/${exerciseId}/move-sets`, body,
      );
      await Promise.all([
        qc.invalidateQueries({ queryKey: [`/api/exercises/${exerciseId}/history`] }),
        qc.invalidateQueries({ queryKey: [`/api/exercises/${target.id}/history`] }),
        qc.invalidateQueries({ queryKey: ["/api/exercises/history"] }),
        qc.invalidateQueries({ queryKey: ["/api/exercises/logged-ids"] }),
        qc.invalidateQueries({ queryKey: ["/api/workouts"] }),
      ]);
      onMoved?.(res);
      onClose();
    } catch (err: any) {
      setError(err?.message ?? "Couldn't move the sets.");
      setConfirming(false);
    } finally {
      setBusy(false);
    }
  }

  const chip = (active: boolean) => ({
    paddingHorizontal: 12, paddingVertical: 7, borderRadius: 18,
    backgroundColor: active ? C.text : C.bg, borderWidth: 1, borderColor: active ? C.text : C.line,
  });
  const chipText = (active: boolean) => ({ fontFamily: "Sora-Medium", fontSize: 12, color: active ? C.bg : C.text2 });
  const label = { fontFamily: "Sora-SemiBold", fontSize: 12, color: C.muted, marginTop: 16, marginBottom: 8 } as const;
  const input = {
    flex: 1, borderWidth: 1, borderColor: C.line, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10,
    fontFamily: "Sora", fontSize: 14, color: C.text, backgroundColor: C.bg,
  } as const;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" }}>
        <Pressable onPress={() => {}} style={{
          backgroundColor: C.card, borderTopLeftRadius: 28, borderTopRightRadius: 28,
          paddingHorizontal: 20, paddingTop: 20, paddingBottom: 32, maxHeight: "90%",
        }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Text style={{ fontSize: 20, fontFamily: "Sora-Bold", color: C.text }}>Move these sets to…</Text>
            <Pressable onPress={onClose} hitSlop={8} accessibilityLabel="Close"><X size={20} color={C.muted} /></Pressable>
          </View>
          <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, marginTop: 4 }}>
            Logged under {exerciseName} by mistake? Move them to the right exercise. Only your own sets change.
          </Text>

          <ScrollView style={{ marginTop: 4 }} keyboardShouldPersistTaps="handled">
            {/* Which sets */}
            <Text style={label}>Which sets</Text>
            <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
              {([["session", "One session"], ["range", "Date range"], ["all", "All sets"]] as [Scope, string][]).map(([k, l]) => (
                <Pressable key={k} onPress={() => setScope(k)} style={chip(scope === k)}>
                  <Text style={chipText(scope === k)}>{l}</Text>
                </Pressable>
              ))}
            </View>

            {scope === "session" && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 10 }} contentContainerStyle={{ gap: 6 }}>
                {dates.map(d => (
                  <Pressable key={d} onPress={() => setDate(d)} style={chip(d === date)}>
                    <Text style={chipText(d === date)}>{d}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            )}

            {scope === "range" && (
              <View style={{ flexDirection: "row", gap: 8, marginTop: 10, alignItems: "center" }}>
                <TextInput value={fromDate} onChangeText={setFromDate} placeholder="From YYYY-MM-DD" placeholderTextColor={C.muted}
                  autoCapitalize="none" autoCorrect={false} style={input} />
                <Text style={{ color: C.muted }}>–</Text>
                <TextInput value={toDate} onChangeText={setToDate} placeholder="To YYYY-MM-DD" placeholderTextColor={C.muted}
                  autoCapitalize="none" autoCorrect={false} style={input} />
              </View>
            )}

            <Pressable onPress={() => setImportedOnly(v => !v)}
              style={{ flexDirection: "row", alignItems: "center", gap: 10, marginTop: 12 }}
              accessibilityRole="checkbox" accessibilityState={{ checked: importedOnly }}>
              <View style={{
                width: 20, height: 20, borderRadius: 6, borderWidth: 1.5,
                borderColor: importedOnly ? C.text : C.faint, backgroundColor: importedOnly ? C.text : "transparent",
                alignItems: "center", justifyContent: "center",
              }}>
                {importedOnly && <Check size={13} color={C.bg} strokeWidth={3} />}
              </View>
              <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.text2, flex: 1 }}>
                Only imported sessions (skip workouts you tracked live in Balunce)
              </Text>
            </Pressable>

            {/* Target */}
            <Text style={label}>Move to</Text>
            {target ? (
              <Pressable onPress={() => setTarget(null)} style={{
                flexDirection: "row", alignItems: "center", justifyContent: "space-between",
                borderWidth: 1, borderColor: C.text, borderRadius: 12, padding: 12, backgroundColor: C.bg,
              }}>
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text }}>{target.name}</Text>
                <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted }}>Change</Text>
              </Pressable>
            ) : (
              <>
                <TextInput value={search} onChangeText={setSearch} placeholder="Search exercises (e.g. dumbbell bench)"
                  placeholderTextColor={C.muted} autoCapitalize="none" autoCorrect={false} style={[input, { flex: 0 }]} />
                <View style={{ marginTop: 8 }}>
                  {canCreate && (
                    <Pressable onPress={createTarget} disabled={creating} style={({ pressed }) => ({
                      paddingVertical: 10, paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: C.line,
                      opacity: pressed || creating ? 0.5 : 1,
                    })}>
                      <Text style={{ fontFamily: "Sora-Medium", fontSize: 14, color: C.text }}>
                        {creating ? "Creating…" : `+ Create "${typedName}"`}
                      </Text>
                      <Text style={{ fontFamily: "Sora", fontSize: 11, color: C.muted }}>New exercise of your own</Text>
                    </Pressable>
                  )}
                  {matches.length === 0 && !canCreate ? (
                    <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, paddingVertical: 8 }}>No exercises match.</Text>
                  ) : matches.map(e => (
                    <Pressable key={e.id} onPress={() => setTarget(e)} style={({ pressed }) => ({
                      paddingVertical: 10, paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: C.line,
                      opacity: pressed ? 0.5 : 1,
                    })}>
                      <Text style={{ fontFamily: "Sora-Medium", fontSize: 14, color: C.text }}>{e.name}</Text>
                      {!!e.primaryMuscle && (
                        <Text style={{ fontFamily: "Sora", fontSize: 11, color: C.muted }}>
                          {e.primaryMuscle}{e.equipment ? ` · ${e.equipment.replace(/_/g, " ")}` : ""}
                        </Text>
                      )}
                    </Pressable>
                  ))}
                </View>
              </>
            )}
          </ScrollView>

          {/* Summary + action */}
          <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, marginTop: 14 }}>
            {inScope.sets === 0
              ? "No sets in that selection."
              : `${importedOnly ? "Up to " : ""}${inScope.sets} set${inScope.sets === 1 ? "" : "s"} from ${inScope.sessions} session${inScope.sessions === 1 ? "" : "s"}`
                + (target ? ` will move to ${target.name}.` : ".")}
          </Text>
          {!!error && <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.danger, marginTop: 6 }}>{error}</Text>}
          <Pressable onPress={submit} disabled={!ready || busy} style={{
            marginTop: 12, borderRadius: 14, paddingVertical: 14, alignItems: "center",
            backgroundColor: ready ? (confirming ? C.danger : C.text) : inkA(0.12),
          }}>
            {busy ? <ActivityIndicator color={C.bg} /> : (
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: ready ? paperA(1) : C.muted }}>
                {confirming ? "Tap again to move them" : "Move sets"}
              </Text>
            )}
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
