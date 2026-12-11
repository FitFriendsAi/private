/** One recipe: photo, nutrition, ingredients (marked against your pantry) and method. */
import { useState } from "react";
import { View, Text, Pressable, ScrollView, Image, ActivityIndicator, Switch } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Bookmark, Camera, CalendarPlus, Flag, Package, Trash2 } from "lucide-react-native";
import { Utensils } from "lucide-react-native";
import { C } from "@/lib/theme";
import { apiRequest } from "@/lib/api";
import { confirmAction } from "@/lib/utils";
import { RECIPES_KEY, errText, useRefreshMeals } from "@/lib/meals";
import { AddToPlanSheet, BigButton, Thumb } from "@/components/meals/bits";
import { RecipeBody } from "@/components/meals/RecipeBody";
import { AddProductIngredient, IngredientSheet } from "@/components/meals/IngredientSheet";
import { PersonAvatar, photoUri, pickPhoto } from "@/components/social";
import type { Ingredient, Recipe, Slot } from "@shared/meals";

export default function RecipeScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const refresh = useRefreshMeals();
  const { id, day, slot } = useLocalSearchParams<{ id: string; day?: string; slot?: string }>();
  const key = [RECIPES_KEY, "one", id];
  const { data: r, isLoading, isError } = useQuery<Recipe>({ queryKey: key, queryFn: () => apiRequest("GET", `${RECIPES_KEY}/${id}`) });
  const [planning, setPlanning] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [addingProduct, setAddingProduct] = useState(false);
  const [note, setNote] = useState("");
  const flash = (t: string) => { setNote(t); setTimeout(() => setNote(""), 2400); };
  const set = (p: Recipe) => { qc.setQueryData(key, p); refresh.recipes(); };

  const save = useMutation({
    mutationFn: (on: boolean) => apiRequest(on ? "POST" : "DELETE", `${RECIPES_KEY}/${id}/save`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: key }); refresh.recipes(); },
    onError: (e) => flash(errText(e, "Couldn't save.")),
  });
  const patch = useMutation({
    mutationFn: (p: object) => apiRequest<Recipe>("PATCH", `${RECIPES_KEY}/${id}`, p),
    onSuccess: set, onError: (e) => flash(errText(e, "Couldn't update.")),
  });
  const del = useMutation({
    mutationFn: () => apiRequest("DELETE", `${RECIPES_KEY}/${id}`),
    onSuccess: () => { refresh.all(); router.back(); },
  });
  const report = useMutation({
    mutationFn: () => apiRequest("POST", `${RECIPES_KEY}/${id}/report`, { reason: "inappropriate" }),
    onSuccess: () => { refresh.recipes(); flash("Thanks, we'll take a look."); setTimeout(() => router.back(), 900); },
  });
  const changePhoto = async () => { const p = await pickPhoto("meal"); if (p) patch.mutate({ photo: p }); };
  const back = () => (router.canGoBack() ? router.back() : router.replace("/meals" as any));

  const uri = photoUri(r?.photoUrl);
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top"]}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, height: 52 }}>
        <Pressable onPress={back} hitSlop={10} accessibilityLabel="Back"><ArrowLeft size={24} color={C.text} strokeWidth={1.75} /></Pressable>
        {r ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 20 }}>
            {r.mine ? null : <Pressable hitSlop={10} accessibilityLabel="Report" onPress={() => confirmAction("Report this recipe?", "Report this recipe as inappropriate? It will be hidden for you.", () => report.mutate(), "Report")}><Flag size={20} color={C.text2} /></Pressable>}
            <Pressable hitSlop={10} accessibilityLabel={r.saved ? "Remove from saved" : "Save recipe"} onPress={() => save.mutate(!r.saved)}>
              <Bookmark size={23} color={C.text} fill={r.saved ? C.text : "transparent"} />
            </Pressable>
          </View>
        ) : null}
      </View>

      {isLoading ? <ActivityIndicator color={C.text} style={{ marginTop: 60 }} /> : null}
      {isError ? <Text style={{ fontFamily: "Sora", color: C.text2, textAlign: "center", marginTop: 60 }}>That recipe isn't available any more.</Text> : null}
      {r ? (
        <ScrollView contentContainerStyle={{ paddingBottom: 130 }}>
          <View style={{ paddingHorizontal: 20 }}>
            <View>
              {uri ? <Image source={{ uri }} style={{ width: "100%", aspectRatio: 4 / 3, borderRadius: 22, backgroundColor: C.card }} />
                : <View style={{ width: "100%", aspectRatio: 16 / 9, borderRadius: 22, backgroundColor: C.card, alignItems: "center", justifyContent: "center" }}><Utensils size={56} color={C.muted} strokeWidth={1.25} /></View>}
              {r.mine ? (
                <Pressable onPress={changePhoto} accessibilityLabel={uri ? "Change photo" : "Add photo"}
                  style={{ position: "absolute", right: 12, bottom: 12, flexDirection: "row", gap: 6, alignItems: "center", backgroundColor: C.bg, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 9 }}>
                  <Camera size={16} color={C.text} /><Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text }}>{uri ? "Change" : "Add photo"}</Text>
                </Pressable>
              ) : null}
            </View>
            <Text style={{ fontFamily: "Sora-Bold", fontSize: 26, color: C.text, letterSpacing: -0.8, lineHeight: 32, marginTop: 18 }}>{r.title}</Text>
            <Pressable disabled={r.mine} onPress={() => router.push(`/user/${r.author.id}` as any)} style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 10, marginBottom: 20 }}>
              <PersonAvatar person={r.author} size={24} />
              <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.text2 }}>
                {r.mine ? "You" : r.author.name}{r.source === "ai" ? " · made with AI" : r.source === "import" ? " · imported" : ""}{r.saves ? ` · ${r.saves} saved` : ""}
              </Text>
            </Pressable>

            {!r.mine || r.source === "ai" ? <Text style={{ fontFamily: "Sora", fontSize: 12.5, color: C.muted, lineHeight: 18, marginBottom: 16 }}>Check the ingredients against your allergies and diet before you cook.</Text> : null}
            <RecipeBody description={r.description} minutes={r.minutes} servings={r.servings} macros={r} ingredients={r.ingredients} steps={r.steps}
              onEditIngredient={r.mine ? setEditing : undefined} />
            {r.mine ? (
              <Pressable onPress={() => setAddingProduct(true)} style={{ flexDirection: "row", gap: 8, alignItems: "center", marginTop: 12 }} accessibilityLabel="Add a product">
                <Package size={16} color={C.text} /><Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text, textDecorationLine: "underline" }}>Add a product (scan or search)</Text>
              </Pressable>
            ) : null}

            {r.mine ? (
              <View style={{ marginTop: 28, gap: 14 }}>
                {r.source !== "user" ? (
                  <View style={{ backgroundColor: C.card, borderRadius: 16, padding: 16 }}>
                    <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text }}>Private to you</Text>
                    <Text style={{ fontFamily: "Sora", fontSize: 12.5, color: C.muted, marginTop: 2 }}>The community is for recipes people wrote themselves, so {r.source === "ai" ? "AI-made" : "imported"} recipes stay in your own collection.</Text>
                  </View>
                ) : (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: C.card, borderRadius: 16, padding: 16 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text }}>Share with the community</Text>
                    <Text style={{ fontFamily: "Sora", fontSize: 12.5, color: C.muted, marginTop: 2 }}>Anyone on Balunce can find, save and plan with it.</Text>
                  </View>
                  <Switch value={r.shared} onValueChange={v => patch.mutate({ shared: v })} trackColor={{ true: C.text, false: C.line }} thumbColor={C.bg} {...({ activeThumbColor: C.bg } as any)} />
                </View>
                )}
                <Pressable onPress={() => confirmAction("Delete recipe?", "Delete this recipe? Meals already in your plan stay there.", () => del.mutate(), "Delete")}
                  style={{ flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", paddingVertical: 8 }}>
                  <Trash2 size={16} color={C.danger} /><Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.danger }}>Delete recipe</Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        </ScrollView>
      ) : null}

      {r ? (
        <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 20, paddingBottom: 24, paddingTop: 12, backgroundColor: C.bg }}>
          {note ? <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: C.text2, textAlign: "center", marginBottom: 8 }}>{note}</Text> : null}
          <BigButton Icon={CalendarPlus} label="Add to meal plan" onPress={() => setPlanning(true)} />
        </View>
      ) : null}
      {r?.mine && editing !== null && r.ingredients[editing] ? (
        <IngredientSheet ingredient={r.ingredients[editing]} onClose={() => setEditing(null)}
          onSave={i => { patch.mutate({ ingredients: r.ingredients.map((x, n) => (n === editing ? i : x)) }); setEditing(null); }}
          onRemove={r.ingredients.length > 1 ? () => { patch.mutate({ ingredients: r.ingredients.filter((_, n) => n !== editing) }); setEditing(null); } : undefined} />
      ) : null}
      {r?.mine && addingProduct ? <AddProductIngredient onClose={() => setAddingProduct(false)} onAdd={(i: Ingredient) => { patch.mutate({ ingredients: [...r.ingredients, i] }); setAddingProduct(false); }} /> : null}
      {r && planning ? (
        <AddToPlanSheet recipeId={r.id} title={r.title} open onClose={() => setPlanning(false)} day={day} slot={slot as Slot | undefined}
          onAdded={() => { if (day) router.replace("/meals" as any); else flash("Added to your plan"); }} />
      ) : null}
    </SafeAreaView>
  );
}
