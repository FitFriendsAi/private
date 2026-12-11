/** Write your own recipe. Type ingredients the way you'd say them, or add real products by scanning or searching. */
import { useState } from "react";
import { View, Text, Pressable, ScrollView, Image, Switch } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useMutation } from "@tanstack/react-query";
import { Camera, Calculator, Images, Package, Pencil, X } from "lucide-react-native";
import { C } from "@/lib/theme";
import { apiRequest } from "@/lib/api";
import { RECIPES_KEY, errText, pickRecipeImages, useRefreshMeals } from "@/lib/meals";
import { BigButton, Field, Header, MacroTiles, SectionLabel, Stepper } from "@/components/meals/bits";
import { AddProductIngredient, IngredientSheet } from "@/components/meals/IngredientSheet";
import { pickPhoto } from "@/components/social";
import { MAX_INGREDIENTS, MAX_TITLE, perServing, type Ingredient, type Recipe, type RecipeDraft } from "@shared/meals";

const lines = (t: string) => t.split("\n").map(l => l.trim()).filter(Boolean);
const hint = { fontFamily: "Sora", fontSize: 12.5, color: C.muted, lineHeight: 17 } as const;
const err = { fontFamily: "Sora", fontSize: 13, color: C.danger, lineHeight: 18 } as const;

