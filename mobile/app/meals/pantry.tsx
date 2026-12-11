/** What you have at home, soonest-to-expire first. */
import { useState } from "react";
import { View, Text, Pressable, ScrollView, ActivityIndicator } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useMutation } from "@tanstack/react-query";
import { Camera, Package, Plus, Receipt, ShoppingCart, Sparkles, Trash2 } from "lucide-react-native";
import { C } from "@/lib/theme";
import { apiRequest } from "@/lib/api";
import { todayStr } from "@/lib/utils";
import { errText, usePantry, useRefreshMeals } from "@/lib/meals";
import { BigButton, Chip, Field, Header, SectionLabel, Sheet } from "@/components/meals/bits";
import { ProductPicker } from "@/components/meals/ProductPicker";
import { PANTRY_CATEGORIES, addDays, expiresLabel, productLabel, type PantryCategory, type PantryItem, type Product } from "@shared/meals";

const KEEPS = [
  { label: "No date", days: null }, { label: "3 days", days: 3 }, { label: "1 week", days: 7 },
  { label: "2 weeks", days: 14 }, { label: "1 month", days: 30 }, { label: "3 months", days: 90 },
] as const;
const emojiOf = (c: PantryCategory) => PANTRY_CATEGORIES.find(x => x.key === c)?.emoji ?? "🛒";

export default function Pantry() {
  const router = useRouter();
  const today = todayStr();
  const { data: items, isLoading, isError } = usePantry();
  const refresh = useRefreshMeals();
  const [editing, setEditing] = useState<PantryItem | "new" | null>(null);
  const soon = (items ?? []).filter(i => expiresLabel(i.expiresOn, today)?.soon && !expiresLabel(i.expiresOn, today)?.gone).length;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top"]}>
      <Header title="Pantry" right={<Pressable onPress={() => router.push("/meals/shopping" as any)} hitSlop={8} accessibilityLabel="Shopping list"><ShoppingCart size={22} color={C.text} strokeWidth={1.75} /></Pressable>} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 140 }}>
        <Text style={{ fontFamily: "Sora", fontSize: 14, color: C.text2, lineHeight: 20, marginBottom: 16 }}>
          Add what you have and we'll suggest meals that use it up, soonest-to-expire first.
        </Text>
        {isLoading ? <ActivityIndicator color={C.text} style={{ marginTop: 40 }} /> : null}
        {isError ? <Text style={{ fontFamily: "Sora", color: C.danger }}>Couldn't load your pantry.</Text> : null}
        {items && !items.length ? (
          <View style={{ alignItems: "center", paddingVertical: 48, gap: 8 }}>
            <Text style={{ fontSize: 44 }}>🥫</Text>
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 16, color: C.text }}>Your pantry is empty</Text>
            <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.muted, textAlign: "center" }}>Add a few things, like eggs, rice or spinach.</Text>
          </View>
        ) : null}

        {items?.length ? <SectionLabel>Expiry countdown</SectionLabel> : null}
        <View style={{ gap: 10 }}>
          {items?.map(i => {
            const e = expiresLabel(i.expiresOn, today);
            return (
              <Pressable key={i.id} onPress={() => setEditing(i)} accessibilityLabel={`${i.name}${e ? `, ${e.label}` : ""}`}
                style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: C.card, borderRadius: 18, padding: 14, opacity: pressed ? 0.7 : 1 })}>
                <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: C.bg, alignItems: "center", justifyContent: "center" }}>
                  <Text style={{ fontSize: 22 }}>{emojiOf(i.category)}</Text>
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text }} numberOfLines={1}>{i.name}</Text>
                  <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, marginTop: 2 }} numberOfLines={1}>
                    {i.product ? `📦 ${productLabel(i.product)}` : PANTRY_CATEGORIES.find(c => c.key === i.category)?.label}{i.qty ? ` · ${i.qty}` : ""}
                  </Text>
                </View>
                {e ? (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    {e.soon ? <Text style={{ fontFamily: "Sora-Bold", fontSize: 14, color: e.gone ? C.danger : C.text }}>!</Text> : null}
                    <View style={{ minWidth: 44, height: 44, borderRadius: 22, backgroundColor: C.bg, alignItems: "center", justifyContent: "center", paddingHorizontal: 8 }}>
                      <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: e.gone ? C.danger : C.text }}>{e.label}</Text>
                    </View>
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      </ScrollView>

      <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 20, paddingBottom: 24, paddingTop: 12, backgroundColor: C.bg, gap: 10 }}>
        {items?.length ? (
          <BigButton Icon={Sparkles} label={soon ? `Cook with what's expiring (${soon})` : "Cook with what I have"} onPress={() => router.push("/meals/generate?pantry=1" as any)} />
        ) : null}
        <View style={{ flexDirection: "row", gap: 10 }}>
          <View style={{ flex: 1 }}><BigButton Icon={Receipt} outline label="Scan receipt" onPress={() => router.push("/meals/scan?kind=receipt" as any)} /></View>
          <View style={{ flex: 1 }}><BigButton Icon={Camera} outline label="Scan shelf" onPress={() => router.push("/meals/scan?kind=shelf" as any)} /></View>
        </View>
        <BigButton Icon={Plus} label="Add to pantry" outline={!!items?.length} onPress={() => setEditing("new")} />
      </View>

      {editing ? <ItemSheet item={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => { refresh.pantry(); setEditing(null); }} today={today} /> : null}
    </SafeAreaView>
  );
}

