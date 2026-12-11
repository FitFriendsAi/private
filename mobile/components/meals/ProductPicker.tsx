/** Choose a real product: scan its barcode, search by name, or pick one from your pantry. */
import { useEffect, useRef, useState } from "react";
import { View, Text, Pressable, ActivityIndicator, Platform } from "react-native";
import { ScanLine, Search } from "lucide-react-native";
import { C } from "@/lib/theme";
import { apiRequest } from "@/lib/api";
import { startLiveScan } from "@/lib/live-scan";
import { errText, usePantry } from "@/lib/meals";
import { Chip, Field, Sheet, BigButton } from "@/components/meals/bits";
import { productFromFacts, productLabel, type FoodFacts, type Product } from "@shared/meals";

type Tab = "scan" | "search" | "pantry";
interface Found extends FoodFacts { id?: number; brand?: string | null }

const toProduct = (f: Found): Product | null => productFromFacts({ ...f, barcode: f.barcode ?? null });

export function ProductPicker({ open, onClose, onPick, showPantry = true, title = "Choose a product" }: {
  open: boolean; onClose: () => void; onPick: (p: Product) => void; showPantry?: boolean; title?: string;
}) {
  const [tab, setTab] = useState<Tab>("scan");
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Found[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [code, setCode] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { data: pantry } = usePantry();
  const withProduct = (pantry ?? []).filter(i => i.product);
  const withoutProduct = (pantry ?? []).filter(i => !i.product);

  useEffect(() => {
    if (tab !== "search") return;
    if (timer.current) clearTimeout(timer.current);
    if (q.trim().length < 2) { setResults([]); return; }
    timer.current = setTimeout(async () => {
      setBusy(true); setErr("");
      try { setResults(await apiRequest<Found[]>("GET", `/api/food/search?q=${encodeURIComponent(q.trim())}`, undefined, 20_000)); }
      catch (e) { setErr(errText(e, "Search failed.")); }
      finally { setBusy(false); }
    }, 350);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [q, tab]);

  const pick = (f: Found) => {
    const p = toProduct(f);
    if (!p) { setErr("That product doesn't list its serving size in grams, so we can't scale it. Try another."); return; }
    onPick(p);
  };
  const lookup = async (raw: string) => {
    const c = raw.trim();
    if (!/^\d{6,20}$/.test(c)) { setErr("Enter the digits under the barcode."); return; }
    setBusy(true); setErr("");
    try { pick({ ...(await apiRequest<Found>("GET", `/api/food/barcode/${encodeURIComponent(c)}`, undefined, 20_000)), barcode: c }); }
    catch { setErr("Product not found. Try the digits again, or search by name."); }
    finally { setBusy(false); }
  };
  const scan = async () => {
    setErr("");
    if (Platform.OS !== "web") { setErr("Type the barcode digits below."); return; }
    const r = await startLiveScan({ mode: "barcode" });
    if (r.type === "barcode") await lookup(r.code);
    else if (r.type === "fallback") setErr("The camera isn't available. Type the barcode digits below.");
  };

  const tabs: [Tab, string][] = [["scan", "Scan"], ["search", "Search"], ...(showPantry ? [["pantry", "Pantry"] as [Tab, string]] : [])];
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <View style={{ flexDirection: "row", gap: 8 }}>
        {tabs.map(([k, l]) => <Chip key={k} small label={l} on={tab === k} onPress={() => { setTab(k); setErr(""); }} />)}
      </View>

      {tab === "scan" ? (
        <View style={{ gap: 12 }}>
          <BigButton Icon={ScanLine} label="Scan a barcode" onPress={scan} busy={busy} />
          <Text style={{ fontFamily: "Sora", fontSize: 12.5, color: C.muted, textAlign: "center" }}>or type the digits</Text>
          <Field value={code} onChangeText={t => setCode(t.replace(/[^0-9]/g, ""))} placeholder="e.g. 0123456789012" keyboardType="number-pad" maxLength={20} />
          <BigButton outline label="Look up" onPress={() => lookup(code)} busy={busy} disabled={code.length < 6} />
        </View>
      ) : null}

      {tab === "search" ? (
        <View style={{ gap: 10 }}>
          <Field value={q} onChangeText={setQ} placeholder="Search products, e.g. Fage Greek yogurt" maxLength={60} />
          {busy ? <ActivityIndicator color={C.text} /> : null}
          {results.slice(0, 20).map((f, n) => (
            <Pressable key={f.id ?? n} onPress={() => pick(f)} style={({ pressed }) => ({ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.line, opacity: pressed ? 0.6 : 1 })}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14.5, color: C.text }} numberOfLines={2}>{f.name}</Text>
              <Text style={{ fontFamily: "Sora", fontSize: 12.5, color: C.muted, marginTop: 2 }} numberOfLines={1}>
                {f.brand ? `${f.brand} · ` : ""}{Math.round(f.calories)} kcal per {f.servingSizeG} g
              </Text>
            </Pressable>
          ))}
          {!busy && q.trim().length >= 2 && !results.length && !err ? <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.muted, textAlign: "center" }}>Nothing found. Try fewer words.</Text> : null}
        </View>
      ) : null}

      {tab === "pantry" ? (
        <View style={{ gap: 8 }}>
          {!pantry?.length ? <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.muted }}>Your pantry is empty.</Text> : null}
          {withProduct.map(i => (
            <Pressable key={i.id} onPress={() => onPick(i.product!)} style={({ pressed }) => ({ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.line, opacity: pressed ? 0.6 : 1 })}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14.5, color: C.text }}>{productLabel(i.product!)}</Text>
              <Text style={{ fontFamily: "Sora", fontSize: 12.5, color: C.muted, marginTop: 2 }}>{Math.round(i.product!.per100g.calories)} kcal per 100 g{i.qty ? ` · ${i.qty}` : ""}</Text>
            </Pressable>
          ))}
          {withoutProduct.length ? (
            <>
              <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, marginTop: 10 }}>Added by name only. Tap to find the exact product.</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {withoutProduct.map(i => <Chip key={i.id} small label={i.name} onPress={() => { setQ(i.name); setTab("search"); }} />)}
              </View>
            </>
          ) : null}
        </View>
      ) : null}

      {err ? <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}><Search size={14} color={C.danger} /><Text style={{ flex: 1, fontFamily: "Sora", fontSize: 13, color: C.danger }}>{err}</Text></View> : null}
    </Sheet>
  );
}