export default function NewRecipe() {
  const router = useRouter();
  const refresh = useRefreshMeals();
  const [title, setTitle] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const [servings, setServings] = useState(2);
  const [minutes, setMinutes] = useState("");
  const [ingText, setIngText] = useState("");
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [stepText, setStepText] = useState("");
  const [shared, setShared] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [addingProduct, setAddingProduct] = useState(false);
  // Import from screenshots
  const [importing, setImporting] = useState(false);
  const [shots, setShots] = useState<string[]>([]);
  const [imported, setImported] = useState(false);

  const fromPhotos = useMutation({
    mutationFn: () => apiRequest<{ recipe: RecipeDraft }>("POST", `${RECIPES_KEY}/import-photos`, { images: shots }, 180_000),
    onSuccess: ({ recipe: d }) => {
      setTitle(d.title); setServings(d.servings); setMinutes(d.minutes ? String(d.minutes) : "");
      setIngredients(d.ingredients); setIngText(""); setStepText(d.steps.join("\n"));
      setImported(true); setShared(false); setImporting(false); setShots([]);
    },
  });
  const analyze = useMutation({
    mutationFn: () => apiRequest<{ ingredients: Ingredient[] }>("POST", `${RECIPES_KEY}/analyze`, { lines: lines(ingText) }, 120_000),
    onSuccess: r => { setIngredients(cur => [...cur, ...r.ingredients].slice(0, MAX_INGREDIENTS)); setIngText(""); },
  });
  const save = useMutation({
    mutationFn: () => apiRequest<Recipe>("POST", RECIPES_KEY, {
      title, servings, minutes: Number(minutes) || null, ingredients, steps: lines(stepText), photo,
      ...(imported ? { source: "import", shared: false } : { source: "user", shared }),
    }),
    onSuccess: r => { refresh.recipes(); router.replace(`/meals/recipe/${r.id}` as any); },
  });

  const per = ingredients.length ? perServing(ingredients, servings) : null;
  const pending = lines(ingText).length;
  const full = ingredients.length >= MAX_INGREDIENTS;
  const blocker = !title.trim() ? "Add a name" : !ingredients.length ? "Add at least one ingredient" : pending ? "Add the ingredients you typed first" : "";

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top"]}>
      <Header title="New recipe" />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 60, gap: 16 }} keyboardShouldPersistTaps="handled">
        {/* Import from screenshots */}
        <View style={{ backgroundColor: C.card, borderRadius: 18, padding: 16, gap: 12 }}>
          <Pressable onPress={() => setImporting(!importing)} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <Images size={22} color={C.text} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text }}>Import from screenshots</Text>
              <Text style={hint}>Screenshots or photos of a recipe, even handwritten</Text>
            </View>
          </Pressable>
          {importing ? (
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
              <Text style={hint}>Up to 4, in order. We keep the ingredients and rewrite the method in our own words. The images aren't stored.</Text>
              <BigButton label="Read recipe" onPress={() => fromPhotos.mutate()} busy={fromPhotos.isPending} disabled={!shots.length} />
              {fromPhotos.isPending ? <Text style={hint}>Reading your screenshots and working out nutrition. This can take up to a minute.</Text> : null}
              {fromPhotos.isError ? <Text style={err}>{errText(fromPhotos.error, "Couldn't read those screenshots.")}</Text> : null}
            </View>
          ) : null}
        </View>
        {imported ? (
          <View style={{ backgroundColor: C.card, borderRadius: 14, padding: 14, gap: 4 }}>
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text }}>Imported. Check it over before you save.</Text>
            <Text style={hint}>Imported recipes stay private to you. Tap any ingredient to change it or swap in a product you have.</Text>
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

        {/* Ingredients */}
        <View style={{ gap: 10 }}>
          <SectionLabel>Ingredients</SectionLabel>
          {ingredients.length ? (
            <View style={{ backgroundColor: C.card, borderRadius: 16, paddingHorizontal: 14 }}>
              {ingredients.map((i, n) => (
                <Pressable key={n} onPress={() => setEditing(n)} accessibilityLabel={`Edit ${i.text}`}
                  style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 12, borderBottomWidth: n < ingredients.length - 1 ? 1 : 0, borderBottomColor: C.line, opacity: pressed ? 0.6 : 1 })}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontFamily: "Sora", fontSize: 14, color: C.text }}>{i.text}</Text>
                    <Text style={{ fontFamily: "Sora", fontSize: 11.5, color: C.muted, marginTop: 2 }}>
                      {i.source === "product" ? "📦 Product" : i.source === "usda" ? "USDA" : "Estimate"} · {i.grams} g
                    </Text>
                  </View>
                  <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted }}>{Math.round(i.calories)} kcal</Text>
                  <Pencil size={14} color={C.muted} />
                </Pressable>
              ))}
            </View>
          ) : null}
          {!full ? (
            <>
              <Field multiline value={ingText} onChangeText={setIngText} placeholder={"Type ingredients, one per line:\n2 chicken breasts\n1 cup rice\n1 tbsp olive oil"} />
              <BigButton Icon={Calculator} label={pending ? `Add ${pending} ${pending === 1 ? "ingredient" : "ingredients"}` : "Add typed ingredients"} onPress={() => analyze.mutate()} busy={analyze.isPending} disabled={!pending || pending + ingredients.length > MAX_INGREDIENTS} />
              {analyze.isPending ? <Text style={hint}>Working out grams and checking USDA data…</Text> : null}
              {analyze.isError ? <Text style={err}>{errText(analyze.error, "Couldn't read those ingredients.")}</Text> : null}
              <BigButton Icon={Package} outline label="Add a product (scan or search)" onPress={() => setAddingProduct(true)} />
            </>
          ) : <Text style={hint}>That's the most ingredients a recipe can have ({MAX_INGREDIENTS}).</Text>}
        </View>

        {per ? <MacroTiles m={per} label={`Per serving (${servings} ${servings === 1 ? "serving" : "servings"})`} /> : null}

        <View style={{ gap: 8 }}>
          <SectionLabel>Method</SectionLabel>
          <Field multiline value={stepText} onChangeText={setStepText} placeholder={"One step per line"} />
        </View>

        {!imported ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: C.card, borderRadius: 16, padding: 16 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text }}>Share with the community</Text>
              <Text style={{ fontFamily: "Sora", fontSize: 12.5, color: C.muted, marginTop: 2 }}>Only recipes you wrote yourself. You can change this any time.</Text>
            </View>
            <Switch value={shared} onValueChange={setShared} trackColor={{ true: C.text, false: C.line }} thumbColor={C.bg} {...({ activeThumbColor: C.bg } as any)} />
          </View>
        ) : null}

        {save.isError ? <Text style={{ ...err, textAlign: "center" }}>{errText(save.error, "Couldn't save the recipe.")}</Text> : null}
        <BigButton label="Save recipe" onPress={() => save.mutate()} busy={save.isPending} disabled={!!blocker} />
        {blocker ? <Text style={{ ...hint, textAlign: "center", marginTop: -6 }}>{blocker} to save.</Text> : null}
      </ScrollView>

      {editing !== null && ingredients[editing] ? (
        <IngredientSheet ingredient={ingredients[editing]} onClose={() => setEditing(null)}
          onSave={i => { setIngredients(ingredients.map((x, n) => (n === editing ? i : x))); setEditing(null); }}
          onRemove={() => { setIngredients(ingredients.filter((_, n) => n !== editing)); setEditing(null); }} />
      ) : null}
      {addingProduct ? <AddProductIngredient onClose={() => setAddingProduct(false)} onAdd={i => { setIngredients(cur => [...cur, i].slice(0, MAX_INGREDIENTS)); setAddingProduct(false); }} /> : null}
    </SafeAreaView>
  );
}
