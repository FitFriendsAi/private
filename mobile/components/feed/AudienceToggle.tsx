/** Everyone / Followers switch for a post. */
import { View, Text, Pressable } from "react-native";
import { Globe, Users } from "lucide-react-native";
import { C, inkA } from "@/lib/theme";
import type { Audience } from "@shared/posts";

export function AudienceToggle({ value, onChange, disabled }: { value: Audience; onChange: (a: Audience) => void; disabled?: boolean }) {
  return (
    <View style={{ flexDirection: "row", backgroundColor: inkA(0.06), borderRadius: 12, padding: 3, opacity: disabled ? 0.5 : 1 }}>
      {([["everyone", "Everyone", Globe], ["followers", "Followers", Users]] as const).map(([key, label, Icon]) => {
        const on = value === key;
        return (
          <Pressable key={key} onPress={() => onChange(key)} disabled={disabled} accessibilityRole="radio" accessibilityState={{ selected: on }}
            style={{ flex: 1, flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "center", paddingVertical: 9, borderRadius: 9, backgroundColor: on ? C.text : "transparent" }}>
            <Icon size={14} color={on ? C.bg : C.muted} />
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: on ? C.bg : C.muted }}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
