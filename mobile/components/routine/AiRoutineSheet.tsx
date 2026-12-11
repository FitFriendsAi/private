/**
 * AI Routine Generator: goal, days per week, session length, focus muscles and
 * the exact equipment available. Choices are remembered for next time.
 */
import { useEffect, useMemo, useState } from "react";
import { View, Text, Pressable, Modal, ScrollView, TextInput, ActivityIndicator, Switch, Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Sparkles, X, Check, Search, ChevronRight, Dumbbell } from "lucide-react-native";
import { apiRequest } from "@/lib/api";
import { C, inkA } from "@/lib/theme";
import {
  EQUIPMENT_GROUPS, EQUIPMENT_PRESETS, ALL_EQUIPMENT, FOCUS_MUSCLES, SESSION_LENGTHS,
} from "@shared/routine-options";

const PREFS_KEY = "ai_routine_prefs_v2";
const GOALS = ["Build Muscle", "Lose Fat", "Strength", "Full Body", "Upper Body", "Lower Body", "Cardio"];

interface Prefs { goal: string; days: number; length: string; muscles: string[]; equipment: string[]; makeActive: boolean }
const DEFAULTS: Prefs = { goal: "Build Muscle", days: 3, length: "45-60", muscles: [], equipment: ALL_EQUIPMENT.map(i => i.id), makeActive: true };

function presetName(sel: Set<string>): string | null {
  for (const p of EQUIPMENT_PRESETS) if (p.items.length === sel.size && p.items.every(i => sel.has(i))) return p.label;
  return null;
}

