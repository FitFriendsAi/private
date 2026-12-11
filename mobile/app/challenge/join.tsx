/** Join a challenge with the 5-character code a friend shared. */
import { useEffect, useRef, useState } from "react";
import { View, Text, Pressable, TextInput, ScrollView, ActivityIndicator, KeyboardAvoidingView, Platform } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, Calendar, Users, ListChecks, Check, Plus } from "lucide-react-native";
import { apiRequest } from "@/lib/api";
import { todayStr } from "@/lib/utils";
import { C, inkA } from "@/lib/theme";
import { CHALLENGES_KEY, fmtShortDate, type ChallengePreview } from "@/lib/challenges";
import { Faces, Pill } from "@/components/challenges/parts";
import { PersonAvatar } from "@/components/social";
import { CODE_LENGTH, FORMAT_LABELS, metricLabel, timeLabel } from "@shared/challenges";

const clean = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, CODE_LENGTH);

export default function JoinChallenge() {
  const router = useRouter();
  const qc = useQueryClient();
  const params = useLocalSearchParams<{ code?: string }>();
  const [code, setCode] = useState(clean(String(params.code ?? "")));
  const [duo, setDuo] = useState<"new" | number>("new");
  const [pairName, setPairName] = useState("");
  const input = useRef<TextInput>(null);
  const complete = code.length === CODE_LENGTH;

  useEffect(() => { const t = setTimeout(() => input.current?.focus(), 250); return () => clearTimeout(t); }, []);

  const preview = useQuery<ChallengePreview>({
    queryKey: ["/api/challenges/code", code],
    queryFn: () => apiRequest("GET", `/api/challenges/code/${code}`),
    enabled: complete,
    retry: false,
  });
  const p = preview.data;

  const join = useMutation({
    mutationFn: () => apiRequest<{ id: number }>("POST", "/api/challenges/join", {
      code, today: todayStr(),
      duo: p?.challenge.format === "duos" ? (duo === "new" ? { mode: "new", name: pairName.trim() || null } : { mode: "join", duoId: duo }) : null,
    }),
    onSuccess: (c) => {
      qc.invalidateQueries({ queryKey: [CHALLENGES_KEY] });
      router.replace(`/challenge/${c.id}` as any);
    },
  });

  const back = () => (router.canGoBack() ? router.back() : router.replace("/(tabs)/friends" as any));

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top", "bottom"]}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <View style={{ paddingHorizontal: 12, paddingTop: 6 }}>
          <Pressable onPress={back} hitSlop={10} style={{ width: 40, height: 40, justifyContent: "center" }} accessibilityLabel="Back">
            <ChevronLeft size={26} color={C.text} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
          <Text style={{ fontFamily: "Sora-Bold", fontSize: 28, color: C.text, letterSpacing: -0.6 }}>Join a challenge</Text>
          <Text style={{ fontFamily: "Sora", fontSize: 14, color: C.muted, marginTop: 6 }}>Enter the code a friend shared with you.</Text>

          {/* Five boxes over one hidden input */}
          <Pressable onPress={() => input.current?.focus()} style={{ flexDirection: "row", gap: 10, marginTop: 26, justifyContent: "center" }}>
            {Array.from({ length: CODE_LENGTH }, (_, i) => {
              const ch = code[i];
              const active = i === Math.min(code.length, CODE_LENGTH - 1);
              return (
                <View key={i} style={{
                  width: 54, height: 64, borderRadius: 14, alignItems: "center", justifyContent: "center",
                  borderWidth: ch || active ? 2 : 1, borderColor: ch || active ? C.text : C.line, backgroundColor: ch ? inkA(0.04) : "transparent",
                }}>
                  <Text style={{ fontFamily: "Sora-Bold", fontSize: 26, color: C.text }}>{ch ?? ""}</Text>
                </View>
              );
            })}
            <TextInput
              ref={input} value={code} onChangeText={t => setCode(clean(t))}
              autoCapitalize="characters" autoCorrect={false} maxLength={CODE_LENGTH + 2}
              style={{ position: "absolute", opacity: 0, width: "100%", height: "100%" }}
              accessibilityLabel="Challenge code"
            />
          </Pressable>

          {complete && preview.isLoading && <ActivityIndicator color={C.text} style={{ marginTop: 30 }} />}
          {complete && preview.isError && (
            <Text style={{ fontFamily: "Sora-Medium", fontSize: 14, color: C.danger, textAlign: "center", marginTop: 24 }}>
              {(preview.error as Error)?.message || "No challenge has that code."}
            </Text>
          )}

          {p && (
            <View style={{ marginTop: 26, backgroundColor: C.card, borderRadius: 20, borderWidth: 1, borderColor: C.line, padding: 18, gap: 12 }}>
              <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                <Pill label={FORMAT_LABELS[p.challenge.format]} />
                <Pill label={timeLabel(p.challenge, todayStr())} strong />
              </View>
              <Text style={{ fontFamily: "Sora-Bold", fontSize: 20, color: C.text }}>{p.challenge.name}</Text>
              {p.challenge.description ? <Text style={{ fontFamily: "Sora", fontSize: 14, color: C.text2, lineHeight: 20 }}>{p.challenge.description}</Text> : null}
              <View style={{ gap: 8 }}>
                <Row icon={ListChecks} text={p.challenge.metrics.map(metricLabel).join(" · ")} />
                <Row icon={Calendar} text={`${fmtShortDate(p.challenge.startDate)} – ${fmtShortDate(p.challenge.endDate)}`} />
                <Row icon={Users} text={`${p.memberCount} ${p.memberCount === 1 ? "member" : "members"}${p.ownerName ? ` · made by ${p.ownerName}` : ""}`} />
              </View>
              <Faces faces={p.faces} total={p.memberCount} size={30} />
            </View>
          )}

          {p && !p.alreadyIn && p.challenge.format === "duos" && (
            <View style={{ marginTop: 22, gap: 10 }}>
              <Text style={{ fontFamily: "Sora-Bold", fontSize: 16, color: C.text }}>Pick your partner</Text>
              {p.openDuos.map(d => (
                <Option key={d.id} on={duo === d.id} onPress={() => setDuo(d.id)}>
                  <PersonAvatar person={d.members[0]} size={36} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text }}>Pair up with {d.members[0]?.name.split(" ")[0]}</Text>
                    {d.name ? <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted }}>{d.name}</Text> : null}
                  </View>
                </Option>
              ))}
              <Option on={duo === "new"} onPress={() => setDuo("new")}>
                <View style={{ width: 36, height: 36, borderRadius: 18, borderWidth: 1.5, borderStyle: "dashed", borderColor: C.faint, alignItems: "center", justifyContent: "center" }}>
                  <Plus size={16} color={C.muted} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text }}>Start a new pair</Text>
                  <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted }}>Your partner joins with the same code</Text>
                </View>
              </Option>
              {duo === "new" && (
                <TextInput value={pairName} onChangeText={setPairName} placeholder="Pair name (optional)" placeholderTextColor={C.muted} maxLength={30}
                  style={{ fontFamily: "Sora", fontSize: 15, color: C.text, borderWidth: 1, borderColor: C.line, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12 }} />
              )}
            </View>
          )}

          {join.isError && (
            <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: C.danger, marginTop: 14, textAlign: "center" }}>{(join.error as Error).message}</Text>
          )}

          {!p && (
            <View style={{ marginTop: 28, borderLeftWidth: 2, borderLeftColor: C.line, paddingLeft: 12 }}>
              <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.muted, lineHeight: 19 }}>
                Don't have a code? Ask whoever made the challenge. It's under Share on the challenge.
              </Text>
            </View>
          )}
        </ScrollView>

        {p && (
          <View style={{ paddingHorizontal: 20, paddingVertical: 12 }}>
            <Pressable
              onPress={() => (p.alreadyIn ? router.replace(`/challenge/${p.challenge.id}` as any) : join.mutate())}
              disabled={join.isPending}
              style={({ pressed }) => ({ backgroundColor: C.text, borderRadius: 999, paddingVertical: 16, alignItems: "center", opacity: pressed || join.isPending ? 0.8 : 1 })}>
              {join.isPending ? <ActivityIndicator color={C.bg} /> : (
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 16, color: C.bg }}>{p.alreadyIn ? "You're in. Open it" : "Join challenge"}</Text>
              )}
            </Pressable>
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Row({ icon: Icon, text }: { icon: any; text: string }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <Icon size={14} color={C.muted} />
      <Text style={{ flex: 1, fontFamily: "Sora-Medium", fontSize: 13, color: C.text2 }} numberOfLines={2}>{text}</Text>
    </View>
  );
}

function Option({ on, onPress, children }: { on: boolean; onPress: () => void; children: React.ReactNode }) {
  return (
    <Pressable onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderRadius: 16,
        borderWidth: on ? 2 : 1, borderColor: on ? C.text : C.line, opacity: pressed ? 0.8 : 1,
      })}>
      {children}
      <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: on ? 0 : 1.5, borderColor: C.faint, backgroundColor: on ? C.text : "transparent", alignItems: "center", justifyContent: "center" }}>
        {on && <Check size={13} color={C.bg} strokeWidth={3} />}
      </View>
    </Pressable>
  );
}
