/**
 * New-user onboarding, one question per screen. Saves profile, current weight
 * and (for lose/gain) a weight goal, which drives the calorie targets.
 * Route: /onboarding        — shown after creating an account
 *        /onboarding?preview=1 — walk through it without saving anything
 */
import { useState, useRef, useEffect } from "react";
import { View, Text, Pressable, ScrollView, ActivityIndicator } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { X, Dumbbell, TrendingDown, PersonStanding } from "lucide-react-native";
import { apiRequest, getToken } from "@/lib/api";
import { lbsToGrams } from "@/lib/utils";
import { WheelPicker } from "@/components/brand/WheelPicker";
import { BRAND } from "@/components/brand/tokens";

type Goal = "fit" | "lose" | "gain";
type Sex = "male" | "female" | "other";
type Activity = "sedentary" | "light" | "moderate" | "active" | "very_active";
type Step = "goal" | "sex" | "age" | "height" | "weight" | "target" | "activity";

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const AGES = range(13, 90);
const HEIGHTS_IN = range(48, 90);
const WEIGHTS_LBS = range(70, 450);

// Pace used to turn a target weight into a goal date.
const LBS_PER_WEEK = { lose: 1, gain: 0.5 };

const GOALS = [
  { key: "fit" as const,  title: "Get Fitter",  sub: "Tone up & feel healthy", Icon: Dumbbell },
  { key: "lose" as const, title: "Lose Weight", sub: "Burn fat & get lean",    Icon: TrendingDown },
  { key: "gain" as const, title: "Gain Muscle", sub: "Build mass & strength",  Icon: PersonStanding },
];
const SEXES = [
  { key: "male" as const,   title: "Male" },
  { key: "female" as const, title: "Female" },
  { key: "other" as const,  title: "Prefer not to say" },
];
const ACTIVITIES = [
  { key: "sedentary" as const,   title: "Mostly sitting",    sub: "Little or no exercise" },
  { key: "light" as const,       title: "Lightly active",    sub: "1–3 workouts a week" },
  { key: "moderate" as const,    title: "Moderately active", sub: "3–5 workouts a week" },
  { key: "active" as const,      title: "Very active",       sub: "6–7 workouts a week" },
  { key: "very_active" as const, title: "Athlete",           sub: "Hard training or a physical job" },
];

const QUESTIONS: Record<Step, string> = {
  goal: "What's your goal?",
  sex: "What's your sex?",
  age: "How old are you?",
  height: "How tall are you?",
  weight: "What do you weigh?",
  target: "What's your target weight?",
  activity: "How active are you?",
};

const isoDate = (d: Date) => d.toLocaleDateString("en-CA");

