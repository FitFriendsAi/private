/** Small pieces shared by the meal screens. */
import { useState, type ReactNode } from "react";
import { View, Text, Pressable, Image, Modal, ScrollView, ActivityIndicator, TextInput } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { ArrowLeft, Minus, Plus, Utensils, X } from "lucide-react-native";
import { MealIcon } from "@/components/meals/icons";
import { useMutation } from "@tanstack/react-query";
import { C, inkA } from "@/lib/theme";
import { apiRequest } from "@/lib/api";
import { todayStr } from "@/lib/utils";
import { photoUri } from "@/components/social";
import { errText, useRefreshMeals } from "@/lib/meals";
import { SLOTS, SLOT_LABEL, addDays, type Slot } from "@shared/meals";

export function Header({ title, right, onBack }: { title: string; right?: ReactNode; onBack?: () => void }) {
  const router = useRouter();
  const back = onBack ?? (() => (router.canGoBack() ? router.back() : router.navigate("/(tabs)/food" as any)));
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, height: 56 }}>
      <Pressable onPress={back} hitSlop={10} accessibilityLabel="Back"><ArrowLeft size={24} color={C.text} strokeWidth={1.75} /></Pressable>
      <Text style={{ flex: 1, fontFamily: "Sora-Bold", fontSize: 22, color: C.text, letterSpacing: -0.5 }} numberOfLines={1}>{title}</Text>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 18 }}>{right}</View>
    </View>
  );
}

/** Photo, or a plain fork-and-knife on a soft tile. */
export function Thumb({ photoUrl, size, radius = 14 }: { photoUrl: string | null; size: number; radius?: number }) {
  const uri = photoUri(photoUrl);
  return uri
    ? <Image source={{ uri }} style={{ width: size, height: size, borderRadius: radius, backgroundColor: C.card }} />
    : <View style={{ width: size, height: size, borderRadius: radius, backgroundColor: C.card, alignItems: "center", justifyContent: "center" }}>
        <Utensils size={size * 0.4} color={C.muted} strokeWidth={1.5} />
      </View>;
}

/** Outlined pill; solid black when on. */
export function Chip({ label, icon, on, onPress, small }: { label: string; icon?: string; on?: boolean; onPress: () => void; small?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: !!on }}
      style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: small ? 12 : 16, paddingVertical: small ? 7 : 11, borderRadius: 999,
        borderWidth: 1.5, borderColor: on ? C.text : C.line, backgroundColor: on ? C.text : "transparent" }}>
      {icon ? <MealIcon name={icon} size={small ? 14 : 17} color={on ? C.bg : C.text} /> : null}
      <Text style={{ fontFamily: "Sora-SemiBold", fontSize: small ? 12.5 : 14, color: on ? C.bg : C.text }}>{label}</Text>
    </Pressable>
  );
}

/** Big black pill button. */
export function BigButton({ label, onPress, busy, disabled, outline, Icon }: { label: string; onPress: () => void; busy?: boolean; disabled?: boolean; outline?: boolean; Icon?: any }) {
  const off = disabled || busy;
  return (
    <Pressable onPress={onPress} disabled={off} accessibilityRole="button"
      style={({ pressed }) => ({ height: 54, borderRadius: 999, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center",
        backgroundColor: outline ? "transparent" : C.text, borderWidth: outline ? 1.5 : 0, borderColor: C.text2, opacity: off ? 0.4 : pressed ? 0.75 : 1 })}>
      {busy ? <ActivityIndicator color={outline ? C.text : C.bg} /> : Icon ? <Icon size={18} color={outline ? C.text : C.bg} /> : null}
      <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 16, color: outline ? C.text : C.bg }}>{label}</Text>
    </Pressable>
  );
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, letterSpacing: 1, color: C.muted, marginBottom: 10 }}>{String(children).toUpperCase()}</Text>;
}

