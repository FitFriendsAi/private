/** Write your own recipe. Type ingredients the way you'd say them; we work out the nutrition. */
import { useState } from "react";
import { View, Text, Pressable, ScrollView, Image, Switch, Linking } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useMutation } from "@tanstack/react-query";
import { Camera, Calculator, Link2, Images, X } from "lucide-react-native";
import { C } from "@/lib/theme";
import { apiRequest } from "@/lib/api";
import { RECIPES_KEY, errText, pickRecipeImages, useRefreshMeals } from "@/lib/meals";
import { BigButton, Field, Header, MacroTiles, SectionLabel, Stepper } from "@/components/meals/bits";
import { pickPhoto } from "@/components/social";
import { MAX_INGREDIENTS, MAX_TITLE, perServing, type Ingredient, type Recipe, type RecipeDraft } from "@shared/meals";

const lines = (t: string) => t.split("\n").map(l => l.trim()).filter(Boolean);

export default function NewRecipe() {
  const router = useRouter();
  const refresh = useRefreshMeals();
  const [title, setTitle] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const [servings, setServings] = useState(2);
  const [minutes, setMinutes] = useState("");
  const [ingText, setIngText] = useState("");
  const [stepText, setStepText] = useState("");
  const [shared, setShared] = useState(false);
  const [checked, setChecked] = useState<{ text: string; ingredients: Ingredient[] } | null>(null);
  // Import from a link or screenshots
  const [importing, setImporting] = useState<"link" | "photos" | null>(null);
  const [link, setLink] = useState("");
  const [shots, setShots] = useState<string[]>([]);
  const [imported, setImported] = useState<{ url: string | null } | null>(null);

  const applyDraft = (d: RecipeDraft) => {
    const text = d.ingredients.map(i => i.text).join("\n");
    setTitle(d.title); setServings(d.servings); setMinutes(d.minutes ? String(d.minutes) : "");
    setIngText(text); setChecked({ text, ingredients: d.ingredients }); setStepText(d.steps.join("\n"));
    setImported({ url: d.sourceUrl ?? null }); setShared(false); setImporting(null);
  };
  const fromLink = useMutation({
    mutationFn: () => apiRequest<{ recipe: RecipeDraft }>("POST", `${RECIPES_KEY}/import-url`, { url: link.trim() }, 120_000),
    onSuccess: r => applyDraft(r.recipe),
  });
  const fromPhotos = useMutation({
    mutationFn: () => apiRequest<{ recipe: RecipeDraft }>("POST", `${RECIPES_KEY}/import-photos`, { images: shots }, 180_000),
    onSuccess: r => { applyDraft(r.recipe); setShots([]); },
  });

  const stale = !checked || checked.text !== lines(ingText).join("\n");
  const analyze = useMutation({
    mutationFn: () => apiRequest<{ ingredients: Ingredient[] }>("POST", `${RECIPES_KEY}/analyze`, { lines: lines(ingText) }, 120_000),
    onSuccess: r => setChecked({ text: lines(ingText).join("\n"), ingredients: r.ingredients }),
  });
  const save = useMutation({
    mutationFn: () => apiRequest<Recipe>("POST", RECIPES_KEY, {
      title, servings, minutes: Number(minutes) || null, ingredients: checked!.ingredients, steps: lines(stepText), photo,
      ...(imported ? { source: "import", sourceUrl: imported.url, shared: false } : { source: "user", shared }),
    }),
    onSuccess: r => { refresh.recipes(); router.replace(`/meals/recipe/${r.id}` as any); },
  });
  const per = checked ? perServing(checked.ingredients, servings) : null;
  const tooMany = lines(ingText).length > MAX_INGREDIENTS;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top"]}>
      <Header title="New recipe" />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 60, gap: 16 }} keyboardShouldPersistTaps="handled">
        {/* Import */}
        <View style={{ backgroundColor: C.card, borderRadius: 18, padding: 16, gap: 12 }}>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text }}>Already have the recipe?</Text>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <ImportTab Icon={Link2} label="From a link" on={importing === "link"} onPress={() => setImporting(importing === "link" ? null : "link")} />
            <ImportTab Icon={Images} label="From screenshots" on={importing === "photos"} onPress={() => setImporting(importing === "photos" ? null : "photos")} />
          </View>
          {importing === "link" ? (
            <View style={{ gap: 10 }}>
              <Field value={link} onChangeText={setLink} placeholder="Paste a recipe link" maxLength={2000} keyboardType="url" />
              <BigButton label="Import recipe" onPress={() => fromLink.mutate()} busy={fromLink.isPending} disabled={!link.trim()} />
              {fromLink.isPending ? <Text style={styles.hint}>Reading the page and working out nutrition. This can take up to a minute.</Text> : null}
              {fromLink.isError ? <Text style={styles.err}>{errText(fromLink.error, "Couldn't import that link.")}</Text> : null}
            </View>
          ) : null}
          {importing === "photos" ? (
            <View style={{ gap: 10 }}>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {shots.map((s, n) => (
                  <View key={n}>
                    <Image source={{ uri: s }} style={{ width: 72, height: 72, borderRadius: 12 }} />
                    <Pressable onPress={() => setShots(shots.filter((_, i) => i !== n))} hitSlop={6} accessibilityLabel="Remove screenshot"
                      style={{ position: "absolute", right: -6, top: -6, backgroundColor: C.text, borderRadius: 10, padding: 3 }}><X size={12} color={C.bg} /></Pressable>
                  </View>
                ))}
                {shots.length < 4 ? (
                  <Pressable onPress={async () => { const p = await pickRecipeImages(4 - shots.length); if (p.length) setShots([...shots, ...p].slice(0, 4)); }} accessibilityLabel="Choose screenshots"
                    style={{ width: 72, height: 72, borderRadius: 12, borderWidth: 1.5, borderStyle: "dashed", borderColor: C.line, alignItems: "center", justifyContent: "center" }}>
                    <Images size={22} color={C.muted} />
                  </Pressable>
                ) : null}
              </View>
              <Text style={styles.hint}>Up to 4 screenshots or photos, in order. Handwriting works too.</Text>
              <BigButton label="Read recipe" onPress={() => fromPhotos.mutate()} busy={fromPhotos.isPending} disabled={!shots.length} />
              {fromPhotos.isPending ? <Text style={styles.hint}>Reading your screenshots and working out nutrition. This can take up to a minute.</Text> : null}
              {fromPhotos.isError ? <Text style={styles.err}>{errText(fromPhotos.error, "Couldn't read those screenshots.")}</Text> : null}
            </View>
          ) : null}
        </View>

        {imported ? (
          <View style={{ backgroundColor: C.card, borderRadius: 14, padding: 14, gap: 4 }}>
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text }}>Imported. Check it over before you save.</Text>
            <Text style={styles.hint}>We kept the ingredients and rewrote the method in our own words. Imported recipes stay private to you.</Text>
            {imported.url ? <Pressable onPress={() => Linking.openURL(imported.url!)}><Text style={{ fontFamily: "Sora", fontSize: 12.5, color: C.text2, textDecorationLine: "underline" }}>Source: {new URL(imported.url).hostname.replace(/^www\./, "")}</Text></Pressable> : null}
          </View>
        ) : null}

        <Pressable onPress={async () => { const p = await pickPhoto("meal"); if (p) setPhoto(p); }} accessibilityLabel={photo ? "Change photo" : "Add a photo"}
          style={{ width: "100%", aspectRatio: 16 / 9, borderRadius: 20, backgroundColor: C.card, alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
          {photo ? <Image source={{ uri: photo }} style={{ width: "100%", height: "100%" }} resizeMode="cover" />
            : <View style={{ alignItems: "center", gap: 6 }}><Camera size={28} color={C.muted} /><Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: C.muted }}>Add a photo</Text></View>}
        </Pressable>

        <Field value={title} onChangeText={setTitle} placeholder="Recipe name" maxLength={MAX_TITLE} />
        <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between" }}>
          <View style={{ gap: 6 }}><SectionLabel>Servings</SectionLabel><Stepper value={servings} onChange={setServings} min={1} max={24} /></View>
          <View style={{ width: 130, gap: 6 }}><SectionLabel>Minutes</SectionLabel><Field value={minutes} onChangeText={t => setMinutes(t.replace(/[^0-9]/g, ""))} placeholder="30" keyboardType="number-pad" maxLength={4} /></View>
        </View>

        <View style={{ gap: 8 }}>
          <SectionLabel>Ingredients</SectionLabel>
          <Field multiline value={ingText} onChangeText={setIngText} placeholder={"One per line, with amounts:\n2 chicken breasts\n1 cup rice\n1 tbsp olive oil"} />
          {tooMany ? <Text style={{ fontFamily: "Sora", fontSize: 12.5, color: C.danger }}>Up to {MAX_INGREDIENTS} ingredients.</Text> : null}
          <BigButton Icon={Calculator} outline={!stale} label={stale ? "Calculate nutrition" : "Recalculate"} onPress={() => analyze.mutate()} busy={analyze.isPending} disabled={!lines(ingText).length || tooMany} />
          {analyze.isPending ? <Text style={{ fontFamily: "Sora", fontSize: 12.5, color: C.muted, textAlign: "center" }}>Working out grams and checking USDA data…</Text> : null}
          {analyze.isError ? <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.danger }}>{errText(analyze.error, "Couldn't read those ingredients.")}</Text> : null}
        </View>

        {checked && per ? (
          <View style={{ gap: 12, opacity: stale ? 0.45 : 1 }}>
            <MacroTiles m={per} label={`Per serving (${servings} ${servings === 1 ? "serving" : "servings"})`} />
            <View style={{ backgroundColor: C.card, borderRadius: 16, paddingHorizontal: 14 }}>
              {checked.ingredients.map((i, n) => (
                <View key={n} style={{ flexDirection: "row", gap: 10, paddingVertical: 10, borderBottomWidth: n < checked.ingredients.length - 1 ? 1 : 0, borderBottomColor: C.line }}>
                  <Text style={{ flex: 1, fontFamily: "Sora", fontSize: 14, color: C.text }}>{i.text} <Text style={{ color: C.muted }}>· {i.grams}g</Text></Text>
                  <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted }}>{i.calories} kcal{i.source === "usda" ? "" : " ~"}</Text>
                </View>
              ))}
            </View>
            {stale ? <Text style={{ fontFamily: "Sora", fontSize: 12.5, color: C.muted }}>You changed the ingredients. Recalculate to update.</Text> : null}
          </View>
        ) : null}

        <View style={{ gap: 8 }}>
          <SectionLabel>Method</SectionLabel>
          <Field multiline value={stepText} onChangeText={setStepText} placeholder={"One step per line"} />
        </View>

        {!imported ? <View style={{ flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: C.card, borderRadius: 16, padding: 16 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text }}>Share with the community</Text>
            <Text style={{ fontFamily: "Sora", fontSize: 12.5, color: C.muted, marginTop: 2 }}>You can change this any time.</Text>
          </View>
          <Switch value={shared} onValueChange={setShared} trackColor={{ true: C.text, false: C.line }} thumbColor={C.bg} {...({ activeThumbColor: C.bg } as any)} />
        </View> : null}

        {save.isError ? <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.danger, textAlign: "center" }}>{errText(save.error, "Couldn't save the recipe.")}</Text> : null}
        <BigButton label="Save recipe" onPress={() => save.mutate()} busy={save.isPending} disabled={!title.trim() || stale} />
        {!title.trim() || stale ? <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, textAlign: "center", marginTop: -6 }}>{!title.trim() ? "Add a name" : "Calculate nutrition first"} to save.</Text> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = {
  hint: { fontFamily: "Sora", fontSize: 12.5, color: C.muted, lineHeight: 17 } as const,
  err: { fontFamily: "Sora", fontSize: 13, color: C.danger, lineHeight: 18 } as const,
};

function ImportTab({ Icon, label, on, onPress }: { Icon: any; label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }}
      style={{ flex: 1, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", paddingVertical: 12, borderRadius: 14, borderWidth: 1.5, borderColor: on ? C.text : C.line, backgroundColor: on ? C.text : C.bg }}>
      <Icon size={16} color={on ? C.bg : C.text} /><Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13.5, color: on ? C.bg : C.text }}>{label}</Text>
    </Pressable>
  );
}
