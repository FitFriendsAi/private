/**
 * The "+" menu: log food, start a workout, or add water, creatine or weight
 * without leaving the current screen.
 */
import { useEffect, useState } from "react";
import { Modal, View, Text, Pressable, TextInput } from "react-native";
import { useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { UtensilsCrossed, Dumbbell, Droplets, Pill, Scale, Check } from "lucide-react-native";
import { apiRequest } from "@/lib/api";
import { todayStr, ozToMl, lbsToGrams } from "@/lib/utils";
import { C } from "@/lib/theme";

export function QuickAdd({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const router = useRouter();
  const qc = useQueryClient();
  const [busy, setBusy] = useState("");
  const [done, setDone] = useState("");
  const [error, setError] = useState("");
  const [weighing, setWeighing] = useState(false);
  const [weight, setWeight] = useState("");

  useEffect(() => {
    if (visible) { setBusy(""); setDone(""); setError(""); setWeighing(false); setWeight(""); }
  }, [visible]);

  async function log(key: string, path: string, body: object, queryKey: string) {
    setBusy(key);
    setError("");
    try {
      await apiRequest("POST", path, body);
      qc.invalidateQueries({ queryKey: [queryKey] });
      qc.invalidateQueries({ queryKey: [`${queryKey}/history`] });
      if (key === "weight") { qc.invalidateQueries({ queryKey: ["/api/targets"] }); setWeighing(false); }
      setDone(key);
      setTimeout(() => setDone(""), 1500);
    } catch (err: any) {
      setError(err?.message ?? "Couldn't save. Please try again.");
    } finally {
      setBusy("");
    }
  }

  function go(path: any) {
    onClose();
    router.navigate(path);
  }

  const pounds = parseFloat(weight);
  const weightOk = pounds >= 50 && pounds <= 700;

  const rows = [
    { key: "food",     Icon: UtensilsCrossed, title: "Log food",      hint: "Search, scan or photo",
      press: () => go({ pathname: "/(tabs)/food", params: { add: "1" } }) },
    { key: "workout",  Icon: Dumbbell,        title: "Start workout", hint: "Your routines",
      press: () => go("/(tabs)/workouts") },
    { key: "water",    Icon: Droplets,        title: "Add water",     hint: "8 oz",
      press: () => log("water", "/api/water", { date: todayStr(), amountMl: ozToMl(8) }, "/api/water") },
    { key: "creatine", Icon: Pill,            title: "Add creatine",  hint: "2.5 g",
      press: () => log("creatine", "/api/supplements", { date: todayStr(), supplement: "creatine", amountG: 2.5 }, "/api/supplements") },
    { key: "weight",   Icon: Scale,           title: "Log weight",    hint: "Today",
      press: () => setWeighing(w => !w) },
  ];

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "flex-end" }}>
        <Pressable
          onPress={() => {}}
          style={{
            width: "100%", maxWidth: 480, alignSelf: "center", backgroundColor: C.bg,
            borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 16, paddingBottom: 28,
          }}
        >
          <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: C.line, alignSelf: "center", marginBottom: 14 }} />
          {rows.map(({ key, Icon, title, hint, press }) => (
            <Pressable
              key={key}
              onPress={press}
              disabled={!!busy}
              accessibilityRole="button"
              style={({ pressed }) => ({
                flexDirection: "row", alignItems: "center", gap: 14, padding: 14, borderRadius: 16,
                backgroundColor: C.card, marginBottom: 8, opacity: pressed || busy === key ? 0.6 : 1,
              })}
            >
              <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: C.text, alignItems: "center", justifyContent: "center" }}>
                {done === key ? <Check size={18} color={C.bg} /> : <Icon size={18} color={C.bg} />}
              </View>
              <Text style={{ flex: 1, fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text }}>{title}</Text>
              <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted }}>{done === key ? "Added" : hint}</Text>
            </Pressable>
          ))}

          {weighing && (
            <View style={{ flexDirection: "row", gap: 8, marginTop: 4 }}>
              <TextInput
                value={weight}
                onChangeText={setWeight}
                placeholder="Weight in lbs"
                placeholderTextColor={C.muted}
                keyboardType="decimal-pad"
                autoFocus
                style={{ flex: 1, backgroundColor: C.card, borderRadius: 14, padding: 14, fontFamily: "Sora", fontSize: 15, color: C.text }}
              />
              <Pressable
                onPress={() => log("weight", "/api/measurements", { date: todayStr(), weightGrams: lbsToGrams(pounds) }, "/api/measurements")}
                disabled={!weightOk || !!busy}
                style={{ backgroundColor: C.text, borderRadius: 14, paddingHorizontal: 22, justifyContent: "center", opacity: weightOk ? 1 : 0.3 }}
              >
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.bg }}>Save</Text>
              </Pressable>
            </View>
          )}

          {!!error && <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.danger, marginTop: 8 }}>{error}</Text>}
        </Pressable>
      </Pressable>
    </Modal>
  );
}
