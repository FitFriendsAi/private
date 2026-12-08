import { ScrollView, View, Text, Pressable } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Target, Users, Award, UtensilsCrossed, Dumbbell, Settings, ChevronRight } from "lucide-react-native";
import { apiRequest } from "@/lib/api";
import { useAuth } from "@/hooks/use-auth";
import { C, getAppearance, setAppearance, type Appearance } from "@/lib/theme";

const LINKS = [
  { title: "Goals & coach",   sub: "Targets, weight goals, AI check-in", Icon: Target,          path: "/(tabs)/goals" },
  { title: "Friends",         sub: "Activity and shared routines",       Icon: Users,           path: "/(tabs)/friends" },
  { title: "Badges",          sub: "Records and milestones",             Icon: Award,           path: "/badges" },
  { title: "Food log",        sub: "Meals and saved foods",              Icon: UtensilsCrossed, path: "/(tabs)/food" },
  { title: "Workouts",        sub: "Routines and history",               Icon: Dumbbell,        path: "/(tabs)/workouts" },
  { title: "Settings",        sub: "Body profile, weigh-ins, sign out",  Icon: Settings,        path: "/(tabs)/settings" },
];

const MODES: { key: Appearance; label: string }[] = [
  { key: "light", label: "Light" },
  { key: "dark", label: "Dark" },
  { key: "system", label: "Auto" },
];

export default function ProfileScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const { data: targets } = useQuery<any>({ queryKey: ["/api/targets"], queryFn: () => apiRequest("GET", "/api/targets") });
  const mode = getAppearance();

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top"]}>
      <ScrollView
        contentContainerStyle={{ padding: 20, paddingBottom: 32, width: "100%", maxWidth: 560, alignSelf: "center" }}
        showsVerticalScrollIndicator={false}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 14, marginBottom: 24, marginTop: 8 }}>
          <View style={{ width: 58, height: 58, borderRadius: 29, backgroundColor: C.text, alignItems: "center", justifyContent: "center" }}>
            <Text style={{ fontFamily: "Sora-Bold", fontSize: 22, color: C.bg }}>
              {(user?.name ?? "").slice(0, 1).toUpperCase()}
            </Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: "Sora-Bold", fontSize: 24, color: C.text }} numberOfLines={1}>{user?.name ?? ""}</Text>
            <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, marginTop: 2 }} numberOfLines={1}>
              {targets?.calories ? `${Math.round(targets.calories).toLocaleString()} kcal · ${Math.round(targets.proteinG ?? 0)} g protein a day` : user?.email ?? ""}
            </Text>
          </View>
        </View>

        {LINKS.map(({ title, sub, Icon, path }) => (
          <Pressable
            key={title}
            onPress={() => router.navigate(path as any)}
            style={({ pressed }) => ({
              flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: C.card,
              borderRadius: 18, padding: 16, marginBottom: 8, opacity: pressed ? 0.7 : 1,
            })}
          >
            <Icon size={20} color={C.text} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text }}>{title}</Text>
              <Text style={{ fontFamily: "Sora", fontSize: 11, color: C.muted, marginTop: 2 }}>{sub}</Text>
            </View>
            <ChevronRight size={18} color={C.muted} />
          </Pressable>
        ))}

        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text, marginTop: 18, marginBottom: 10 }}>Appearance</Text>
        <View style={{ flexDirection: "row", backgroundColor: C.card, borderRadius: 14, padding: 4 }}>
          {MODES.map(m => (
            <Pressable
              key={m.key}
              onPress={() => mode !== m.key && setAppearance(m.key)}
              accessibilityState={{ selected: mode === m.key }}
              style={{ flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: "center", backgroundColor: mode === m.key ? C.text : "transparent" }}
            >
              <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: mode === m.key ? C.bg : C.muted }}>{m.label}</Text>
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
