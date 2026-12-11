/** Create a challenge: name, format, dates, what counts and optional goals. */
import { useState } from "react";
import { View, Text, Pressable, TextInput, ScrollView, ActivityIndicator, KeyboardAvoidingView, Platform } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, Plus, X, Trophy, Users, Target, Check, Search } from "lucide-react-native";
import { apiRequest } from "@/lib/api";
import { todayStr } from "@/lib/utils";
import { C, inkA } from "@/lib/theme";
import { useUnits } from "@/lib/weather";
import { CHALLENGES_KEY, fmtShortDate } from "@/lib/challenges";
import { Chip } from "@/components/challenges/parts";
import {
  FORMAT_BLURBS, FORMAT_LABELS, KIND_HINTS, KIND_LABELS, MAX_METRICS, METRIC_KINDS,
  fromDisplay, metricLabel, metricUnit, shiftYmd, validateChallenge,
  type ChallengeFormat, type ChallengeMetric, type GoalPeriod, type MetricKind,
} from "@shared/challenges";

interface Draft { metric: ChallengeMetric; goalOn: boolean; goalText: string; per: GoalPeriod }

const FORMATS: { id: ChallengeFormat; icon: any }[] = [
  { id: "ffa", icon: Trophy }, { id: "duos", icon: Users }, { id: "team", icon: Target },
];
const LENGTHS = [{ days: 7, label: "1 week" }, { days: 14, label: "2 weeks" }, { days: 30, label: "30 days" }, { days: 90, label: "90 days" }];
const PER_LABELS: Record<GoalPeriod, string> = { day: "Per day", week: "Per week", challenge: "Whole challenge" };

function nextMonday(today: string): string {
  const dow = new Date(`${today}T12:00:00`).getDay(); // 0 = Sunday
  return shiftYmd(today, ((8 - dow) % 7) || 7);
}

