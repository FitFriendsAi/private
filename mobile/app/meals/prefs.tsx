/** Food setup: diet, allergies and goals, one question at a time. */
import { useEffect, useState } from "react";
import { View, Text, Pressable, ScrollView } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react-native";
import { C } from "@/lib/theme";
import { apiRequest } from "@/lib/api";
import { PREFS_KEY, errText, usePrefs } from "@/lib/meals";
import { BigButton, Chip, Field } from "@/components/meals/bits";
import { ALLERGENS, DIETS, FOOD_GOALS, type Diet, type FoodPrefs } from "@shared/meals";

const STEPS = [
  { title: "What's your diet?", sub: "We'll only suggest meals that fit." },
  { title: "Are you allergic to any product?", sub: "We'll never put these in a suggestion. Pick all that apply." },
  { title: "What matters to you?", sub: "Pick as many as you like." },
];

export default function MealPrefs() {
  const router = useRouter();
  const qc = useQueryClient();
  const first = useLocalSearchParams<{ first?: string }>().first === "1";
  const { data } = usePrefs();
  const [step, setStep] = useState(0);
  const [diet, setDiet] = useState<Diet>("none");
  const [allergies, setAllergies] = useState<string[]>([]);
  const [goals, setGoals] = useState<string[]>([]);
  const [dislikes, setDislikes] = useState("");
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (data && !loaded) { setDiet(data.diet); setAllergies(data.allergies); setGoals(data.goals); setDislikes(data.dislikes); setLoaded(true); }
  }, [data, loaded]);

  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter(x => x !== v) : [...list, v]);
  const save = useMutation({
    mutationFn: (p: Partial<FoodPrefs>) => apiRequest<FoodPrefs>("PUT", "/api/meal-prefs", p),
    onSuccess: (p) => { qc.setQueryData(PREFS_KEY, p); first ? router.replace("/meals" as any) : router.back(); },
  });
  const done = () => save.mutate({ diet, allergies, goals, dislikes });
  const last = step === STEPS.length - 1;
  const back = () => (step > 0 ? setStep(step - 1) : router.canGoBack() ? router.back() : router.replace("/meals" as any));

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top", "bottom"]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 20, height: 56 }}>
        <Pressable onPress={back} hitSlop={10} accessibilityLabel="Back"><ArrowLeft size={24} color={C.text} strokeWidth={1.75} /></Pressable>
        <View style={{ flex: 1, height: 3, backgroundColor: C.line, borderRadius: 2 }}>
          <View style={{ width: `${((step + 1) / STEPS.length) * 100}%`, height: 3, backgroundColor: C.text, borderRadius: 2 }} />
        </View>
        {first ? <Pressable onPress={() => save.mutate({})} hitSlop={10}><Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text, textDecorationLine: "underline" }}>Skip</Text></Pressable> : <View style={{ width: 28 }} />}
      </View>

      <ScrollView contentContainerStyle={{ padding: 24, paddingTop: 28, gap: 8, flexGrow: 1 }}>
        <Text style={{ fontFamily: "Sora-Bold", fontSize: 30, color: C.text, letterSpacing: -1, lineHeight: 36 }}>{STEPS[step].title}</Text>
        <Text style={{ fontFamily: "Sora", fontSize: 14, color: C.muted, marginBottom: 18 }}>{STEPS[step].sub}</Text>

        {step === 0 && (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
            {DIETS.map(d => <Chip key={d.key} label={d.label} emoji={d.emoji} on={diet === d.key} onPress={() => setDiet(d.key)} />)}
          </View>
        )}
        {step === 1 && (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
            {ALLERGENS.map(a => <Chip key={a} label={a} on={allergies.includes(a)} onPress={() => setAllergies(toggle(allergies, a))} />)}
          </View>
        )}
        {step === 2 && (
          <View style={{ gap: 18 }}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
              {FOOD_GOALS.map(g => <Chip key={g.key} label={g.label} emoji={g.emoji} on={goals.includes(g.key)} onPress={() => setGoals(toggle(goals, g.key))} />)}
            </View>
            <View style={{ gap: 8 }}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text }}>Anything you won't eat?</Text>
              <Field value={dislikes} onChangeText={setDislikes} placeholder="e.g. mushrooms, cilantro" maxLength={200} />
            </View>
          </View>
        )}
      </ScrollView>

      <View style={{ padding: 24, paddingTop: 8, gap: 10 }}>
        {save.isError ? <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.danger, textAlign: "center" }}>{errText(save.error, "Couldn't save.")}</Text> : null}
        <BigButton label={last ? "Done" : "Next"} onPress={last ? done : () => setStep(step + 1)} busy={save.isPending} />
      </View>
    </SafeAreaView>
  );
}
