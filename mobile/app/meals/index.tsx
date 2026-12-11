/** Meal plan: plan the week, see projected macros and weight change, log meals as you eat them. */
import { useEffect, useState } from "react";
import { View, Text, Pressable, ScrollView, ActivityIndicator } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { BookOpen, ChevronLeft, ChevronRight, Plus, Refrigerator, ShoppingCart, SlidersHorizontal, Sparkles } from "lucide-react-native";
import { Container } from "lucide-react-native";
import { C } from "@/lib/theme";
import { apiRequest } from "@/lib/api";
import { todayStr } from "@/lib/utils";
import { errText, macroLine, usePantry, usePrefs, useRefreshMeals, useWeekPlan } from "@/lib/meals";
import { BigButton, Header, SectionLabel, Sheet, Stepper, Thumb, dayLabel } from "@/components/meals/bits";
import { FULL_DAY_SHARE, SLOTS, SLOT_LABEL, addDays, expiresLabel, weekStart, type PlanDay, type PlanEntry, type Slot } from "@shared/meals";

const monthDay = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
const LETTER = ["M", "T", "W", "T", "F", "S", "S"];

export default function MealPlan() {
  const router = useRouter();
  const qc = useQueryClient();
  const refresh = useRefreshMeals();
  const today = todayStr();
  const [start, setStart] = useState(weekStart(today));
  const [day, setDay] = useState(today);
  const [adding, setAdding] = useState<Slot | null>(null);
  const [editing, setEditing] = useState<PlanEntry | null>(null);
  const { data: plan, isLoading, isError } = useWeekPlan(start, today);
  const { data: prefs } = usePrefs();
  const { data: pantry } = usePantry();

  // First visit: set up diet and allergies
  useEffect(() => { if (prefs && !prefs.done) router.replace("/meals/prefs?first=1" as any); }, [prefs, router]);

  const move = (weeks: number) => { const s = addDays(start, weeks * 7); setStart(s); setDay(s === weekStart(today) ? today : s); };
  const sel: PlanDay | undefined = plan?.days.find(d => d.day === day) ?? plan?.days[0];
  const soon = (pantry ?? []).filter(i => { const e = expiresLabel(i.expiresOn, today); return e?.soon && !e.gone; }).length;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top"]}>
      <Header title="Meal plan" right={
        <>
          <Pressable onPress={() => router.push("/meals/shopping" as any)} hitSlop={8} accessibilityLabel="Shopping list"><ShoppingCart size={22} color={C.text} strokeWidth={1.75} /></Pressable>
          <Pressable onPress={() => router.push("/meals/pantry" as any)} hitSlop={8} accessibilityLabel="Pantry"><Refrigerator size={22} color={C.text} strokeWidth={1.75} /></Pressable>
          <Pressable onPress={() => router.push("/meals/browse" as any)} hitSlop={8} accessibilityLabel="Recipes"><BookOpen size={22} color={C.text} strokeWidth={1.75} /></Pressable>
          <Pressable onPress={() => router.push("/meals/prefs" as any)} hitSlop={8} accessibilityLabel="Food preferences"><SlidersHorizontal size={21} color={C.text} strokeWidth={1.75} /></Pressable>
        </>
      } />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 60, gap: 18 }}>
        {/* Week */}
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Pressable onPress={() => move(-1)} hitSlop={10} accessibilityLabel="Previous week"><ChevronLeft size={24} color={C.text} /></Pressable>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 16, color: C.text }}>{monthDay(start)} – {monthDay(addDays(start, 6))}</Text>
          <Pressable onPress={() => move(1)} hitSlop={10} accessibilityLabel="Next week"><ChevronRight size={24} color={C.text} /></Pressable>
        </View>
        <View style={{ flexDirection: "row", gap: 6 }}>
          {Array.from({ length: 7 }, (_, i) => addDays(start, i)).map((d, i) => {
            const on = d === sel?.day;
            const planned = plan?.days[i]?.entries.length;
            return (
              <Pressable key={d} onPress={() => setDay(d)} accessibilityLabel={dayLabel(d, today)} accessibilityState={{ selected: on }}
                style={{ flex: 1, alignItems: "center", paddingVertical: 10, borderRadius: 16, backgroundColor: on ? C.text : C.card }}>
                <Text style={{ fontFamily: "Sora-Medium", fontSize: 11, color: on ? C.bg : C.muted }}>{LETTER[i]}</Text>
                <Text style={{ fontFamily: "Sora-Bold", fontSize: 16, color: on ? C.bg : C.text, marginTop: 2 }}>{Number(d.slice(8))}</Text>
                <View style={{ width: 5, height: 5, borderRadius: 3, marginTop: 5, backgroundColor: planned ? (on ? C.bg : C.text) : "transparent" }} />
              </Pressable>
            );
          })}
        </View>

        {isLoading ? <ActivityIndicator color={C.text} style={{ marginTop: 30 }} /> : null}
        {isError ? <Text style={{ fontFamily: "Sora", color: C.danger, textAlign: "center" }}>Couldn't load your plan.</Text> : null}

        {plan && sel ? (
          <>
            {/* Day totals vs targets */}
            <View style={{ backgroundColor: C.card, borderRadius: 20, padding: 18, gap: 12 }}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text }}>{dayLabel(sel.day, today)} · planned</Text>
              <Bar label="Calories" value={sel.calories} target={plan.target?.calories} unit="kcal" />
              <Bar label="Protein" value={sel.proteinG} target={plan.target?.proteinG} unit="g" />
              <View style={{ flexDirection: "row", gap: 18 }}>
                <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.text2 }}>Carbs {Math.round(sel.carbsG)}g{plan.target ? ` / ${Math.round(plan.target.carbsG)}` : ""}</Text>
                <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.text2 }}>Fat {Math.round(sel.fatG)}g{plan.target ? ` / ${Math.round(plan.target.fatG)}` : ""}</Text>
              </View>
            </View>

            {/* Meals */}
            <View style={{ gap: 12 }}>
              {SLOTS.map(slot => {
                const es = sel.entries.filter(e => e.slot === slot);
                return (
                  <View key={slot} style={{ gap: 8 }}>
                    <SectionLabel>{SLOT_LABEL[slot]}</SectionLabel>
                    {es.map(e => (
                      <Pressable key={e.id} onPress={() => setEditing(e)} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 14, opacity: pressed ? 0.7 : 1 })} accessibilityLabel={e.title}>
                        <Thumb photoUrl={e.photoUrl} size={64} radius={14} />
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text }} numberOfLines={2}>{e.title}</Text>
                          <Text style={{ fontFamily: "Sora", fontSize: 12.5, color: C.muted, marginTop: 3 }}>{macroLine(e)}{e.servings !== 1 ? ` · ${e.servings} servings` : ""}</Text>
                          {e.loggedAt ? <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: C.text2, marginTop: 3 }}>✓ In your food log</Text> : null}
                        </View>
                      </Pressable>
                    ))}
                    <Pressable onPress={() => setAdding(slot)} accessibilityLabel={`Add ${SLOT_LABEL[slot].toLowerCase()}`}
                      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 16, borderWidth: 1.5, borderStyle: "dashed", borderColor: C.line, opacity: pressed ? 0.6 : 1 })}>
                      <Plus size={18} color={C.text2} /><Text style={{ fontFamily: "Sora-Medium", fontSize: 14, color: C.text2 }}>Add {SLOT_LABEL[slot].toLowerCase()}</Text>
                    </Pressable>
                  </View>
                );
              })}
            </View>

            {/* Week projection */}
            <Projection plan={plan} />

            {/* Pantry nudge */}
            <Pressable onPress={() => router.push((pantry?.length ? "/meals/generate?pantry=1" : "/meals/pantry") as any)}
              style={{ flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: C.card, borderRadius: 18, padding: 16 }}>
              <Container size={28} color={C.text} strokeWidth={1.5} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text }}>{pantry?.length ? (soon ? `${soon} ${soon === 1 ? "item expires" : "items expire"} soon` : "Cook with what you have") : "Add what's in your pantry"}</Text>
                <Text style={{ fontFamily: "Sora", fontSize: 12.5, color: C.muted, marginTop: 2 }}>{pantry?.length ? "Get meals that use it up" : "We'll suggest meals that use it"}</Text>
              </View>
              <ChevronRight size={20} color={C.muted} />
            </Pressable>
          </>
        ) : null}
      </ScrollView>

      {adding && sel ? (
        <Sheet open onClose={() => setAdding(null)} title={`${SLOT_LABEL[adding]} · ${dayLabel(sel.day, today)}`}>
          <BigButton Icon={BookOpen} label="Choose a recipe" onPress={() => { const s = adding; setAdding(null); router.push(`/meals/browse?day=${sel.day}&slot=${s}` as any); }} />
          <BigButton Icon={Sparkles} outline label="Make one for me" onPress={() => { const s = adding; setAdding(null); router.push(`/meals/generate?day=${sel.day}&slot=${s}` as any); }} />
        </Sheet>
      ) : null}
      {editing ? <EntrySheet entry={editing} onClose={() => setEditing(null)} onChanged={() => { refresh.plan(); qc.invalidateQueries({ queryKey: ["/api/food-log"] }); }} /> : null}
    </SafeAreaView>
  );
}