/** Four numbers: calories and the three macros. */
export function MacroTiles({ m, label }: { m: { calories: number; proteinG: number; carbsG: number; fatG: number }; label?: string }) {
  const items: [string, string][] = [[String(Math.round(m.calories)), "kcal"], [`${Math.round(m.proteinG)}g`, "protein"], [`${Math.round(m.carbsG)}g`, "carbs"], [`${Math.round(m.fatG)}g`, "fat"]];
  return (
    <View>
      {label ? <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, marginBottom: 6 }}>{label}</Text> : null}
      <View style={{ flexDirection: "row", backgroundColor: C.card, borderRadius: 14, paddingVertical: 12 }}>
        {items.map(([v, l]) => (
          <View key={l} style={{ flex: 1, alignItems: "center" }}>
            <Text style={{ fontFamily: "Sora-Bold", fontSize: 18, color: C.text }}>{v}</Text>
            <Text style={{ fontFamily: "Sora", fontSize: 11, color: C.muted, marginTop: 2 }}>{l}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

export function Stepper({ value, onChange, min, max, step = 1, suffix }: { value: number; onChange: (n: number) => void; min: number; max: number; step?: number; suffix?: string }) {
  const btn = (Icon: any, delta: number, label: string) => (
    <Pressable onPress={() => onChange(Math.min(max, Math.max(min, Math.round((value + delta) * 100) / 100)))} accessibilityLabel={label} hitSlop={6}
      style={{ width: 36, height: 36, borderRadius: 18, borderWidth: 1.5, borderColor: C.line, alignItems: "center", justifyContent: "center" }}>
      <Icon size={16} color={C.text} />
    </Pressable>
  );
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
      {btn(Minus, -step, "Less")}
      <Text style={{ fontFamily: "Sora-Bold", fontSize: 17, color: C.text, minWidth: 54, textAlign: "center" }}>{value}{suffix ?? ""}</Text>
      {btn(Plus, step, "More")}
    </View>
  );
}

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "flex-end" }}>
        <Pressable onPress={() => {}} style={{ backgroundColor: C.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: "88%", width: "100%", maxWidth: 560, alignSelf: "center" }}>
          <SafeAreaView edges={["bottom"]}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingTop: 18, paddingBottom: 6 }}>
              <Text style={{ fontFamily: "Sora-Bold", fontSize: 19, color: C.text, letterSpacing: -0.4 }}>{title}</Text>
              <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Close"><X size={22} color={C.text2} /></Pressable>
            </View>
            <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 12, gap: 14 }} keyboardShouldPersistTaps="handled">{children}</ScrollView>
          </SafeAreaView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

export function Field({ value, onChangeText, placeholder, multiline, keyboardType, maxLength }: { value: string; onChangeText: (t: string) => void; placeholder?: string; multiline?: boolean; keyboardType?: any; maxLength?: number }) {
  return (
    <TextInput value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={C.muted} multiline={multiline} keyboardType={keyboardType} maxLength={maxLength}
      style={{ fontFamily: "Sora", fontSize: 15, color: C.text, backgroundColor: C.card, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 13, minHeight: multiline ? 110 : 50,
        textAlignVertical: multiline ? "top" : "center", outlineStyle: "none" } as any} />
  );
}

export const dayLabel = (day: string, today = todayStr()) => {
  if (day === today) return "Today";
  if (day === addDays(today, 1)) return "Tomorrow";
  return new Date(day + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
};

/** Pick a day, a meal and how many servings, then add a recipe to the plan. */
export function AddToPlanSheet({ recipeId, title, open, onClose, day, slot, onAdded }: {
  recipeId: number; title: string; open: boolean; onClose: () => void; day?: string; slot?: Slot; onAdded?: () => void;
}) {
  const today = todayStr();
  const [d, setD] = useState(day ?? today);
  const [s, setS] = useState<Slot>(slot ?? "dinner");
  const [servings, setServings] = useState(1);
  const refresh = useRefreshMeals();
  const add = useMutation({
    mutationFn: () => apiRequest("POST", "/api/meal-plan", { day: d, slot: s, recipeId, servings }),
    onSuccess: () => { refresh.plan(); onClose(); onAdded?.(); },
  });
  const days = Array.from({ length: 14 }, (_, i) => addDays(today, i));
  if (day && !days.includes(day)) days.unshift(day);
  return (
    <Sheet open={open} onClose={onClose} title="Add to your plan">
      <Text style={{ fontFamily: "Sora", fontSize: 14, color: C.text2 }} numberOfLines={2}>{title}</Text>
      <SectionLabel>Day</SectionLabel>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {days.map(x => <Chip key={x} small label={dayLabel(x, today)} on={x === d} onPress={() => setD(x)} />)}
      </ScrollView>
      <SectionLabel>Meal</SectionLabel>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {SLOTS.map(x => <Chip key={x} small label={SLOT_LABEL[x]} on={x === s} onPress={() => setS(x)} />)}
      </View>
      <SectionLabel>Servings</SectionLabel>
      <Stepper value={servings} onChange={setServings} min={0.5} max={10} step={0.5} />
      {add.isError ? <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.danger }}>{errText(add.error, "Couldn't add that.")}</Text> : null}
      <BigButton label={`Add to ${dayLabel(d, today).toLowerCase()}`} onPress={() => add.mutate()} busy={add.isPending} />
    </Sheet>
  );
}

export const faded = inkA(0.06);