function OptionCard({ title, sub, Icon, selected, onPress }: {
  title: string; sub?: string; Icon?: any; selected: boolean; onPress: () => void;
}) {
  const fg = selected ? BRAND.white : BRAND.black;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={({ pressed }) => ({
        flexDirection: "row", alignItems: "center", justifyContent: "space-between",
        paddingHorizontal: 24, paddingVertical: sub ? 18 : 22, borderRadius: 12, marginBottom: 8,
        backgroundColor: selected ? BRAND.black : BRAND.fill,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <View style={{ flex: 1 }}>
        <Text style={{ fontFamily: "Sora-Medium", fontSize: 16, color: fg }}>{title}</Text>
        {sub && <Text style={{ fontFamily: "Sora", fontSize: 12, color: BRAND.muted, marginTop: 4 }}>{sub}</Text>}
      </View>
      {Icon && <Icon size={24} color={fg} />}
    </Pressable>
  );
}

export default function OnboardingScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { preview } = useLocalSearchParams<{ preview?: string }>();

  const [stepIndex, setStepIndex] = useState(0);
  const [goal, setGoal] = useState<Goal | null>(null);
  const [sex, setSex] = useState<Sex | null>(null);
  const [age, setAge] = useState(31);
  const [heightIn, setHeightIn] = useState(68);
  const [weight, setWeight] = useState(170);
  const [target, setTarget] = useState(160);
  const [activity, setActivity] = useState<Activity | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const saved = useRef({ profile: false, weight: false });

  // Answers can only be saved for a signed-in user.
  useEffect(() => {
    if (preview) return;
    getToken().then(token => { if (!token) router.replace("/login"); });
  }, [preview, router]);

  const steps: Step[] = ["goal", "sex", "age", "height", "weight",
    ...(goal === "fit" ? [] : ["target" as const]), "activity"];
  const step = steps[stepIndex];
  const isLast = stepIndex === steps.length - 1;

  const canContinue =
    step === "goal" ? !!goal :
    step === "sex" ? !!sex :
    step === "activity" ? !!activity : true;

  const targets = goal === "gain" ? range(weight + 1, weight + 80) : range(Math.max(60, weight - 150), weight - 1);

  const leave = () => router.replace("/(tabs)");

  async function save() {
    if (preview) { leave(); return; }
    setSaving(true);
    setError("");
    try {
      const birth = new Date();
      birth.setFullYear(birth.getFullYear() - age);

      if (!saved.current.profile) {
        await apiRequest("PUT", "/api/profile", {
          heightCm: Math.round(heightIn * 2.54 * 10) / 10,
          birthDate: isoDate(birth),
          sex,
          activityLevel: activity,
        });
        saved.current.profile = true;
      }
      if (!saved.current.weight) {
        await apiRequest("POST", "/api/measurements", { date: isoDate(new Date()), weightGrams: lbsToGrams(weight) });
        saved.current.weight = true;
      }
      if (goal === "lose" || goal === "gain") {
        const weeks = Math.abs(target - weight) / LBS_PER_WEEK[goal];
        const deadline = new Date();
        deadline.setDate(deadline.getDate() + Math.ceil(weeks * 7));
        await apiRequest("POST", "/api/goals", {
          type: goal === "lose" ? "weight_loss" : "weight_gain",
          label: goal === "lose" ? "Lose Weight" : "Gain Muscle",
          targetValue: lbsToGrams(target),
          unit: "lbs",
          isActive: true,
          startValue: lbsToGrams(weight),
          startDate: isoDate(new Date()),
          deadline: isoDate(deadline),
        });
      }
      qc.clear();
      leave();
    } catch (err: any) {
      setError(err?.message ?? "Couldn't save. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  function next() {
    // Start the target wheel a sensible distance from the weight just chosen.
    if (step === "weight") setTarget(goal === "gain" ? weight + 10 : weight - 10);
    if (isLast) save();
    else setStepIndex(stepIndex + 1);
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: BRAND.white }}>
      <View style={{ flex: 1, width: "100%", maxWidth: 440, alignSelf: "center", paddingHorizontal: 24 }}>
        {/* Progress + close */}
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: 20 }}>
          <View style={{ flexDirection: "row", gap: 5 }}>
            {steps.map((s, i) => (
              <View key={s} style={{
                width: 26, height: 3, borderRadius: 2,
                backgroundColor: i <= stepIndex ? BRAND.black : BRAND.line,
              }} />
            ))}
          </View>
          <Pressable onPress={leave} hitSlop={12} accessibilityLabel="Skip setup">
            <X size={20} color={BRAND.black} />
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={{ flexGrow: 1, justifyContent: "center", paddingVertical: 24 }}
          showsVerticalScrollIndicator={false}
        >
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 21, color: BRAND.black, textAlign: "center", marginBottom: 32 }}>
            {QUESTIONS[step]}
          </Text>

          {step === "goal" && GOALS.map(g => (
            <OptionCard key={g.key} title={g.title} sub={g.sub} Icon={g.Icon}
              selected={goal === g.key} onPress={() => setGoal(g.key)} />
          ))}
          {step === "sex" && SEXES.map(s => (
            <OptionCard key={s.key} title={s.title} selected={sex === s.key} onPress={() => setSex(s.key)} />
          ))}
          {step === "activity" && ACTIVITIES.map(a => (
            <OptionCard key={a.key} title={a.title} sub={a.sub}
              selected={activity === a.key} onPress={() => setActivity(a.key)} />
          ))}

          <View style={{ alignItems: "center" }}>
            {step === "age" && <WheelPicker key="age" values={AGES} value={age} onChange={setAge} />}
            {step === "height" && (
              <WheelPicker key="height" values={HEIGHTS_IN} value={heightIn} onChange={setHeightIn}
                format={v => `${Math.floor(v / 12)}′ ${v % 12}″`} />
            )}
            {step === "weight" && <WheelPicker key="weight" values={WEIGHTS_LBS} value={weight} onChange={setWeight} />}
            {step === "target" && <WheelPicker key="target" values={targets} value={target} onChange={setTarget} />}
            {(step === "weight" || step === "target") && (
              <Text style={{ fontFamily: "Sora", fontSize: 13, color: BRAND.muted, marginTop: 8 }}>pounds</Text>
            )}
          </View>
        </ScrollView>

        {/* Footer */}
        <View style={{ paddingBottom: 20 }}>
          {!!error && (
            <Text style={{ fontFamily: "Sora", fontSize: 12, color: "#C62828", textAlign: "center", marginBottom: 10 }}>
              {error}
            </Text>
          )}
          <Pressable
            onPress={next}
            disabled={!canContinue || saving}
            style={({ pressed }) => ({
              backgroundColor: BRAND.black, borderRadius: 12, paddingVertical: 20, alignItems: "center",
              opacity: !canContinue ? 0.25 : pressed || saving ? 0.7 : 1,
            })}
          >
            {saving
              ? <ActivityIndicator color={BRAND.white} />
              : <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: BRAND.white }}>
                  {isLast ? "Finish" : "Next step"}
                </Text>}
          </Pressable>
          <Pressable
            onPress={() => setStepIndex(stepIndex - 1)}
            disabled={stepIndex === 0}
            style={{ paddingVertical: 18, alignItems: "center", opacity: stepIndex === 0 ? 0 : 1 }}
          >
            <Text style={{ fontFamily: "Sora-Medium", fontSize: 14, color: BRAND.black }}>Previous step</Text>
          </Pressable>
        </View>
      </View>
    </SafeAreaView>
  );
}