function ItemSheet({ item, onClose, onSaved, today }: { item: PantryItem | null; onClose: () => void; onSaved: () => void; today: string }) {
  const [name, setName] = useState(item?.name ?? "");
  const [qty, setQty] = useState(item?.qty ?? "");
  const [cat, setCat] = useState<PantryCategory>(item?.category ?? "produce");
  const [days, setDays] = useState<number | null | "keep">(item ? "keep" : null);
  const [product, setProduct] = useState<Product | null>(item?.product ?? null);
  const [finding, setFinding] = useState(false);
  const expiresOn = days === "keep" ? item?.expiresOn ?? null : days == null ? null : addDays(today, days);

  const save = useMutation({
    mutationFn: async () => {
      if (item) return apiRequest("PATCH", `/api/pantry/${item.id}`, { name, qty, category: cat, expiresOn, product });
      // "eggs, rice, spinach" adds three items
      const names = name.split(",").map(s => s.trim()).filter(Boolean);
      return apiRequest("POST", "/api/pantry", { items: names.map(n => ({ name: n, qty: names.length === 1 ? qty : null, category: cat, expiresOn, product: names.length === 1 ? product : null })) });
    },
    onSuccess: onSaved,
  });
  const del = useMutation({ mutationFn: () => apiRequest("POST", "/api/pantry/remove", { ids: [item!.id] }), onSuccess: onSaved });

  return (
    <Sheet open onClose={onClose} title={item ? "Edit item" : "Add to pantry"}>
      <Field value={name} onChangeText={setName} placeholder={item ? "Name" : "e.g. eggs, rice, spinach"} maxLength={item ? 60 : 300} />
      {!item ? <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, marginTop: -6 }}>Separate with commas to add several at once.</Text> : null}
      <Field value={qty} onChangeText={setQty} placeholder="Amount (optional), e.g. 12 or 1 bag" maxLength={30} />
      {product ? (
        <View style={{ backgroundColor: C.card, borderRadius: 14, padding: 14, gap: 4 }}>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text }}>📦 {productLabel(product)}</Text>
          <Text style={{ fontFamily: "Sora", fontSize: 12.5, color: C.muted }}>{Math.round(product.per100g.calories)} kcal · {Math.round(product.per100g.proteinG)}g protein per 100 g</Text>
          <Pressable onPress={() => setProduct(null)}><Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text2, textDecorationLine: "underline" }}>Remove product details</Text></Pressable>
        </View>
      ) : (
        <BigButton Icon={Package} outline label="Scan or find the exact product" onPress={() => setFinding(true)} />
      )}
      <SectionLabel>Type</SectionLabel>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {PANTRY_CATEGORIES.map(c => <Chip key={c.key} small emoji={c.emoji} label={c.label} on={cat === c.key} onPress={() => setCat(c.key)} />)}
      </View>
      <SectionLabel>Use within</SectionLabel>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {item?.expiresOn ? <Chip small label={`Keep ${item.expiresOn}`} on={days === "keep"} onPress={() => setDays("keep")} /> : null}
        {KEEPS.map(k => <Chip key={k.label} small label={k.label} on={days === k.days} onPress={() => setDays(k.days)} />)}
      </View>
      {save.isError ? <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.danger }}>{errText(save.error, "Couldn't save.")}</Text> : null}
      <BigButton label={item ? "Save" : "Add"} onPress={() => save.mutate()} busy={save.isPending} disabled={!name.trim()} />
      {item ? (
        <Pressable onPress={() => del.mutate()} style={{ flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", paddingVertical: 8 }}>
          <Trash2 size={16} color={C.danger} /><Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.danger }}>Remove from pantry</Text>
        </Pressable>
      ) : null}
      {finding ? <ProductPicker open showPantry={false} onClose={() => setFinding(false)} onPick={p => { setProduct(p); if (!name.trim()) setName(p.name); setFinding(false); }} /> : null}
    </Sheet>
  );
}
