/**
 * "Photo date" sheet for progress photos: confirm the date when adding a photo
 * (pre-filled from the photo itself when it says), or change it later.
 */
import { useEffect, useState } from "react";
import { View, Text, Pressable, Modal, Image, TextInput, Platform, ActivityIndicator } from "react-native";
import { CalendarDays } from "lucide-react-native";
import { C, inkA, isDark } from "@/lib/theme";
import { fmtPhotoDate, localYmd } from "@/lib/photo-date";

const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return localYmd(d); };
const valid = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d)
  && !Number.isNaN(Date.parse(d + "T12:00:00")) && d >= "1950-01-01" && d <= localYmd(new Date());

export function PhotoDateSheet({ visible, image, initialDate, fromPhoto, mode, saving, onSave, onCancel }: {
  visible: boolean;
  image: string | null;
  initialDate: string;
  /** The date came from the photo's own info */
  fromPhoto?: boolean;
  mode: "add" | "edit";
  saving?: boolean;
  onSave: (date: string) => void;
  onCancel: () => void;
}) {
  const [date, setDate] = useState(initialDate);
  useEffect(() => { if (visible) setDate(initialDate); }, [visible, initialDate]);
  const today = localYmd(new Date());
  const ok = valid(date);

  const chips = [
    { label: "Today", value: today },
    { label: "Yesterday", value: daysAgo(1) },
    { label: "1 week ago", value: daysAgo(7) },
    ...(fromPhoto && initialDate !== today ? [{ label: "From photo", value: initialDate }] : []),
  ];

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <Pressable onPress={onCancel} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.6)", alignItems: "center", justifyContent: "center", padding: 24 }}>
        <Pressable onPress={() => {}} style={{ width: "100%", maxWidth: 360, backgroundColor: C.bg, borderRadius: 26, padding: 22 }}>
          <View style={{ flexDirection: "row", gap: 14, alignItems: "center" }}>
            {image && (
              <Image source={{ uri: image }} style={{ width: 64, height: 84, borderRadius: 12, backgroundColor: C.card }} resizeMode="cover" />
            )}
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: "Sora-Bold", fontSize: 19, color: C.text }}>{mode === "add" ? "When was this taken?" : "Change photo date"}</Text>
              <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.text2, marginTop: 4, lineHeight: 17 }}>
                {fromPhoto && mode === "add"
                  ? `We read ${fmtPhotoDate(initialDate)} from the photo.`
                  : "Use the day the photo was taken, so your timeline stays right."}
              </Text>
            </View>
          </View>

          <View style={{ marginTop: 18 }}>
            {Platform.OS === "web" ? (
              <View style={{ flexDirection: "row", alignItems: "center", backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: ok ? C.line : "#d33", paddingLeft: 14 }}>
                <CalendarDays size={18} color={C.text2} />
                {/* @ts-ignore — plain browser date input */}
                <input type="date" value={date} max={today} min="1950-01-01"
                  onChange={(e: any) => setDate(e.target.value)}
                  aria-label="Photo date"
                  style={{ flex: 1, border: "none", background: "transparent", outline: "none", padding: "14px 12px",
                    color: C.text, fontFamily: "Sora-Medium", fontSize: 15, colorScheme: isDark ? "dark" : "light" }} />
              </View>
            ) : (
              <TextInput value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" placeholderTextColor={C.muted}
                keyboardType="numbers-and-punctuation" maxLength={10} accessibilityLabel="Photo date"
                style={{ backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: ok ? C.line : "#d33",
                  paddingVertical: 14, paddingHorizontal: 14, fontFamily: "Sora-Medium", fontSize: 15, color: C.text }} />
            )}
            <Text style={{ fontFamily: "Sora", fontSize: 11, color: ok ? C.muted : "#d33", marginTop: 6 }}>
              {ok ? fmtPhotoDate(date) : "Pick a date that isn't in the future"}
            </Text>
          </View>

          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
            {chips.map(ch => {
              const on = ch.value === date;
              return (
                <Pressable key={ch.label} onPress={() => setDate(ch.value)}
                  style={({ pressed }) => ({ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: on ? C.text : inkA(0.06), opacity: pressed ? 0.7 : 1 })}>
                  <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: on ? C.bg : C.text }}>{ch.label}</Text>
                </Pressable>
              );
            })}
          </View>

          <View style={{ flexDirection: "row", gap: 10, marginTop: 22 }}>
            <Pressable onPress={onCancel} style={({ pressed }) => ({ flex: 1, height: 48, borderRadius: 14, backgroundColor: inkA(0.06), alignItems: "center", justifyContent: "center", opacity: pressed ? 0.7 : 1 })}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text }}>Cancel</Text>
            </Pressable>
            <Pressable disabled={!ok || saving} onPress={() => onSave(date)}
              style={({ pressed }) => ({ flex: 1.4, height: 48, borderRadius: 14, backgroundColor: C.text, alignItems: "center", justifyContent: "center", opacity: !ok ? 0.35 : pressed ? 0.8 : 1 })}>
              {saving ? <ActivityIndicator color={C.bg} /> : (
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.bg }}>{mode === "add" ? "Add photo" : "Save date"}</Text>
              )}
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
