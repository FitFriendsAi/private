/** Floating pill with the five main tabs. */
import { View, Text, Pressable } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { House, Dumbbell, UtensilsCrossed, TrendingUp, User } from "lucide-react-native";
import { C, isDark } from "@/lib/theme";

const TABS = [
  { route: "index",    label: "Home",     Icon: House,           also: [] as string[] },
  { route: "workouts", label: "Workouts", Icon: Dumbbell,        also: [] as string[] },
  { route: "food",     label: "Food",     Icon: UtensilsCrossed, also: [] as string[] },
  { route: "progress", label: "Progress", Icon: TrendingUp,      also: [] as string[] },
  { route: "profile",  label: "Profile",  Icon: User,       also: ["goals", "friends", "settings"] },
];

const shadow = {
  shadowColor: "#000", shadowOpacity: isDark ? 0 : 0.1, shadowRadius: 16,
  shadowOffset: { width: 0, height: 4 }, elevation: 4,
};

export function FloatingTabBar({ state, navigation }: { state: any; navigation: any }) {
  const insets = useSafeAreaInsets();
  const current: string = state.routes[state.index]?.name;

  return (
    <View style={{ backgroundColor: C.bg, paddingTop: 8, paddingBottom: Math.max(insets.bottom, 12), paddingHorizontal: 16 }}>
      <View style={{ flexDirection: "row", width: "100%", maxWidth: 480, alignSelf: "center" }}>
        <View style={[{
          flex: 1, flexDirection: "row", padding: 4, borderRadius: 34,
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
                  flex: 1, minWidth: 0, alignItems: "center", paddingVertical: 7, borderRadius: 28,
                  backgroundColor: active ? C.text : "transparent",
                }}
              >
                <Icon size={19} color={active ? C.bg : C.muted} strokeWidth={2.2} />
                <Text numberOfLines={1} style={{ fontFamily: "Sora-Medium", fontSize: 10, marginTop: 3, color: active ? C.bg : C.muted }}>
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}
