/** Floating pill with the three main tabs, plus a separate round "+" button. */
import { useState } from "react";
import { View, Text, Pressable } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { House, TrendingUp, User, Plus } from "lucide-react-native";
import { C, isDark } from "@/lib/theme";
import { QuickAdd } from "@/components/QuickAdd";

const TABS = [
  { route: "index",    label: "Home",     Icon: House,      also: ["food", "workouts"] },
  { route: "progress", label: "Progress", Icon: TrendingUp, also: [] as string[] },
  { route: "profile",  label: "Profile",  Icon: User,       also: ["goals", "friends", "settings"] },
];

const shadow = {
  shadowColor: "#000", shadowOpacity: isDark ? 0 : 0.1, shadowRadius: 16,
  shadowOffset: { width: 0, height: 4 }, elevation: 4,
};

export function FloatingTabBar({ state, navigation }: { state: any; navigation: any }) {
  const insets = useSafeAreaInsets();
  const [adding, setAdding] = useState(false);
  const current: string = state.routes[state.index]?.name;

  return (
    <View style={{ backgroundColor: C.bg, paddingTop: 8, paddingBottom: Math.max(insets.bottom, 12), paddingHorizontal: 16 }}>
      <View style={{ flexDirection: "row", gap: 10, width: "100%", maxWidth: 440, alignSelf: "center" }}>
        <View style={[{
          flex: 1, flexDirection: "row", padding: 5, borderRadius: 34,
          backgroundColor: C.card, borderWidth: 1, borderColor: C.line,
        }, shadow]}>
          {TABS.map(({ route, label, Icon, also }) => {
            const active = current === route || also.includes(current);
            return (
              <Pressable
                key={route}
                onPress={() => navigation.navigate(route)}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                style={{
                  flex: 1, alignItems: "center", paddingVertical: 7, borderRadius: 28,
                  backgroundColor: active ? C.text : "transparent",
                }}
              >
                <Icon size={19} color={active ? C.bg : C.muted} strokeWidth={2.2} />
                <Text style={{ fontFamily: "Sora-Medium", fontSize: 10, marginTop: 3, color: active ? C.bg : C.muted }}>
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <Pressable
          onPress={() => setAdding(true)}
          accessibilityLabel="Add"
          accessibilityRole="button"
          style={({ pressed }) => [{
            width: 62, height: 62, borderRadius: 31, backgroundColor: C.text,
            alignItems: "center", justifyContent: "center", opacity: pressed ? 0.8 : 1,
          }, shadow]}
        >
          <Plus size={26} color={C.bg} strokeWidth={2.4} />
        </Pressable>
      </View>
      <QuickAdd visible={adding} onClose={() => setAdding(false)} />
    </View>
  );
}