export function AiRoutineSheet({ visible, onClose, onGenerated, hasActiveRoutine }: {
  visible: boolean;
  onClose: () => void;
  onGenerated: (data: any) => void;
  hasActiveRoutine: boolean;
}) {
  const insets = useSafeAreaInsets();
  const [p, setP] = useState<Prefs>(DEFAULTS);
  const [notes, setNotes] = useState("");
  const [equipOpen, setEquipOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    AsyncStorage.getItem(PREFS_KEY).then(raw => {
      if (!raw) return;
      try { setP({ ...DEFAULTS, ...JSON.parse(raw) }); } catch { /* keep defaults */ }
    });
  }, []);
  const update = (patch: Partial<Prefs> | ((prev: Prefs) => Partial<Prefs>)) => setP(prev => {
    const next = { ...prev, ...(typeof patch === "function" ? patch(prev) : patch) };
    AsyncStorage.setItem(PREFS_KEY, JSON.stringify(next));
    return next;
  });

  const equipSet = useMemo(() => new Set(p.equipment), [p.equipment]);
  const equipSummary = presetName(equipSet) ?? `${p.equipment.length} item${p.equipment.length === 1 ? "" : "s"} selected`;

  const generate = async () => {
    const len = SESSION_LENGTHS.find(l => l.id === p.length) ?? SESSION_LENGTHS[2];
    setBusy(true); setErr(null);
    try {
      const data = await apiRequest<any>("POST", "/api/routines/generate-ai", {
        goal: p.goal, daysPerWeek: p.days, sessionMinutes: { min: len.min, max: len.max },
        focusMuscles: p.muscles, equipmentItems: p.equipment, makeActive: p.days > 1 && p.makeActive,
        notes: notes.trim() || undefined,
      });
      setNotes("");
      onGenerated(data);
    } catch (e: any) {
      setErr(e?.message ?? "Couldn't make the routine. Please try again.");
    } finally { setBusy(false); }
  };

  const label = (t: string, extra?: string) => (
    <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: C.text2, letterSpacing: 0.6, marginBottom: 10, marginTop: 20 }}>
      {t}{extra ? <Text style={{ fontFamily: "Sora", color: C.faint, letterSpacing: 0 }}>{`  ${extra}`}</Text> : null}
    </Text>
  );
  const chip = (text: string, on: boolean, onPress: () => void, key?: string) => (
    <Pressable key={key ?? text} onPress={onPress} disabled={busy}
      style={({ pressed }) => ({ borderRadius: 20, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: on ? C.text : C.card,
        borderWidth: 1.5, borderColor: on ? C.text : C.line, opacity: pressed ? 0.8 : 1 })}>
      <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: on ? C.bg : C.text }}>{text}</Text>
    </Pressable>
  );

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={() => !busy && onClose()}>
      <Pressable onPress={() => !busy && onClose()} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.65)" }} />
      <View style={{ maxHeight: "92%", backgroundColor: C.bg, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderWidth: 1, borderColor: C.line }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 20, paddingTop: 20 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Sparkles size={18} color={C.text} />
            <Text style={{ fontFamily: "Sora-Bold", fontSize: 20, color: C.text }}>AI Routine Generator</Text>
          </View>
          {!busy && <Pressable onPress={onClose} hitSlop={8} accessibilityLabel="Close"><X size={22} color={C.muted} /></Pressable>}
        </View>

        <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 16 }} keyboardShouldPersistTaps="handled">
          <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.muted, marginTop: 6 }}>
            Tell the coach what you want and what you have. It builds the workouts and saves them for you.
          </Text>

          {label("TRAINING GOAL")}
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {GOALS.map(g => chip(g, p.goal === g, () => update({ goal: g })))}
          </View>

          {label("DAYS PER WEEK")}
          <View style={{ flexDirection: "row", gap: 6 }}>
            {[1, 2, 3, 4, 5, 6, 7].map(n => (
              <Pressable key={n} onPress={() => update({ days: n })} disabled={busy} accessibilityLabel={`${n} days a week`}
                style={({ pressed }) => ({ flex: 1, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center",
                  backgroundColor: p.days === n ? C.text : C.card, borderWidth: 1.5, borderColor: p.days === n ? C.text : C.line, opacity: pressed ? 0.8 : 1 })}>
                <Text style={{ fontFamily: "Sora-Bold", fontSize: 15, color: p.days === n ? C.bg : C.text }}>{n}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={{ fontFamily: "Sora", fontSize: 11, color: C.muted, marginTop: 6 }}>
            {p.days === 1 ? "One workout." : `A ${p.days}-day split: a different workout for each training day.`}
          </Text>

          {label("SESSION LENGTH", "not counting warm-up")}
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {SESSION_LENGTHS.map(l => chip(l.label, p.length === l.id, () => update({ length: l.id }), l.id))}
          </View>

          {label("FOCUS MUSCLES", p.muscles.length ? `${p.muscles.length} picked` : "none = balanced")}
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {FOCUS_MUSCLES.map(m => chip(m, p.muscles.includes(m),
              () => update(prev => ({ muscles: prev.muscles.includes(m) ? prev.muscles.filter(x => x !== m) : [...prev.muscles, m] }))))}
          </View>

          {label("EQUIPMENT")}
          <Pressable onPress={() => setEquipOpen(true)} disabled={busy}
            style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 14, padding: 14,
              backgroundColor: C.card, borderWidth: 1, borderColor: C.line, opacity: pressed ? 0.8 : 1 })}>
            <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: inkA(0.07), alignItems: "center", justifyContent: "center" }}>
              <Dumbbell size={17} color={C.text} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text }}>{equipSummary}</Text>
              <Text style={{ fontFamily: "Sora", fontSize: 11, color: C.muted, marginTop: 2 }}>Pick the exact machines and weights you have</Text>
            </View>
            <ChevronRight size={18} color={C.muted} />
          </Pressable>

          {p.days > 1 && (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginTop: 20, borderRadius: 14, padding: 14, backgroundColor: C.card, borderWidth: 1, borderColor: C.line }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text }}>Make it my weekly routine</Text>
                <Text style={{ fontFamily: "Sora", fontSize: 11, color: C.muted, marginTop: 2, lineHeight: 16 }}>
                  {hasActiveRoutine ? "Replaces your current routine as Next up." : "Shows each day as Next up on the Workouts tab."}
                </Text>
              </View>
              <Switch value={p.makeActive} onValueChange={v => update({ makeActive: v })} disabled={busy}
                trackColor={{ true: C.text, false: inkA(0.2) }} thumbColor={Platform.OS === "android" ? C.bg : undefined}
                {...(Platform.OS === "web" ? { activeThumbColor: C.bg } as any : {})} />
            </View>
          )}

          {label("NOTES", "optional")}
          <TextInput value={notes} onChangeText={setNotes} editable={!busy} multiline
            placeholder="e.g. bad left shoulder, no overhead pressing" placeholderTextColor={C.faint}
            style={{ backgroundColor: C.card, borderRadius: 14, padding: 13, fontFamily: "Sora", fontSize: 13, color: C.text,
              borderWidth: 1, borderColor: C.line, minHeight: 52, textAlignVertical: "top", outlineStyle: "none" } as any} />
        </ScrollView>

        <View style={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 20 + insets.bottom }}>
          {err && <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.danger, marginBottom: 8 }}>{err}</Text>}
          <Pressable onPress={generate} disabled={busy}
            style={({ pressed }) => ({ backgroundColor: C.text, borderRadius: 16, paddingVertical: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, opacity: pressed || busy ? 0.75 : 1 })}>
            {busy ? <ActivityIndicator size="small" color={C.bg} /> : <Sparkles size={18} color={C.bg} />}
            <Text style={{ fontFamily: "Sora-Bold", fontSize: 16, color: C.bg }}>
              {busy ? (p.days > 1 ? `Building your ${p.days}-day plan…` : "Building your routine…") : p.days > 1 ? `Generate ${p.days}-day plan` : "Generate routine"}
            </Text>
          </Pressable>
        </View>
      </View>

      <EquipmentPicker visible={equipOpen} selected={p.equipment}
        onDone={(ids) => { update({ equipment: ids }); setEquipOpen(false); }} onCancel={() => setEquipOpen(false)} />
    </Modal>
  );
}

