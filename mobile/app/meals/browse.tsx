/** Recipes: what others shared, what you made, and what you saved. */
import { useState } from "react";
import { View, Text, Pressable, ScrollView, ActivityIndicator, TextInput, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Plus, Search, Sparkles, Bookmark } from "lucide-react-native";
import { Utensils } from "lucide-react-native";
import { C } from "@/lib/theme";
import { useRecipes } from "@/lib/meals";
import { Chip, Header, Thumb } from "@/components/meals/bits";
import type { RecipeCard } from "@shared/meals";

const SCOPES = [{ key: "community", label: "Community" }, { key: "mine", label: "Mine" }, { key: "saved", label: "Saved" }] as const;
const TAGS = ["quick", "high protein", "vegetarian", "low-carb", "meal prep", "gluten-free"];

export default function Browse() {
  const router = useRouter();
  const { day, slot } = useLocalSearchParams<{ day?: string; slot?: string }>();
  const pass = day ? `?day=${day}&slot=${slot ?? ""}` : "";
  const [scope, setScope] = useState<"community" | "mine" | "saved">("community");
  const [q, setQ] = useState("");
  const [tag, setTag] = useState("");
  const [sort, setSort] = useState<"new" | "popular">("popular");
  const { data, isLoading, isError } = useRecipes(scope, q, tag, sort);
  const { width } = useWindowDimensions();
  const cardW = (Math.min(width, 560) - 40 - 12) / 2;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top"]}>
      <Header title="Recipes" right={
        <>
          <Pressable onPress={() => router.push(`/meals/generate${pass}` as any)} hitSlop={8} accessibilityLabel="Make one for me"><Sparkles size={22} color={C.text} strokeWidth={1.75} /></Pressable>
          <Pressable onPress={() => router.push("/meals/new" as any)} hitSlop={8} accessibilityLabel="New recipe"><Plus size={24} color={C.text} strokeWidth={1.75} /></Pressable>
        </>
      } />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 60 }}>
        <View style={{ flexDirection: "row", backgroundColor: C.card, borderRadius: 14, padding: 4, marginBottom: 14 }}>
          {SCOPES.map(s => (
            <Pressable key={s.key} onPress={() => setScope(s.key)} style={{ flex: 1, paddingVertical: 9, borderRadius: 11, alignItems: "center", backgroundColor: scope === s.key ? C.text : "transparent" }}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: scope === s.key ? C.bg : C.text2 }}>{s.label}</Text>
            </Pressable>
          ))}
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: C.card, borderRadius: 14, paddingHorizontal: 14, height: 46, marginBottom: 12 }}>
          <Search size={18} color={C.muted} />
          <TextInput value={q} onChangeText={setQ} placeholder="Search recipes" placeholderTextColor={C.muted} maxLength={60}
            style={{ flex: 1, fontFamily: "Sora", fontSize: 15, color: C.text, outlineStyle: "none" } as any} />
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: 14 }}>
          {scope === "community" ? <Chip small label={sort === "popular" ? "Most saved" : "Newest"} on onPress={() => setSort(sort === "popular" ? "new" : "popular")} /> : null}
          {TAGS.map(t => <Chip key={t} small label={t} on={tag === t} onPress={() => setTag(tag === t ? "" : t)} />)}
        </ScrollView>

        {isLoading ? <ActivityIndicator color={C.text} style={{ marginTop: 40 }} /> : null}
        {isError ? <Text style={{ fontFamily: "Sora", color: C.danger, textAlign: "center", marginTop: 30 }}>Couldn't load recipes.</Text> : null}
        {data && !data.length ? <Empty scope={scope} filtered={!!(q || tag)} onMake={() => router.push(`/meals/generate${pass}` as any)} /> : null}
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
          {data?.map(r => <Card key={r.id} r={r} w={cardW} onPress={() => router.push(`/meals/recipe/${r.id}${pass}` as any)} />)}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function Card({ r, w, onPress }: { r: RecipeCard; w: number; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => ({ width: w, opacity: pressed ? 0.7 : 1 })} accessibilityLabel={r.title}>
      <Thumb photoUrl={r.photoUrl} size={w} radius={18} />
      {r.saved ? <View style={{ position: "absolute", right: 8, top: 8, backgroundColor: C.bg, borderRadius: 999, padding: 6 }}><Bookmark size={13} color={C.text} fill={C.text} /></View> : null}
      <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14.5, color: C.text, marginTop: 8, lineHeight: 19 }} numberOfLines={2}>{r.title}</Text>
      <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, marginTop: 3 }} numberOfLines={1}>
        {r.calories} kcal · {Math.round(r.proteinG)}g protein{r.minutes ? ` · ${r.minutes}m` : ""}
      </Text>
      {!r.mine ? <Text style={{ fontFamily: "Sora", fontSize: 11.5, color: C.muted, marginTop: 2 }} numberOfLines={1}>by {r.author.name}</Text> : null}
    </Pressable>
  );
}

function Empty({ scope, filtered, onMake }: { scope: string; filtered: boolean; onMake: () => void }) {
  const text = filtered ? "Nothing matches that. Try different words." : scope === "community" ? "No shared recipes yet. Make one and share it." : scope === "saved" ? "Tap the bookmark on a recipe to keep it here." : "You haven't made any recipes yet.";
  return (
    <View style={{ alignItems: "center", paddingVertical: 40, gap: 12 }}>
      <Utensils size={40} color={C.muted} strokeWidth={1.25} />
      <Text style={{ fontFamily: "Sora", fontSize: 14, color: C.muted, textAlign: "center" }}>{text}</Text>
      {!filtered ? <Chip label="Make one for me" icon="sparkles" onPress={onMake} /> : null}
    </View>
  );
}
