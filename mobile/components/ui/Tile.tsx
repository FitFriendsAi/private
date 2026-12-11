import type { ReactNode } from "react";
import { View, Text, Pressable } from "react-native";
import { C } from "@/lib/theme";

/** Home stat card: icon + title on top, big value with a small unit line, and a visual on the right. */
export function Tile({ title, Icon, value, unit, onPress, children }: {
  title: string; Icon: any; value: string; unit: string; onPress: () => void; children?: ReactNode;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => ({ flex: 1, backgroundColor: C.card, borderRadius: 22, padding: 16, opacity: pressed ? 0.85 : 1 })}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 7, marginBottom: 18 }}>
        <Icon size={15} color={C.text} />
        <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: C.text }}>{title}</Text>
      </View>
      <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: 6 }}>
        <View style={{ flexShrink: 1 }}>
          <Text style={{ fontFamily: "Sora-Bold", fontSize: 22, color: C.text }} numberOfLines={1}>{value}</Text>
          <Text style={{ fontFamily: "Sora", fontSize: 10, color: C.muted }} numberOfLines={1}>{unit}</Text>
        </View>
        {children}
      </View>
    </Pressable>
  );
}