// ── Equipment picker: presets, search, groups with select all ───────────────

function EquipmentPicker({ visible, selected, onDone, onCancel }: {
  visible: boolean; selected: string[]; onDone: (ids: string[]) => void; onCancel: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [sel, setSel] = useState<Set<string>>(new Set(selected));
  const [q, setQ] = useState("");
  useEffect(() => { if (visible) { setSel(new Set(selected)); setQ(""); } }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (id: string) => setSel(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const setMany = (ids: string[], on: boolean) => setSel(prev => { const n = new Set(prev); ids.forEach(i => on ? n.add(i) : n.delete(i)); return n; });
  const query = q.trim().toLowerCase();
  const groups = EQUIPMENT_GROUPS
    .map(g => ({ ...g, items: query ? g.items.filter(i => i.label.toLowerCase().includes(query)) : g.items }))
    .filter(g => g.items.length);
  const active = presetName(sel);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onCancel}>
      <View style={{ flex: 1, backgroundColor: C.bg, paddingTop: insets.top + 8, paddingBottom: insets.bottom }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 12 }}>
          <Pressable onPress={onCancel} accessibilityLabel="Cancel" style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: C.card, alignItems: "center", justifyContent: "center" }}>
            <X size={18} color={C.text} />
          </Pressable>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text, letterSpacing: 0.6 }}>EQUIPMENT ({sel.size})</Text>
          <Pressable onPress={() => onDone(ALL_EQUIPMENT.map(i => i.id).filter(id => sel.has(id)))} accessibilityLabel="Done"
            style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: C.text, alignItems: "center", justifyContent: "center" }}>
            <Check size={18} color={C.bg} />
          </Pressable>
        </View>

        <View style={{ marginHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: C.card, borderRadius: 14, paddingHorizontal: 14 }}>
          <Search size={16} color={C.muted} />
          <TextInput value={q} onChangeText={setQ} placeholder="Search for equipment" placeholderTextColor={C.muted}
            style={{ flex: 1, paddingVertical: 12, fontFamily: "Sora", fontSize: 14, color: C.text, outlineStyle: "none" } as any} />
        </View>

        <View style={{ flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 16, gap: 8, marginTop: 12 }}>
          {EQUIPMENT_PRESETS.map(pr => {
            const on = active === pr.label;
            return (
              <Pressable key={pr.id} onPress={() => setSel(new Set(pr.items))}
                style={({ pressed }) => ({ borderRadius: 20, paddingHorizontal: 14, paddingVertical: 9, backgroundColor: on ? C.text : C.card, opacity: pressed ? 0.8 : 1 })}>
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: on ? C.bg : C.text }}>{pr.label}</Text>
              </Pressable>
            );
          })}
        </View>

        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40, gap: 14 }} keyboardShouldPersistTaps="handled">
          {groups.map(g => {
            const allOn = g.items.every(i => sel.has(i.id));
            return (
              <View key={g.id} style={{ backgroundColor: C.card, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 6 }}>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 10 }}>
                  <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text }}>{g.label}</Text>
                  <Pressable onPress={() => setMany(g.items.map(i => i.id), !allOn)} hitSlop={8}>
                    <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text2 }}>{allOn ? "Deselect all" : "Select all"}</Text>
                  </Pressable>
                </View>
                {g.items.map((i, k) => (
                  <Pressable key={i.id} onPress={() => toggle(i.id)} accessibilityRole="checkbox" accessibilityState={{ checked: sel.has(i.id) }}
                    style={{ flexDirection: "row", alignItems: "center", paddingVertical: 12, borderTopWidth: 1, borderTopColor: k ? inkA(0.06) : inkA(0.08) }}>
                    <Text style={{ flex: 1, fontFamily: "Sora-Medium", fontSize: 14, color: C.text }}>{i.label}</Text>
                    <View style={{ width: 24, height: 24, borderRadius: 7, borderWidth: 1.5, borderColor: sel.has(i.id) ? C.text : inkA(0.25),
                      backgroundColor: sel.has(i.id) ? C.text : "transparent", alignItems: "center", justifyContent: "center" }}>
                      {sel.has(i.id) && <Check size={15} color={C.bg} strokeWidth={3} />}
                    </View>
                  </Pressable>
                ))}
              </View>
            );
          })}
          {!groups.length && <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.muted, textAlign: "center", marginTop: 30 }}>No equipment matches "{q}"</Text>}
          <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, textAlign: "center" }}>Bodyweight exercises are always included.</Text>
        </ScrollView>
      </View>
    </Modal>
  );
}
