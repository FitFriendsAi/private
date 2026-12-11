/** Photograph a receipt or a fridge/shelf; the AI lists the food, you check it, and it goes in your pantry. */
import { useState } from "react";
import { View, Text, Pressable, ScrollView, Image, TextInput } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMutation } from "@tanstack/react-query";
import { Camera, Check, Images, X } from "lucide-react-native";
import { C } from "@/lib/theme";
import { apiRequest } from "@/lib/api";
import { todayStr } from "@/lib/utils";
import { errText, pickRecipeImages, snapPhoto, useRefreshMeals } from "@/lib/meals";
import { BigButton, Header } from "@/components/meals/bits";
import { PANTRY_CATEGORIES, expiresLabel } from "@shared/meals";

interface Scanned { name: string; brand: string | null; category: string; qty: string | null; expiresOn: string | null; priceCents: number | null }
interface Row extends Scanned { keep: boolean }

const hint = { fontFamily: "Sora", fontSize: 12.5, color: C.muted, lineHeight: 17 } as const;

export default function ScanPantry() {
  const router = useRouter();
  const refresh = useRefreshMeals();
  const { kind: k } = useLocalSearchParams<{ kind?: string }>();
  const kind = k === "shelf" ? "shelf" : "receipt";
  const max = kind === "receipt" ? 3 : 4;
  const today = todayStr();
  const [photos, setPhotos] = useState<string[]>([]);
  const [rows, setRows] = useState<Row[] | null>(null);

  const scan = useMutation({
    mutationFn: () => apiRequest<{ items: Scanned[] }>("POST", "/api/pantry/scan", { kind, images: photos, today }, 120_000),
    onSuccess: r => setRows(r.items.map(i => ({ ...i, keep: true }))),
  });
  const kept = (rows ?? []).filter(r => r.keep && r.name.trim());
  const save = useMutation({
    mutationFn: () => apiRequest("POST", "/api/pantry", {
      items: kept.map(r => ({ name: [r.brand, r.name.trim()].filter(Boolean).join(" ").slice(0, 60), category: r.category, qty: r.qty, expiresOn: r.expiresOn })),
    }),
    onSuccess: () => { refresh.pantry(); router.back(); },
  });
  const update = (n: number, patch: Partial<Row>) => setRows(cur => cur!.map((r, i) => (i === n ? { ...r, ...patch } : r)));
  const total = (rows ?? []).filter(r => r.keep).reduce((s, r) => s + (r.priceCents ?? 0), 0);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top"]}>
      <Header title={kind === "receipt" ? "Scan a receipt" : "Scan your shelf"} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 60, gap: 14 }} keyboardShouldPersistTaps="handled">
        {!rows ? (
          <>
            <Text style={{ fontFamily: "Sora", fontSize: 14, color: C.text2, lineHeight: 20 }}>
              {kind === "receipt"
                ? "Photograph your grocery receipt, flat and well lit. If it's long, add up to 3 photos in order."
                : "Photograph your fridge, freezer or a shelf. Get close enough to read labels. You can add up to 4 photos."}
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
              {photos.map((p, n) => (
                <View key={n}>
                  <Image source={{ uri: p }} style={{ width: 96, height: 96, borderRadius: 14 }} />
                  <Pressable onPress={() => setPhotos(photos.filter((_, i) => i !== n))} hitSlop={6} accessibilityLabel="Remove photo"
                    style={{ position: "absolute", right: -6, top: -6, backgroundColor: C.text, borderRadius: 10, padding: 3 }}><X size={12} color={C.bg} /></Pressable>
                </View>
              ))}
            </View>
            {photos.length < max ? (
              <View style={{ flexDirection: "row", gap: 10 }}>
                <View style={{ flex: 1 }}><BigButton Icon={Camera} outline label="Take photo" onPress={async () => { const p = await snapPhoto(); if (p) setPhotos(c => [...c, p].slice(0, max)); }} /></View>
                <View style={{ flex: 1 }}><BigButton Icon={Images} outline label="Choose photos" onPress={async () => { const p = await pickRecipeImages(max - photos.length); if (p.length) setPhotos(c => [...c, ...p].slice(0, max)); }} /></View>
              </View>
            ) : null}
            <BigButton label={kind === "receipt" ? "Read receipt" : "Find food"} onPress={() => scan.mutate()} busy={scan.isPending} disabled={!photos.length} />
            {scan.isPending ? <Text style={hint}>Reading your photo. This can take up to a minute.</Text> : null}
            {scan.isError ? <Text style={{ ...hint, color: C.danger }}>{errText(scan.error, "Couldn't read that photo.")}</Text> : null}
            <Text style={hint}>Photos are only used to read the list and aren't stored. You'll check everything before it's added.</Text>
          </>
        ) : (
          <>
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text }}>Found {rows.length} {rows.length === 1 ? "item" : "items"}. Untick anything that's wrong, and fix names if needed.</Text>
            <View style={{ backgroundColor: C.card, borderRadius: 16, paddingHorizontal: 14 }}>
              {rows.map((r, n) => {
                const e = expiresLabel(r.expiresOn, today);
                return (
                  <View key={n} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10, borderBottomWidth: n < rows.length - 1 ? 1 : 0, borderBottomColor: C.line, opacity: r.keep ? 1 : 0.4 }}>
                    <Pressable onPress={() => update(n, { keep: !r.keep })} accessibilityRole="checkbox" accessibilityState={{ checked: r.keep }} accessibilityLabel={r.name} hitSlop={8}
                      style={{ width: 24, height: 24, borderRadius: 7, borderWidth: 1.5, borderColor: r.keep ? C.text : C.line, backgroundColor: r.keep ? C.text : "transparent", alignItems: "center", justifyContent: "center" }}>
                      {r.keep ? <Check size={14} color={C.bg} strokeWidth={3} /> : null}
                    </Pressable>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <TextInput value={r.name} onChangeText={t => update(n, { name: t.slice(0, 60) })} accessibilityLabel="Item name"
                        style={{ fontFamily: "Sora-SemiBold", fontSize: 14.5, color: C.text, padding: 0, outlineStyle: "none" } as any} />
                      <Text style={{ fontFamily: "Sora", fontSize: 11.5, color: C.muted, marginTop: 2 }} numberOfLines={1}>
                        {[r.brand, PANTRY_CATEGORIES.find(c => c.key === r.category)?.label, r.qty, e?.label, r.priceCents ? `$${(r.priceCents / 100).toFixed(2)}` : null].filter(Boolean).join(" · ")}
                      </Text>
                    </View>
                  </View>
                );
              })}
            </View>
            {total ? <Text style={hint}>Selected items on the receipt: ${(total / 100).toFixed(2)}</Text> : null}
            {save.isError ? <Text style={{ ...hint, color: C.danger }}>{errText(save.error, "Couldn't add those.")}</Text> : null}
            <BigButton label={kept.length ? `Add ${kept.length} to pantry` : "Nothing selected"} onPress={() => save.mutate()} busy={save.isPending} disabled={!kept.length} />
            <Pressable onPress={() => { setRows(null); setPhotos([]); }} style={{ alignItems: "center", paddingVertical: 6 }}><Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text2, textDecorationLine: "underline" }}>Start over</Text></Pressable>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
