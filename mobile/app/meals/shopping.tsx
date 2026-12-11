/** Your shopping list: built from the meal plan, grouped by aisle, ticked off in the shop and moved into the pantry. */
import { useState } from "react";
import { View, Text, Pressable, ScrollView, ActivityIndicator, Linking } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, Check, ExternalLink, Plus, ScanLine, ShoppingBag, ShoppingCart, Trash2 } from "lucide-react-native";
import { MealIcon } from "@/components/meals/icons";
import { C } from "@/lib/theme";
import { apiRequest } from "@/lib/api";
import { todayStr } from "@/lib/utils";
import { SHOPPING_KEY, errText, useRefreshMeals, useShopping } from "@/lib/meals";
import { BigButton, Chip, Field, Header, SectionLabel, Sheet } from "@/components/meals/bits";
import { ProductPicker } from "@/components/meals/ProductPicker";
import { PANTRY_CATEGORIES, addDays, productLabel, weekStart } from "@shared/meals";
import { AISLE_ORDER, type ShoppingItem } from "@shared/shopping";

const hint = { fontFamily: "Sora", fontSize: 12.5, color: C.muted, lineHeight: 17 } as const;
const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;
const aisleLabel = (k: string) => PANTRY_CATEGORIES.find(c => c.key === k);