function Bar({ label, value, target, unit }: { label: string; value: number; target?: number; unit: string }) {
  const pct = target ? Math.min(1, value / target) : 0;
  const over = !!target && value > target * 1.05;
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: C.text2 }}>{label}</Text>
        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: over ? C.danger : C.text }}>
          {Math.round(value)}{target ? ` / ${Math.round(target)}` : ""} {unit}
        </Text>
      </View>
      <View style={{ height: 8, borderRadius: 4, backgroundColor: C.line, overflow: "hidden" }}>
        <View style={{ width: `${pct * 100}%`, height: 8, borderRadius: 4, backgroundColor: over ? C.danger : C.text }} />
      </View>
    </View>
  );
}

function Projection({ plan }: { plan: NonNullable<ReturnType<typeof useWeekPlan>["data"]> }) {
  const planned = plan.days.filter(d => d.calories > 0);
  const avg = planned.length ? Math.round(planned.reduce((s, d) => s + d.calories, 0) / planned.length) : 0;
  const partial = planned.length - plan.projectedDays;
  const max = Math.max(plan.target?.calories ?? 0, plan.tdee ?? 0, ...plan.days.map(d => d.calories), 1);
  const lb = plan.projectedLb;
  const big = lb == null ? "–" : `${lb > 0 ? "+" : lb < 0 ? "−" : ""}${Math.abs(lb).toFixed(2)} lb`;

  return (
    <View style={{ backgroundColor: C.card, borderRadius: 20, padding: 18, gap: 14 }}>
      <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text }}>Where this week is heading</Text>
      <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 12 }}>
        <Text style={{ fontFamily: "Sora-Bold", fontSize: 34, color: C.text, letterSpacing: -1 }}>{big}</Text>
        <Text style={{ flex: 1, fontFamily: "Sora", fontSize: 12.5, color: C.muted, paddingBottom: 6, lineHeight: 17 }}>
          {lb == null ? (plan.tdee ? "Plan most of a day's meals to see it" : "Add your height, birth date and weight to see it") : `from ${plan.projectedDays} well-planned ${plan.projectedDays === 1 ? "day" : "days"}, if you eat it as written. A rough estimate.`}
        </Text>
      </View>

      <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8, height: 90 }}>
        {plan.days.map((d, i) => (
          <View key={d.day} style={{ flex: 1, alignItems: "center", justifyContent: "flex-end", height: 90 }}>
            <View style={{ width: "100%", height: Math.max(3, (d.calories / max) * 76), borderRadius: 6, backgroundColor: d.calories ? C.text : C.line }} />
            <Text style={{ fontFamily: "Sora", fontSize: 10.5, color: C.muted, marginTop: 4 }}>{LETTER[i]}</Text>
          </View>
        ))}
      </View>
      <Text style={{ fontFamily: "Sora", fontSize: 12.5, color: C.text2, lineHeight: 18 }}>
        {planned.length ? `Planned average ${avg.toLocaleString()} kcal/day` : "Nothing planned yet"}
        {plan.tdee ? ` · your maintenance is about ${plan.tdee.toLocaleString()}` : ""}
        {plan.target ? ` · goal ${Math.round(plan.target.calories).toLocaleString()}` : ""}
      </Text>
      {partial > 0 && plan.tdee ? <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, lineHeight: 17 }}>{partial === 1 ? "One day isn't" : `${partial} days aren't`} counted yet: a day counts once it has about {Math.round(FULL_DAY_SHARE * 100)}% of your maintenance calories planned.</Text> : null}
    </View>
  );
}

