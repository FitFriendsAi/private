/**
 * Profile page header: back arrow and icons on top, a large rounded-square
 * photo with the name and a strip of stats beside it, two buttons, then
 * underline tabs.
 */
import type { ReactNode } from "react";
import { View, Text, Pressable } from "react-native";
import { ArrowLeft } from "lucide-react-native";
import { C } from "@/lib/theme";
import { PersonAvatar } from "@/components/social";

export interface HeaderButton { label: string; onPress: () => void; Icon?: any }
export interface HeaderStat { value: string | number; label: string; onPress?: () => void }

const PHOTO = 104;

export function ProfileHeader({ person, subtitle, stats, meta, onBack, right, primary, secondary, tabs, tab, onTab }: {
  person: any;
  subtitle?: string | null;
  /** Up to three numbers shown in a strip beside the photo */
  stats?: HeaderStat[];
  meta?: ReactNode;
  onBack?: () => void;
  right?: ReactNode;
  primary: HeaderButton;
  secondary?: HeaderButton;
  tabs: string[];
  tab: string;
  onTab: (t: string) => void;
}) {
  return (
    <View>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, height: 52 }}>
        {onBack ? (
          <Pressable onPress={onBack} hitSlop={10} accessibilityLabel="Back" style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}>
            <ArrowLeft size={24} color={C.text} strokeWidth={1.75} />
          </Pressable>
        ) : <View />}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 18 }}>{right}</View>
      </View>

      <View style={{ flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 20, marginTop: 10 }}>
        {person ? <PersonAvatar person={{ ...person, color: person.color ?? C.text }} size={PHOTO} square />
          : <View style={{ width: PHOTO, height: PHOTO, borderRadius: Math.round(PHOTO * 0.16), backgroundColor: C.card }} />}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontFamily: "Sora-Bold", fontSize: 24, color: C.text, letterSpacing: -0.6, lineHeight: 29 }} numberOfLines={2}>
            {person?.name ?? ""}
          </Text>
          {subtitle ? <Text style={{ fontFamily: "Sora", fontSize: 14, color: C.text2, marginTop: 1 }} numberOfLines={1}>{subtitle}</Text> : null}
          {stats?.length ? (
            <View style={{ flexDirection: "row", backgroundColor: C.card, borderRadius: 12, marginTop: 10, paddingVertical: 9, paddingHorizontal: 3 }}>
              {stats.slice(0, 3).map(st => (
                <Pressable key={st.label} onPress={st.onPress} disabled={!st.onPress} hitSlop={4}
                  style={({ pressed }) => ({ flex: 1, paddingHorizontal: 6, opacity: pressed ? 0.6 : 1 })}>
                  <Text style={{ fontFamily: "Sora", fontSize: 11, color: C.muted }} numberOfLines={1}>{st.label}</Text>
                  <Text style={{ fontFamily: "Sora-Bold", fontSize: 17, color: C.text, marginTop: 2 }} numberOfLines={1}>{st.value}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          {meta}
        </View>
      </View>

      <View style={{ flexDirection: "row", gap: 12, paddingHorizontal: 20, marginTop: 22 }}>
        <Btn {...primary} filled />
        {secondary && <Btn {...secondary} />}
      </View>

      <View style={{ flexDirection: "row", gap: 26, paddingHorizontal: 20, marginTop: 26, borderBottomWidth: 1, borderBottomColor: C.line }}>
        {tabs.map(t => {
          const on = t === tab;
          return (
            <Pressable key={t} onPress={() => onTab(t)} accessibilityRole="tab" accessibilityState={{ selected: on }}
              style={{ paddingBottom: 10, marginBottom: -1, borderBottomWidth: 3, borderBottomColor: on ? C.text : "transparent" }}>
              <Text style={{ fontFamily: on ? "Sora-SemiBold" : "Sora-Medium", fontSize: 15, color: on ? C.text : C.text2 }}>{t}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function Btn({ label, onPress, Icon, filled }: HeaderButton & { filled?: boolean }) {
  return (
    <Pressable onPress={onPress}
      style={({ pressed }) => ({
        flex: 1, height: 46, borderRadius: 10, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center",
        backgroundColor: filled ? C.text : "transparent", borderWidth: filled ? 0 : 1, borderColor: C.text2, opacity: pressed ? 0.7 : 1,
      })}>
      {Icon ? <Icon size={16} color={filled ? C.bg : C.text} /> : null}
      <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: filled ? C.bg : C.text }}>{label}</Text>
    </Pressable>
  );
}

/** List row like an article entry: title, two small lines, and a square on the right. */
export function FeedRow({ title, line1, line2, square, onPress }: { title: string; line1: string; line2?: string; square: ReactNode; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress}
      style={({ pressed }) => ({ flexDirection: "row", gap: 16, alignItems: "center", paddingVertical: 14, opacity: pressed ? 0.7 : 1 })}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 16, color: C.text, lineHeight: 22 }} numberOfLines={2}>{title}</Text>
        <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.text2, marginTop: 4 }} numberOfLines={1}>{line1}</Text>
        {line2 ? <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.muted, marginTop: 6 }} numberOfLines={1}>{line2}</Text> : null}
      </View>
      <View style={{ width: 100, height: 100, borderRadius: 12, backgroundColor: C.card, overflow: "hidden", alignItems: "center", justifyContent: "center" }}>
        {square}
      </View>
    </Pressable>
  );
}

/** "Today", "1 day ago", "5 days ago", "Mar 4". */
export function ago(date: string): string {
  const d = new Date(date + "T12:00:00");
  const days = Math.round((new Date(new Date().toLocaleDateString("en-CA") + "T12:00:00").getTime() - d.getTime()) / 86400000);
  if (days <= 0) return "Today";
  if (days === 1) return "1 day ago";
  if (days < 7) return `${days} days ago`;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** Big two-digit day with the month under it, used where a photo would go. */
export function DateSquare({ d }: { d: Date }) {
  return (
    <>
      <Text style={{ fontFamily: "Sora-Bold", fontSize: 44, color: C.text, letterSpacing: -2, lineHeight: 48 }}>{String(d.getDate()).padStart(2, "0")}</Text>
      <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: C.muted, letterSpacing: 1 }}>{d.toLocaleDateString("en-US", { month: "short" }).toUpperCase()}</Text>
    </>
  );
}
