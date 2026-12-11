// One place to set daily goals: calories, macros, water and creatine.
// Goals you set stay as they are; the coach can suggest changes for you to approve.
import { useEffect, useState } from "react";
import { View, Text, TextInput, Pressable, Modal, ScrollView, ActivityIndicator, Alert, KeyboardAvoidingView, Platform } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react-native";
import { apiRequest } from "@/lib/api";
import { C, inkA } from "@/lib/theme";

export type GoalField = "calories" | "proteinG" | "carbsG" | "fatG" | "water" | "creatineG";

type Targets = {
  calories: number; proteinG: number; carbsG: number; fatG: number; waterMl: number;
  creatineG?: number; isAuto?: boolean;
} | null;

const ML_PER_CUP = 236.6;

const FIELDS: { key: GoalField; label: string; unit: string; group: "food" | "other" }[] = [
  { key: "calories", label: "Calories", unit: "kcal", group: "food" },
  { key: "proteinG", label: "Protein", unit: "g", group: "food" },
  { key: "carbsG", label: "Carbs", unit: "g", group: "food" },
  { key: "fatG", label: "Fat", unit: "g", group: "food" },
  { key: "water", label: "Water", unit: "cups", group: "other" },
  { key: "creatineG", label: "Creatine", unit: "g", group: "other" },
];

const toForm = (t: Targets): Record<GoalField, string> => ({
  calories: t ? String(Math.round(t.calories)) : "",
  proteinG: t ? String(Math.round(t.proteinG)) : "",
  carbsG: t ? String(Math.round(t.carbsG)) : "",
  fatG: t ? String(Math.round(t.fatG)) : "",
  water: t ? String(Math.round((t.waterMl ?? 2500) / ML_PER_CUP)) : "",
  creatineG: String(t?.creatineG ?? 5),
});

