/** First-time introduction to challenges. Reopened from "How challenges work". */
import { useEffect, useRef } from "react";
import { View, Text, Pressable, ScrollView, Animated, Platform, Easing } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { X, Trophy, Users, Target, Sparkles } from "lucide-react-native";
import { C, inkA, isDark } from "@/lib/theme";
import { markIntroSeen } from "@/lib/challenges";
import { TIERS } from "@shared/challenges";

const SAMPLE = [
  { name: "Alex", value: "1,240", color: "#9bd1ff" },
  { name: "Sam", value: "1,182", color: "#ffb88c" },
  { name: "Riley", value: "1,067", color: "#d3a8ff" },
  { name: "Jordan", value: "942", color: "#a8f0c6" },
  { name: "Casey", value: "890", color: "#f8c8dc" },
];
// Gold, silver, bronze
const MEDALS = [TIERS[2].color, TIERS[1].color, TIERS[0].color];

const FEATURES = [
  { icon: Trophy, title: "Free for all", body: "Everyone for themselves. Highest total takes it." },
  { icon: Users, title: "Duos", body: "Team up with a partner and take on the other pairs." },
  { icon: Target, title: "Team goal", body: "Pool everyone's effort toward one big target." },
];

const native = Platform.OS !== "web";

function StackedBoard() {
  const anims = useRef(SAMPLE.map(() => new Animated.Value(0))).current;
  useEffect(() => {
    Animated.stagger(90, anims.map(a => Animated.timing(a, { toValue: 1, duration: 520, easing: Easing.out(Easing.cubic), useNativeDriver: native }))).start();
  }, [anims]);
  return (
    <View style={{ alignItems: "center", paddingVertical: 8 }}>
      {SAMPLE.map((r, i) => {
        const a = anims[i];
        return (
          <Animated.View key={r.name} style={{
            width: `${100 - i * 7}%`, zIndex: SAMPLE.length - i, marginTop: i ? -8 : 0,
            opacity: a.interpolate({ inputRange: [0, 1], outputRange: [0, 1 - i * 0.14] }),
            transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [18 + i * 6, 0] }) }],
          }}>
            <View style={{
              flexDirection: "row", alignItems: "center", gap: 10,
              backgroundColor: isDark ? "#1C1C1C" : "#FFFFFF", borderRadius: 16,
              paddingHorizontal: 14, paddingVertical: i === 0 ? 14 : 11 - i,
              borderWidth: 1, borderColor: C.line,
              shadowColor: "#000", shadowOpacity: isDark ? 0.5 : 0.08, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 4,
            }}>
              {i < 3
                ? <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: MEDALS[i], alignItems: "center", justifyContent: "center" }}>
                    <Text style={{ fontFamily: "Sora-Bold", fontSize: 10, color: "#fff" }}>{i + 1}</Text>
                  </View>
                : <Text style={{ width: 20, textAlign: "center", fontFamily: "Sora-Bold", fontSize: 12, color: C.muted }}>{i + 1}</Text>}
              <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: r.color, alignItems: "center", justifyContent: "center" }}>
                <Text style={{ fontFamily: "Sora-Bold", fontSize: 11, color: "#000" }}>{r.name[0]}</Text>
              </View>
              <Text style={{ flex: 1, fontFamily: i === 0 ? "Sora-SemiBold" : "Sora-Medium", fontSize: i === 0 ? 15 : 13, color: C.text }}>{r.name}</Text>
              <Text style={{ fontFamily: "Sora-Bold", fontSize: i === 0 ? 16 : 13, color: C.text }}>{r.value}</Text>
            </View>
          </Animated.View>
        );
      })}
    </View>
  );
}

export default function ChallengesIntro() {
  const router = useRouter();
  const go = (path?: string) => {
    markIntroSeen();
    if (path) router.replace(path as any);
    else if (router.canGoBack()) router.back();
    else router.replace("/(tabs)/friends" as any);
  };
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top", "bottom"]}>
      <View style={{ paddingHorizontal: 16, paddingTop: 8 }}>
        <Pressable onPress={() => go()} hitSlop={10} accessibilityLabel="Close"
          style={({ pressed }) => ({ width: 40, height: 40, borderRadius: 20, backgroundColor: inkA(0.06), alignItems: "center", justifyContent: "center", opacity: pressed ? 0.6 : 1 })}>
          <X size={20} color={C.text} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 24 }} showsVerticalScrollIndicator={false}>
        <Text style={{ fontFamily: "Sora-Bold", fontSize: 32, color: C.text, letterSpacing: -0.8, marginTop: 14 }}>Challenges</Text>

        <View style={{ alignItems: "center", marginTop: 28 }}>
          <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: C.text, alignItems: "center", justifyContent: "center" }}>
            <Trophy size={24} color={C.bg} />
          </View>
          <Text style={{ fontFamily: "Sora-Bold", fontSize: 22, color: C.text, marginTop: 16, textAlign: "center" }}>Compete with your crew</Text>
          <Text style={{ fontFamily: "Sora", fontSize: 14, color: C.muted, lineHeight: 21, textAlign: "center", marginTop: 8, maxWidth: 320 }}>
            Pick what counts, invite friends with a code, and see who comes out on top. Leave anytime.
          </Text>
        </View>

        <View style={{ marginTop: 28 }}>
          <StackedBoard />
        </View>

        <View style={{ marginTop: 30, gap: 18 }}>
          {FEATURES.map(f => (
            <View key={f.title} style={{ flexDirection: "row", gap: 14, alignItems: "flex-start" }}>
              <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: inkA(0.06), alignItems: "center", justifyContent: "center" }}>
                <f.icon size={18} color={C.text} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text }}>{f.title}</Text>
                <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.muted, lineHeight: 19, marginTop: 2 }}>{f.body}</Text>
              </View>
            </View>
          ))}
          <View style={{ flexDirection: "row", gap: 14, alignItems: "flex-start" }}>
            <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: C.text, alignItems: "center", justifyContent: "center" }}>
              <Sparkles size={18} color={C.bg} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text }}>Scores fill in on their own</Text>
              <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.muted, lineHeight: 19, marginTop: 2 }}>
                Workouts, reps, volume, steps and miles count straight from what you already log. Nothing extra to enter.
              </Text>
            </View>
          </View>
        </View>
      </ScrollView>

      <View style={{ paddingHorizontal: 24, paddingTop: 8, paddingBottom: 12, gap: 10 }}>
        <Pressable onPress={() => go("/challenge/new")}
          style={({ pressed }) => ({ backgroundColor: C.text, borderRadius: 999, paddingVertical: 16, alignItems: "center", opacity: pressed ? 0.85 : 1 })}>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 16, color: C.bg }}>Create a challenge</Text>
        </Pressable>
        <Pressable onPress={() => go("/challenge/join")}
          style={({ pressed }) => ({ borderRadius: 999, paddingVertical: 15, alignItems: "center", borderWidth: 1, borderColor: C.line, opacity: pressed ? 0.7 : 1 })}>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 16, color: C.text }}>Join with a code</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}