export default function NewChallenge() {
  const router = useRouter();
  const qc = useQueryClient();
  const units = useUnits();
  const today = todayStr();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [format, setFormat] = useState<ChallengeFormat>("ffa");
  const [startsMonday, setStartsMonday] = useState(false);
  const [length, setLength] = useState(30);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [picking, setPicking] = useState(true);
  const [exerciseFor, setExerciseFor] = useState(false);
  const [search, setSearch] = useState("");
  const [duoName, setDuoName] = useState("");
  const [error, setError] = useState("");

  const startDate = startsMonday ? nextMonday(today) : today;
  const endDate = shiftYmd(startDate, length - 1);
  const team = format === "team";

  const exercises = useQuery<{ id: number; name: string }[]>({
    queryKey: ["/api/exercises", search],
    queryFn: () => apiRequest("GET", `/api/exercises?search=${encodeURIComponent(search)}&limit=30`),
    enabled: exerciseFor,
  });

  const addMetric = (m: ChallengeMetric) => {
    setDrafts(d => [...d, { metric: m, goalOn: team, goalText: "", per: team ? "challenge" : "week" }]);
    setPicking(false); setExerciseFor(false); setSearch(""); setError("");
  };
  const update = (i: number, patch: Partial<Draft>) => setDrafts(d => d.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const chooseFormat = (f: ChallengeFormat) => {
    setFormat(f);
    // Team challenges need a shared target; daily team targets aren't a thing
    if (f === "team") setDrafts(d => d.map(x => ({ ...x, goalOn: true, per: x.per === "day" ? "challenge" : x.per })));
  };

  const body = () => ({
    name, description: description.trim() || null, format, startDate, endDate, today,
    duoName: format === "duos" ? duoName.trim() || null : null,
    metrics: drafts.map(d => {
      const n = Number(d.goalText.replace(/,/g, ""));
      return { ...d.metric, goal: d.goalOn && d.goalText.trim() ? { target: fromDisplay(d.metric, n, units), per: d.per } : null };
    }),
  });

  const create = useMutation({
    mutationFn: () => apiRequest<{ id: number }>("POST", "/api/challenges", body()),
    onSuccess: (c) => {
      qc.invalidateQueries({ queryKey: [CHALLENGES_KEY] });
      router.replace(`/challenge/${c.id}?created=1` as any);
    },
    onError: (e: Error) => setError(e.message),
  });

  const submit = () => {
    const v = validateChallenge(body(), today);
    if (typeof v === "string") { setError(v); return; }
    setError("");
    create.mutate();
  };

  const back = () => (router.canGoBack() ? router.back() : router.replace("/(tabs)/friends" as any));
  const kinds = METRIC_KINDS.filter(k => k === "reps" || !drafts.some(d => d.metric.kind === k));

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top", "bottom"]}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingTop: 6 }}>
          <Pressable onPress={back} hitSlop={10} style={{ width: 40, height: 40, justifyContent: "center" }} accessibilityLabel="Back">
            <ChevronLeft size={26} color={C.text} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 30, gap: 26 }} keyboardShouldPersistTaps="handled">
          <Text style={{ fontFamily: "Sora-Bold", fontSize: 28, color: C.text, letterSpacing: -0.6 }}>New challenge</Text>

          <Section title="Name">
            <Field value={name} onChangeText={setName} placeholder="30-Day Push-up Race" maxLength={40} />
            <Field value={description} onChangeText={setDescription} placeholder="What's it about? (optional)" maxLength={200} multiline />
          </Section>

          <Section title="Format">
            {FORMATS.map(f => {
              const on = format === f.id;
              return (
                <Pressable key={f.id} onPress={() => chooseFormat(f.id)}
                  style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 16, borderWidth: on ? 2 : 1, borderColor: on ? C.text : C.line, opacity: pressed ? 0.8 : 1 })}>
                  <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: on ? C.text : inkA(0.06), alignItems: "center", justifyContent: "center" }}>
                    <f.icon size={18} color={on ? C.bg : C.text} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text }}>{FORMAT_LABELS[f.id]}</Text>
                    <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, marginTop: 2, lineHeight: 17 }}>{FORMAT_BLURBS[f.id]}</Text>
                  </View>
                </Pressable>
              );
            })}
            {format === "duos" && <Field value={duoName} onChangeText={setDuoName} placeholder="Your pair's name (optional)" maxLength={30} />}
          </Section>

          <Section title="When">
            <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
              <Chip label="Start today" on={!startsMonday} onPress={() => setStartsMonday(false)} />
              <Chip label="Next Monday" on={startsMonday} onPress={() => setStartsMonday(true)} />
            </View>
            <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
              {LENGTHS.map(l => <Chip key={l.days} label={l.label} on={length === l.days} onPress={() => setLength(l.days)} />)}
            </View>
            <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: C.text2 }}>{fmtShortDate(startDate)} – {fmtShortDate(endDate)}</Text>
          </Section>

          <Section title="What counts" hint={`Up to ${MAX_METRICS}. Scores come straight from what people log.`}>
            {drafts.map((d, i) => (
              <View key={`${d.metric.kind}${d.metric.exerciseId ?? ""}`} style={{ backgroundColor: C.card, borderRadius: 16, borderWidth: 1, borderColor: C.line, padding: 14, gap: 12 }}>
                <View style={{ flexDirection: "row", alignItems: "center" }}>
                  <Text style={{ flex: 1, fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text }}>{metricLabel(d.metric)}</Text>
                  <Pressable onPress={() => setDrafts(x => x.filter((_, j) => j !== i))} hitSlop={8} accessibilityLabel="Remove">
                    <X size={18} color={C.muted} />
                  </Pressable>
                </View>
                {!team && (
                  <Pressable onPress={() => update(i, { goalOn: !d.goalOn })} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                    <View style={{ width: 20, height: 20, borderRadius: 6, borderWidth: d.goalOn ? 0 : 1.5, borderColor: C.faint, backgroundColor: d.goalOn ? C.text : "transparent", alignItems: "center", justifyContent: "center" }}>
                      {d.goalOn && <Check size={12} color={C.bg} strokeWidth={3} />}
                    </View>
                    <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: C.text2 }}>Set a goal for everyone</Text>
                  </Pressable>
                )}
                {d.goalOn && (
                  <View style={{ gap: 10 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                      <View style={{ flex: 1 }}>
                        <Field value={d.goalText} onChangeText={t => update(i, { goalText: t.replace(/[^0-9.,]/g, "") })}
                          placeholder={team ? "Team target" : "Goal"} keyboardType="decimal-pad" />
                      </View>
                      <Text style={{ fontFamily: "Sora-Medium", fontSize: 14, color: C.muted }}>{metricUnit(d.metric, units)}</Text>
                    </View>
                    <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                      {(team ? (["week", "challenge"] as GoalPeriod[]) : (["day", "week", "challenge"] as GoalPeriod[])).map(p =>
                        <Chip key={p} label={PER_LABELS[p]} on={d.per === p} onPress={() => update(i, { per: p })} />)}
                    </View>
                    {d.per === "challenge" && (
                      <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted }}>Milestones at 20, 40, 60, 80 and 100%: Bronze to Diamond.</Text>
                    )}
                  </View>
                )}
              </View>
            ))}

            {drafts.length < MAX_METRICS && !picking && (
              <Pressable onPress={() => setPicking(true)}
                style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 14, borderRadius: 16, borderWidth: 1.5, borderStyle: "dashed", borderColor: C.line, opacity: pressed ? 0.7 : 1 })}>
                <Plus size={16} color={C.text2} />
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text2 }}>Add something to track</Text>
              </Pressable>
            )}

            {drafts.length < MAX_METRICS && picking && !exerciseFor && (
              <View style={{ borderRadius: 16, borderWidth: 1, borderColor: C.line, overflow: "hidden" }}>
                {kinds.map((k: MetricKind, i) => (
                  <Pressable key={k} onPress={() => (k === "reps" ? setExerciseFor(true) : addMetric({ kind: k }))}
                    style={({ pressed }) => ({ padding: 14, backgroundColor: pressed ? inkA(0.04) : "transparent", borderTopWidth: i ? 1 : 0, borderTopColor: C.line })}>
                    <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text }}>{k === "reps" ? "Reps of an exercise" : KIND_LABELS[k]}</Text>
                    <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, marginTop: 2 }}>{KIND_HINTS[k]}</Text>
                  </Pressable>
                ))}
              </View>
            )}

            {exerciseFor && (
              <View style={{ borderRadius: 16, borderWidth: 1, borderColor: C.line, overflow: "hidden" }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: C.line }}>
                  <Search size={16} color={C.muted} />
                  <TextInput value={search} onChangeText={setSearch} placeholder="Search exercises (push-up, squat…)" placeholderTextColor={C.muted} autoFocus
                    style={{ flex: 1, fontFamily: "Sora", fontSize: 14, color: C.text, paddingVertical: 13 }} />
                  <Pressable onPress={() => { setExerciseFor(false); setSearch(""); }} hitSlop={8}><X size={16} color={C.muted} /></Pressable>
                </View>
                {exercises.isLoading ? <ActivityIndicator color={C.text} style={{ padding: 16 }} /> : (
                  (exercises.data ?? []).filter(e => !drafts.some(d => d.metric.exerciseId === e.id)).slice(0, 12).map((e, i) => (
                    <Pressable key={e.id} onPress={() => addMetric({ kind: "reps", exerciseId: e.id, exerciseName: e.name })}
                      style={({ pressed }) => ({ paddingHorizontal: 14, paddingVertical: 12, backgroundColor: pressed ? inkA(0.04) : "transparent", borderTopWidth: i ? 1 : 0, borderTopColor: C.line })}>
                      <Text style={{ fontFamily: "Sora-Medium", fontSize: 14, color: C.text }}>{e.name}</Text>
                    </Pressable>
                  ))
                )}
              </View>
            )}
          </Section>

          {error ? <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: C.danger, textAlign: "center" }}>{error}</Text> : null}
        </ScrollView>
        <View style={{ paddingHorizontal: 20, paddingVertical: 12 }}>
          <Pressable onPress={submit} disabled={create.isPending}
            style={({ pressed }) => ({ backgroundColor: C.text, borderRadius: 999, paddingVertical: 16, alignItems: "center", opacity: pressed || create.isPending ? 0.8 : 1 })}>
            {create.isPending ? <ActivityIndicator color={C.bg} /> : <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 16, color: C.bg }}>Create challenge</Text>}
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 10 }}>
      <View>
        <Text style={{ fontFamily: "Sora-Bold", fontSize: 16, color: C.text }}>{title}</Text>
        {hint ? <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, marginTop: 2 }}>{hint}</Text> : null}
      </View>
      {children}
    </View>
  );
}

function Field(props: React.ComponentProps<typeof TextInput>) {
  return (
    <TextInput placeholderTextColor={C.muted} {...props}
      style={{ fontFamily: "Sora", fontSize: 15, color: C.text, borderWidth: 1, borderColor: C.line, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, minHeight: props.multiline ? 70 : undefined, textAlignVertical: props.multiline ? "top" : "center" }} />
  );
}
