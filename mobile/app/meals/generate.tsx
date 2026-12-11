/** Ask for recipes shaped to your pantry, diet and macros. */
import { useState } from "react";
import { View, Text, Pressable, ScrollView, Switch } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMutation } from "@tanstack/react-query";
import { ChevronDown, ChevronUp, Sparkles } from "lucide-react-native";
import { ChefHat } from "lucide-react-native";
import { C } from "@/lib/theme";
import { apiRequest, ApiError } from "@/lib/api";
import { todayStr } from "@/lib/utils";
import { RECIPES_KEY, errText, usePantry, usePrefs, useRefreshMeals } from "@/lib/meals";
import { AddToPlanSheet, BigButton, Chip, Field, Header, SectionLabel } from "@/components/meals/bits";
import { RecipeBody } from "@/components/meals/RecipeBody";
import { SLOTS, SLOT_LABEL, expiresLabel, type Macros, type Recipe, type RecipeDraft, type Slot } from "@shared/meals";

export default function Generate() {
  const router = useRouter();
  const refresh = useRefreshMeals();
  const params = useLocalSearchParams<{ day?: string; slot?: string; pantry?: string }>();
  const today = todayStr();
  const { data: pantry } = usePantry();
  const { data: prefs } = usePrefs();
  const [slot, setSlot] = useState<Slot | null>(SLOTS.includes(params.slot as Slot) ? (params.slot as Slot) : null);
  const [pantryOpt, setPantryOpt] = useState<boolean | null>(null);
  const usePantry_ = (pantryOpt ?? true) && !!pantry?.length;
  const [request, setRequest] = useState("");
  const [open, setOpen] = useState<number | null>(0);
  const [saved, setSaved] = useState<Record<number, number>>({});
  const [planning, setPlanning] = useState<{ id: number; title: string } | null>(null);

  const soon = (pantry ?? []).filter(i => expiresLabel(i.expiresOn, today)?.soon && !expiresLabel(i.expiresOn, today)?.gone).length;
  const gen = useMutation({
    mutationFn: () => apiRequest<{ recipes: RecipeDraft[]; goal: Macros | null }>("POST", `${RECIPES_KEY}/generate`, { slot, request, usePantry: usePantry_, today }, 180_000),
    onSuccess: () => { setOpen(0); setSaved({}); },
  });
  const save = useMutation({
    mutationFn: async ({ d, i }: { d: RecipeDraft; i: number }) => {
      const r = await apiRequest<Recipe>("POST", RECIPES_KEY, { ...d, source: "ai", shared: false });
      return { r, i };
    },
    onSuccess: ({ r, i }) => { setSaved(s => ({ ...s, [i]: r.id })); refresh.recipes(); },
  });
  const plan = async (d: RecipeDraft, i: number) => {
    const id = saved[i] ?? (await save.mutateAsync({ d, i })).r.id;
    setPlanning({ id, title: d.title });
  };
  const needsPrefs = prefs && !prefs.done;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top"]}>
      <Header title="Make me a meal" />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 60, gap: 14 }} keyboardShouldPersistTaps="handled">
        {needsPrefs ? (
          <Pressable onPress={() => router.push("/meals/prefs" as any)} style={{ backgroundColor: C.card, borderRadius: 14, padding: 14 }}>
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text }}>Set your diet and allergies first →</Text>
            <Text style={{ fontFamily: "Sora", fontSize: 12.5, color: C.muted, marginTop: 2 }}>So suggestions fit you.</Text>
          </Pressable>
        ) : null}

        <SectionLabel>For</SectionLabel>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <Chip small label="Anything" on={slot === null} onPress={() => setSlot(null)} />
          {SLOTS.map(s => <Chip key={s} small label={SLOT_LABEL[s]} on={slot === s} onPress={() => setSlot(s)} />)}
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: C.card, borderRadius: 16, padding: 16 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text }}>Use my pantry</Text>
            <Text style={{ fontFamily: "Sora", fontSize: 12.5, color: C.muted, marginTop: 2 }}>
              {pantry?.length ? `${pantry.length} items${soon ? `, ${soon} expiring soon` : ""}` : "Your pantry is empty"}
            </Text>
          </View>
          <Switch value={usePantry_} disabled={!pantry?.length} onValueChange={setPantryOpt} trackColor={{ true: C.text, false: C.line }} thumbColor={C.bg} {...({ activeThumbColor: C.bg } as any)} />
        </View>

        <Field value={request} onChangeText={setRequest} placeholder="Anything specific? e.g. high-protein, no oven, 15 minutes" maxLength={300} />

        <BigButton Icon={Sparkles} label={gen.data ? "Try again" : "Suggest meals"} onPress={() => gen.mutate()} busy={gen.isPending} />
        {gen.isPending ? <Text style={{ fontFamily: "Sora", fontSize: 12.5, color: C.muted, textAlign: "center", marginTop: -4 }}>Writing recipes and checking nutrition. This can take up to a minute.</Text> : null}
        {gen.isError ? <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.danger, textAlign: "center" }}>{gen.error instanceof ApiError ? gen.error.message : errText(gen.error, "Couldn't come up with recipes. Please try again.")}</Text> : null}

        {gen.data && prefs?.allergies.length ? <Text style={{ fontFamily: "Sora-Medium", fontSize: 12.5, color: C.text2, textAlign: "center", lineHeight: 18 }}>Always check the ingredients against your allergies ({prefs.allergies.join(", ")}) before you cook.</Text> : null}
        {gen.data?.goal ? <Text style={{ fontFamily: "Sora", fontSize: 12.5, color: C.muted, textAlign: "center" }}>Aimed at about {gen.data.goal.calories} kcal and {Math.round(gen.data.goal.proteinG)}g protein.</Text> : null}
        {gen.data?.recipes.map((d, i) => (
          <View key={i} style={{ backgroundColor: C.card, borderRadius: 20, overflow: "hidden" }}>
            <Pressable onPress={() => setOpen(open === i ? null : i)} style={{ flexDirection: "row", alignItems: "center", gap: 14, padding: 16 }}>
              <ChefHat size={30} color={C.text} strokeWidth={1.5} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: "Sora-Bold", fontSize: 16, color: C.text, lineHeight: 21 }}>{d.title}</Text>
                <Text style={{ fontFamily: "Sora", fontSize: 12.5, color: C.muted, marginTop: 3 }}>{d.calories} kcal · {Math.round(d.proteinG)}g protein · {d.minutes} min</Text>
                {d.uses.length ? <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.text2, marginTop: 3 }} numberOfLines={1}>Uses {d.uses.join(", ")}</Text> : null}
              </View>
              {open === i ? <ChevronUp size={20} color={C.muted} /> : <ChevronDown size={20} color={C.muted} />}
            </Pressable>
            {open === i ? (
              <View style={{ padding: 16, paddingTop: 4, gap: 18 }}>
                <RecipeBody description={d.description} minutes={d.minutes} servings={d.servings} macros={d} ingredients={d.ingredients} steps={d.steps} />
                <View style={{ gap: 10 }}>
                  <BigButton label="Add to meal plan" onPress={() => plan(d, i)} busy={save.isPending && save.variables?.i === i} />
                  {saved[i] ? (
                    <Pressable onPress={() => router.push(`/meals/recipe/${saved[i]}` as any)}><Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text, textAlign: "center", textDecorationLine: "underline" }}>Saved to your recipes. Open it</Text></Pressable>
                  ) : (
                    <BigButton outline label="Save to my recipes" onPress={() => save.mutate({ d, i })} busy={save.isPending && save.variables?.i === i} />
                  )}
                </View>
              </View>
            ) : null}
          </View>
        ))}
        {save.isError ? <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.danger, textAlign: "center" }}>{errText(save.error, "Couldn't save that recipe.")}</Text> : null}
      </ScrollView>
      {planning ? <AddToPlanSheet recipeId={planning.id} title={planning.title} open onClose={() => setPlanning(null)} day={params.day} slot={slot ?? undefined}
        onAdded={() => router.replace("/meals" as any)} /> : null}
    </SafeAreaView>
  );
}