export function DailyGoalsModal({ visible, onClose, focus }: { visible: boolean; onClose: () => void; focus?: GoalField }) {
  const qc = useQueryClient();
  const { data: targets } = useQuery<Targets>({
    queryKey: ["/api/targets"],
    queryFn: () => apiRequest("GET", "/api/targets"),
    enabled: visible,
  });
  const [form, setForm] = useState<Record<GoalField, string>>(toForm(null));
  const [saving, setSaving] = useState<"save" | "auto" | null>(null);

  // Fill the form once each time it opens (a background refetch mustn't wipe what's being typed)
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!visible) { setLoaded(false); return; }
    if (!loaded && targets !== undefined) { setForm(toForm(targets)); setLoaded(true); }
  }, [visible, targets, loaded]);

  const num = (k: GoalField) => {
    const v = parseFloat(form[k].replace(",", "."));
    return Number.isFinite(v) ? v : NaN;
  };
  const macroKcal = Math.round((num("proteinG") || 0) * 4 + (num("carbsG") || 0) * 4 + (num("fatG") || 0) * 9);
  const calories = num("calories");
  const macroGap = Number.isFinite(calories) && calories > 0 ? macroKcal - calories : 0;

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["/api/targets"] });
    qc.invalidateQueries({ queryKey: ["/api/coach/progress"] });
  };

  async function save() {
    const original = toForm(targets ?? null);
    const body: Record<string, number> = {};
    for (const f of FIELDS) {
      if (form[f.key] === original[f.key]) continue;
      const v = num(f.key);
      if (!Number.isFinite(v) || v < 0) { Alert.alert("Check your goals", `${f.label} needs to be a number.`); return; }
      if (f.key === "water") body.waterMl = Math.round(v * ML_PER_CUP);
      else body[f.key] = f.key === "creatineG" ? Math.round(v * 10) / 10 : Math.round(v);
    }
    if (body.calories !== undefined && body.calories < 800) { Alert.alert("Check your goals", "Calories should be at least 800."); return; }
    if (Object.keys(body).length === 0) { onClose(); return; }
    setSaving("save");
    try {
      const data = await apiRequest<Targets>("PATCH", "/api/targets", body, 30_000);
      qc.setQueryData(["/api/targets"], data);
      refresh();
      onClose();
    } catch (e: any) {
      Alert.alert("Couldn't save your goals", e?.message ?? "Please try again.");
    } finally { setSaving(null); }
  }

  async function useAutomatic() {
    setSaving("auto");
    try {
      const data = await apiRequest<Targets>("POST", "/api/targets/recalculate", undefined, 30_000);
      qc.setQueryData(["/api/targets"], data);
      refresh();
      setForm(toForm(data));
    } catch (e: any) {
      Alert.alert("Couldn't calculate targets", e?.message ?? "Please try again.");
    } finally { setSaving(null); }
  }

  const input = (f: typeof FIELDS[number]) => (
    <View key={f.key} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 10, borderTopWidth: 1, borderTopColor: C.line }}>
      <Text style={{ flex: 1, fontFamily: "Sora-Medium", fontSize: 15, color: C.text }}>{f.label}</Text>
      <TextInput
        value={form[f.key]}
        onChangeText={v => setForm(prev => ({ ...prev, [f.key]: v.replace(/[^0-9.,]/g, "") }))}
        keyboardType="decimal-pad"
        autoFocus={focus === f.key}
        selectTextOnFocus
        style={{
          width: 96, textAlign: "right", backgroundColor: inkA(0.05), borderRadius: 10,
          paddingHorizontal: 12, paddingVertical: 9, fontFamily: "Sora-SemiBold", fontSize: 16, color: C.text,
          outlineStyle: "none",
        } as any}
      />
      <Text style={{ width: 44, marginLeft: 8, fontFamily: "Sora", fontSize: 13, color: C.muted }}>{f.unit}</Text>
    </View>
  );

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.35)" }} />
        <View style={{ backgroundColor: C.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 32, maxHeight: "90%" }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
            <Text style={{ fontFamily: "Sora-Bold", fontSize: 20, color: C.text }}>Daily goals</Text>
            <Pressable onPress={onClose} hitSlop={10}><X size={22} color={C.text} /></Pressable>
          </View>
          <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, lineHeight: 17, marginBottom: 12 }}>
            {targets?.isAuto
              ? "These are calculated from your weight, goal and activity, and update when you weigh in. Change any of them to make them your own."
              : "These are your goals. They won't change on their own; when your coach suggests different numbers, you can approve them on the Goals page."}
          </Text>

          {targets === undefined ? (
            <ActivityIndicator color={C.text} style={{ marginVertical: 40 }} />
          ) : (
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, letterSpacing: 1, color: C.muted, marginTop: 6, marginBottom: 2 }}>FOOD</Text>
              {FIELDS.filter(f => f.group === "food").map(input)}
              <Text style={{ fontFamily: "Sora", fontSize: 11, color: Math.abs(macroGap) > 100 ? C.text2 : C.muted, marginTop: 6, marginBottom: 14 }}>
                Your macros add up to {macroKcal.toLocaleString()} kcal
                {Math.abs(macroGap) > 100 ? ` (${macroGap > 0 ? "+" : ""}${macroGap.toLocaleString()} vs your calorie goal)` : ""}.
              </Text>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, letterSpacing: 1, color: C.muted, marginBottom: 2 }}>DRINK & SUPPLEMENTS</Text>
              {FIELDS.filter(f => f.group === "other").map(input)}
              <Text style={{ fontFamily: "Sora", fontSize: 11, color: C.muted, marginTop: 6 }}>1 cup ≈ 8 oz / 237 ml</Text>

              <Pressable onPress={save} disabled={!!saving}
                style={({ pressed }) => ({ marginTop: 20, height: 50, borderRadius: 999, backgroundColor: C.text, alignItems: "center", justifyContent: "center", opacity: pressed || saving ? 0.7 : 1 })}>
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.bg }}>{saving === "save" ? "Saving…" : "Save"}</Text>
              </Pressable>
              {targets && !targets.isAuto ? (
                <Pressable onPress={useAutomatic} disabled={!!saving} style={({ pressed }) => ({ marginTop: 12, alignItems: "center", paddingVertical: 8, opacity: pressed || saving ? 0.6 : 1 })}>
                  <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: C.muted }}>
                    {saving === "auto" ? "Calculating…" : "Use automatic food and water targets instead"}
                  </Text>
                </Pressable>
              ) : null}
            </ScrollView>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