export default function Shopping() {
  const qc = useQueryClient();
  const refresh = useRefreshMeals();
  const { data: items, isLoading, isError } = useShopping();
  const [name, setName] = useState("");
  const [store, setStore] = useState<string | null>(null);
  const [editing, setEditing] = useState<ShoppingItem | null>(null);
  const [scanning, setScanning] = useState(false);
  const [note, setNote] = useState("");
  const put = (list: ShoppingItem[]) => { qc.setQueryData(SHOPPING_KEY, list); setInstacartUrl(null); };
  const { data: hands } = useQuery<{ instacart: boolean }>({ queryKey: ["/api/shopping/stores"], queryFn: () => apiRequest("GET", "/api/shopping/stores"), staleTime: 10 * 60_000 });
  const [instacartUrl, setInstacartUrl] = useState<string | null>(null);
  // Phones and browsers only open a link from a direct tap, so the page is created first and opened by a second tap
  const toInstacart = useMutation({
    mutationFn: () => apiRequest<{ url: string; count: number }>("POST", "/api/shopping/instacart", undefined, 30_000),
    onSuccess: r => setInstacartUrl(r.url),
  });

  const add = useMutation({
    mutationFn: (rows: { name: string; store?: string | null }[]) => apiRequest<ShoppingItem[]>("POST", "/api/shopping", { items: rows.map(r => ({ ...r, store: r.store ?? store })) }),
    onSuccess: put,
  });
  const fromPlan = useMutation({
    mutationFn: () => { const t = todayStr(); return apiRequest<{ added: number; items: ShoppingItem[] }>("POST", "/api/shopping/from-plan", { from: t, to: addDays(weekStart(t), 6) }); },
    onSuccess: r => { put(r.items); setNote(r.added ? `Added ${r.added} from this week's meals.` : "Nothing new to add: the pantry and your list already cover this week's meals."); },
  });
  const tick = useMutation({
    mutationFn: (i: ShoppingItem) => apiRequest<ShoppingItem>("PATCH", `/api/shopping/${i.id}`, { checked: !i.checked }),
    onMutate: i => { setInstacartUrl(null); qc.setQueryData<ShoppingItem[]>(SHOPPING_KEY, cur => (cur ?? []).map(x => (x.id === i.id ? { ...x, checked: !x.checked } : x))); },
    onSettled: () => qc.invalidateQueries({ queryKey: SHOPPING_KEY }),
  });
  const bought = useMutation({
    mutationFn: () => apiRequest<{ moved: number; items: ShoppingItem[] }>("POST", "/api/shopping/bought"),
    onSuccess: r => { put(r.items); refresh.pantry(); setNote(`Moved ${r.moved} to your pantry.`); },
  });
  const clear = useMutation({
    mutationFn: () => apiRequest<ShoppingItem[]>("POST", "/api/shopping/remove", { ids: (items ?? []).filter(i => i.checked).map(i => i.id) }),
    onSuccess: put,
  });

  const stores = [...new Set((items ?? []).map(i => i.store).filter((s): s is string => !!s))];
  const shown = (items ?? []).filter(i => store == null || i.store === store);
  const todo = shown.filter(i => !i.checked);
  const done = shown.filter(i => i.checked);
  const aisles = AISLE_ORDER.filter(k => todo.some(i => i.category === k));
  const est = todo.reduce((s, i) => s + (i.priceCents ?? 0), 0);
  const submit = () => { const n = name.trim(); if (!n) return; add.mutate([{ name: n }]); setName(""); setNote(""); };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top"]}>
      <Header title="Shopping list" />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 140, gap: 14 }} keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
          <View style={{ flex: 1 }}>
            <Field value={name} onChangeText={setName} placeholder={store ? `Add to ${store}` : "Add an item"} maxLength={60} />
          </View>
          <Pressable onPress={submit} disabled={!name.trim()} accessibilityLabel="Add item" style={{ width: 50, height: 50, borderRadius: 14, backgroundColor: C.text, alignItems: "center", justifyContent: "center", opacity: name.trim() ? 1 : 0.35 }}>
            <Plus size={22} color={C.bg} />
          </Pressable>
          <Pressable onPress={() => setScanning(true)} accessibilityLabel="Scan or find a product" style={{ width: 50, height: 50, borderRadius: 14, backgroundColor: C.card, alignItems: "center", justifyContent: "center" }}>
            <ScanLine size={22} color={C.text} />
          </Pressable>
        </View>
        {add.isError ? <Text style={{ ...hint, color: C.danger }}>{errText(add.error, "Couldn't add that.")}</Text> : null}

        <BigButton Icon={CalendarDays} outline label="Add what this week's meals need" onPress={() => fromPlan.mutate()} busy={fromPlan.isPending} />
        {fromPlan.isError ? <Text style={{ ...hint, color: C.danger }}>{errText(fromPlan.error, "Couldn't build the list.")}</Text> : null}
        {note ? <Text style={hint}>{note}</Text> : null}

        {hands?.instacart && todo.length ? (
          <View style={{ gap: 6 }}>
            {instacartUrl && !toInstacart.isPending ? (
              <BigButton Icon={ExternalLink} label="Open Instacart" onPress={() => Linking.openURL(instacartUrl)} />
            ) : (
              <BigButton Icon={ShoppingBag} outline label="Send list to Instacart" onPress={() => { setInstacartUrl(null); toInstacart.mutate(); }} busy={toInstacart.isPending} />
            )}
            {toInstacart.isError ? <Text style={{ ...hint, color: C.danger }}>{errText(toInstacart.error, "Couldn't reach Instacart.")}</Text> : null}
            <Text style={hint}>{instacartUrl ? "Pick your store there, check the matches and add them to your cart. Change your list here and send it again." : "Choose a store on Instacart, add the matching products to a cart and check out. Only your item names and amounts are sent."}</Text>
          </View>
        ) : null}

        {stores.length ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <Chip small label="All stores" on={store == null} onPress={() => setStore(null)} />
            {stores.map(s => <Chip key={s} small label={s} on={store === s} onPress={() => setStore(s)} />)}
          </View>
        ) : null}

        {isLoading ? <ActivityIndicator color={C.text} style={{ marginTop: 30 }} /> : null}
        {isError ? <Text style={{ fontFamily: "Sora", color: C.danger }}>Couldn't load your list.</Text> : null}
        {items && !items.length ? (
          <View style={{ alignItems: "center", paddingVertical: 40, gap: 8 }}>
            <ShoppingCart size={44} color={C.muted} strokeWidth={1.25} />
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 16, color: C.text }}>Your list is empty</Text>
            <Text style={{ ...hint, textAlign: "center" }}>Add items above, or let your planned meals fill it in.</Text>
          </View>
        ) : null}

        {aisles.map(k => (
          <View key={k} style={{ gap: 6 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <View style={{ marginBottom: 10 }}><MealIcon name={k} size={14} color={C.muted} /></View>
              <SectionLabel>{aisleLabel(k)?.label ?? ""}</SectionLabel>
            </View>
            <View style={{ backgroundColor: C.card, borderRadius: 16, paddingHorizontal: 14 }}>
              {todo.filter(i => i.category === k).map((i, n, all) => <Row key={i.id} i={i} last={n === all.length - 1} onTick={() => tick.mutate(i)} onEdit={() => setEditing(i)} />)}
            </View>
          </View>
        ))}
        {est ? <Text style={hint}>Estimated total of priced items: {money(est)}</Text> : null}

        {done.length ? (
          <View style={{ gap: 6 }}>
            <SectionLabel>{`In the basket (${done.length})`}</SectionLabel>
            <View style={{ backgroundColor: C.card, borderRadius: 16, paddingHorizontal: 14 }}>
              {done.map((i, n) => <Row key={i.id} i={i} last={n === done.length - 1} onTick={() => tick.mutate(i)} onEdit={() => setEditing(i)} />)}
            </View>
            {bought.isError ? <Text style={{ ...hint, color: C.danger }}>{errText(bought.error, "Couldn't move those.")}</Text> : null}
          </View>
        ) : null}
      </ScrollView>

      {done.length ? (
        <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 20, paddingBottom: 24, paddingTop: 12, backgroundColor: C.bg, gap: 10 }}>
          <BigButton label={`Move ${done.length} bought to pantry`} onPress={() => bought.mutate()} busy={bought.isPending} />
          <Pressable onPress={() => clear.mutate()} style={{ alignItems: "center" }}><Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13.5, color: C.text2, textDecorationLine: "underline" }}>Just clear them</Text></Pressable>
        </View>
      ) : null}

      {editing ? <EditSheet item={editing} onClose={() => setEditing(null)} onSaved={l => { put(l); setEditing(null); }} /> : null}
      {scanning ? <ProductPicker open showPantry={false} onClose={() => setScanning(false)} title="Add a product" onPick={p => { add.mutate([{ name: productLabel(p) }]); setScanning(false); }} /> : null}
    </SafeAreaView>
  );
}