function EntrySheet({ entry, onClose, onChanged }: { entry: PlanEntry; onClose: () => void; onChanged: () => void }) {
  const router = useRouter();
  const [servings, setServings] = useState(entry.servings);
  const save = useMutation({ mutationFn: (n: number) => apiRequest("PATCH", `/api/meal-plan/${entry.id}`, { servings: n }), onSuccess: onChanged });
  const log = useMutation({ mutationFn: () => apiRequest("POST", `/api/meal-plan/${entry.id}/log`), onSuccess: () => { onChanged(); onClose(); } });
  const del = useMutation({ mutationFn: () => apiRequest("DELETE", `/api/meal-plan/${entry.id}`), onSuccess: () => { onChanged(); onClose(); } });
  const err = log.error ?? save.error ?? del.error;
  return (
    <Sheet open onClose={onClose} title={entry.title}>
      <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.muted }}>{SLOT_LABEL[entry.slot]} · {macroLine({ calories: entry.calories / entry.servings * servings, proteinG: entry.proteinG / entry.servings * servings })}</Text>
      <SectionLabel>Servings</SectionLabel>
      <Stepper value={servings} onChange={n => { setServings(n); save.mutate(n); }} min={0.5} max={10} step={0.5} />
      {err ? <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.danger }}>{errText(err, "Something went wrong.")}</Text> : null}
      {entry.loggedAt ? <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text2 }}>✓ Already in your food log</Text>
        : <BigButton label="Log it as eaten" onPress={() => log.mutate()} busy={log.isPending} />}
      <BigButton outline label="View recipe" onPress={() => { onClose(); router.push(`/meals/recipe/${entry.recipeId}` as any); }} />
      <Pressable onPress={() => del.mutate()} style={{ paddingVertical: 8, alignItems: "center" }}>
        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.danger }}>Remove from plan</Text>
      </Pressable>
    </Sheet>
  );
}