function Row({ i, last, onTick, onEdit }: { i: ShoppingItem; last: boolean; onTick: () => void; onEdit: () => void }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 11, borderBottomWidth: last ? 0 : 1, borderBottomColor: C.line }}>
      <Pressable onPress={onTick} hitSlop={8} accessibilityRole="checkbox" accessibilityState={{ checked: i.checked }} accessibilityLabel={i.name}
        style={{ width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, borderColor: i.checked ? C.text : C.line, backgroundColor: i.checked ? C.text : "transparent", alignItems: "center", justifyContent: "center" }}>
        {i.checked ? <Check size={15} color={C.bg} strokeWidth={3} /> : null}
      </Pressable>
      <Pressable onPress={onEdit} style={{ flex: 1, minWidth: 0 }} accessibilityLabel={`Edit ${i.name}`}>
        <Text style={{ fontFamily: "Sora-Medium", fontSize: 15, color: C.text, textDecorationLine: i.checked ? "line-through" : "none", opacity: i.checked ? 0.5 : 1 }} numberOfLines={1}>{i.name}</Text>
        {i.qty || i.store || i.priceCents ? (
          <Text style={{ fontFamily: "Sora", fontSize: 11.5, color: C.muted, marginTop: 2 }} numberOfLines={1}>{[i.qty, i.store, i.priceCents ? money(i.priceCents) : null].filter(Boolean).join(" · ")}</Text>
        ) : null}
      </Pressable>
    </View>
  );
}

function EditSheet({ item, onClose, onSaved }: { item: ShoppingItem; onClose: () => void; onSaved: (l: ShoppingItem[]) => void }) {
  const [name, setName] = useState(item.name);
  const [qty, setQty] = useState(item.qty ?? "");
  const [store, setStore] = useState(item.store ?? "");
  const [price, setPrice] = useState(item.priceCents ? (item.priceCents / 100).toFixed(2) : "");
  const [cat, setCat] = useState(item.category);
  const save = useMutation({
    mutationFn: async () => {
      await apiRequest("PATCH", `/api/shopping/${item.id}`, { name, qty, store, category: cat, priceCents: price ? Math.round(Number(price) * 100) : null });
      return apiRequest<ShoppingItem[]>("GET", "/api/shopping");
    },
    onSuccess: onSaved,
  });
  const del = useMutation({ mutationFn: () => apiRequest<ShoppingItem[]>("POST", "/api/shopping/remove", { ids: [item.id] }), onSuccess: onSaved });
  return (
    <Sheet open onClose={onClose} title="Edit item">
      <Field value={name} onChangeText={setName} placeholder="Item" maxLength={60} />
      <View style={{ flexDirection: "row", gap: 10 }}>
        <View style={{ flex: 1 }}><Field value={qty} onChangeText={setQty} placeholder="Amount" maxLength={30} /></View>
        <View style={{ flex: 1 }}><Field value={price} onChangeText={t => setPrice(t.replace(/[^0-9.]/g, "").slice(0, 7))} placeholder="Price, $" keyboardType="decimal-pad" /></View>
      </View>
      <Field value={store} onChangeText={setStore} placeholder="Store (optional), e.g. Costco" maxLength={30} />
      <SectionLabel>Aisle</SectionLabel>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {PANTRY_CATEGORIES.map(c => <Chip key={c.key} small icon={c.icon} label={c.label} on={cat === c.key} onPress={() => setCat(c.key)} />)}
      </View>
      {save.isError || del.isError ? <Text style={{ ...hint, color: C.danger }}>{errText(save.error ?? del.error, "Couldn't save.")}</Text> : null}
      <BigButton label="Save" onPress={() => save.mutate()} busy={save.isPending} disabled={!name.trim()} />
      <Pressable onPress={() => del.mutate()} style={{ flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", paddingVertical: 8 }}>
        <Trash2 size={16} color={C.danger} /><Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.danger }}>Remove item</Text>
      </Pressable>
    </Sheet>
  );
}
