/** Your week: workouts, lifting, new bests, steps and protein, with sharing. */
import { useState } from "react";
import { View, Text, Pressable, ScrollView, ActivityIndicator } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowLeft, ChevronLeft, ChevronRight, Send, ImageDown } from "lucide-react-native";
import { C } from "@/lib/theme";
import { apiRequest } from "@/lib/api";
import { todayStr } from "@/lib/utils";
import { FEED_KEY } from "@/lib/posts";
import { RecapCard } from "@/components/feed/PostSlides";
import { canMakeStory, shareStory } from "@/lib/storyCard";
import { useMe } from "@/components/social";
import { AudienceToggle } from "@/components/feed/AudienceToggle";
import { changePct, mondayOf } from "@shared/recap";
import { weekLabel, type Audience, type FeedPost, type RecapPostData } from "@shared/posts";
import { shiftYmd } from "@shared/challenges";
import { useQueryClient } from "@tanstack/react-query";

export default function RecapScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const today = todayStr();
  const thisWeek = mondayOf(today);
  const [week, setWeek] = useState(useLocalSearchParams<{ last?: string }>().last === "1" ? shiftYmd(thisWeek, -7) : thisWeek);
  const [audience, setAudience] = useState<Audience>("followers");
  const [note, setNote] = useState("");
  const { data: me } = useMe();
  const { data: r, isLoading, isError } = useQuery<RecapPostData>({
    queryKey: ["/api/recap", week],
    queryFn: () => apiRequest("GET", `/api/recap?today=${today}&week=${week}`),
  });
  const share = useMutation({
    mutationFn: () => apiRequest("POST", "/api/recap/share", { today, week, audience }) as Promise<FeedPost>,
    onSuccess: (p) => { qc.invalidateQueries({ queryKey: [FEED_KEY] }); router.push(`/post/${p.id}` as any); },
  });
  const flash = (t: string) => { setNote(t); setTimeout(() => setNote(""), 2200); };
  const asPost = (d: RecapPostData): FeedPost => ({
    id: 0, kind: "recap", data: d, body: null, photos: [], createdAt: new Date().toISOString(), audience, mine: true,
    likes: 0, liked: false, comments: 0,
    author: { id: me?.id ?? 0, name: me?.name ?? "Me", username: me?.username ?? null, avatarUrl: null, initials: "", color: "" },
  } as FeedPost);

  const back = () => (router.canGoBack() ? router.back() : router.navigate("/(tabs)/profile" as any));
  const empty = r && !r.workouts && !r.steps && !r.foodDays;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top"]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 }}>
        <Pressable onPress={back} hitSlop={10} accessibilityLabel="Back"><ArrowLeft size={22} color={C.text} /></Pressable>
        <Text style={{ fontFamily: "Sora-Bold", fontSize: 20, color: C.text, flex: 1 }}>Weekly recap</Text>
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 48, gap: 16, width: "100%", maxWidth: 560, alignSelf: "center" }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Pressable onPress={() => setWeek(shiftYmd(week, -7))} hitSlop={10} accessibilityLabel="Previous week" style={{ padding: 6 }}>
            <ChevronLeft size={22} color={C.text} />
          </Pressable>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text }}>
            {week === thisWeek ? "This week" : week === shiftYmd(thisWeek, -7) ? "Last week" : weekLabel(week, shiftYmd(week, 6))}
          </Text>
          <Pressable onPress={() => week < thisWeek && setWeek(shiftYmd(week, 7))} disabled={week >= thisWeek} hitSlop={10} accessibilityLabel="Next week"
            style={{ padding: 6, opacity: week >= thisWeek ? 0.25 : 1 }}>
            <ChevronRight size={22} color={C.text} />
          </Pressable>
        </View>

        {isLoading ? <ActivityIndicator color={C.text} style={{ paddingVertical: 60 }} />
          : isError || !r ? <Text style={{ fontFamily: "Sora", fontSize: 14, color: C.muted, textAlign: "center", paddingVertical: 40 }}>Couldn't load this week.</Text>
          : (
            <>
              <View style={{ backgroundColor: "#0B0B0B", borderRadius: 24, minHeight: 360, overflow: "hidden" }}>
                <RecapCard d={r} />
              </View>
              {r.partial && <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, textAlign: "center", marginTop: -6 }}>The week isn't over yet. Numbers so far.</Text>}

              <View style={{ backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.line, padding: 16, gap: 10 }}>
                <Line label="Workouts" value={`${r.workouts}`} note={changePct(r.workouts, r.previous.workouts)} />
                <Line label="Weight lifted" value={`${r.volumeLbs.toLocaleString()} lb`} note={changePct(r.volumeLbs, r.previous.volumeLbs)} />
                <Line label="Time training" value={`${r.minutes} min`} />
                <Line label="Sets" value={`${r.sets}`} />
                {r.steps > 0 && <Line label="Steps" value={r.steps.toLocaleString()} note={`${Math.round(r.steps / Math.max(1, r.stepDays)).toLocaleString()} a day`} />}
                {r.foodDays > 0 && <Line label="Protein target hit" value={`${r.proteinDays} of ${r.foodDays} days logged`} note={`${r.proteinTarget} g goal`} />}
                <Line label="Streak" value={`${r.streakWeeks} ${r.streakWeeks === 1 ? "week" : "weeks"}`} />
              </View>

              {r.newBests.length > 0 && (
                <View style={{ gap: 8 }}>
                  <Text style={{ fontFamily: "Sora-Bold", fontSize: 16, color: C.text }}>New bests</Text>
                  {r.newBests.map(b => (
                    <View key={b.name} style={{ flexDirection: "row", alignItems: "center", backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.line, padding: 14 }}>
                      <Text style={{ flex: 1, fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text }} numberOfLines={1}>{b.name}</Text>
                      <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.text2 }}>{b.previousLbs} → <Text style={{ fontFamily: "Sora-Bold", color: C.text }}>{b.e1rmLbs} lb</Text></Text>
                    </View>
                  ))}
                  <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted }}>Estimated one-rep max from your best set.</Text>
                </View>
              )}

              {empty ? (
                <Text style={{ fontFamily: "Sora", fontSize: 14, color: C.muted, textAlign: "center", paddingVertical: 8 }}>Nothing logged this week yet.</Text>
              ) : (
                <View style={{ gap: 10, marginTop: 4 }}>
                  <Text style={{ fontFamily: "Sora-Bold", fontSize: 16, color: C.text }}>Share your week</Text>
                  <AudienceToggle value={audience} onChange={setAudience} />
                  {share.isError && <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: C.danger }}>{(share.error as Error).message}</Text>}
                  <Pressable onPress={() => share.mutate()} disabled={share.isPending}
                    style={({ pressed }) => ({ flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", backgroundColor: C.text, borderRadius: 999, paddingVertical: 14, opacity: pressed || share.isPending ? 0.8 : 1 })}>
                    {share.isPending ? <ActivityIndicator color={C.bg} /> : <><Send size={16} color={C.bg} /><Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.bg }}>Post to your feed</Text></>}
                  </Pressable>
                  {canMakeStory(asPost(r)) && (
                    <Pressable onPress={async () => { const x = await shareStory(asPost(r)); if (x !== "shared") flash(x === "downloaded" ? "Saved the image" : "Couldn't make the image"); }}
                      style={({ pressed }) => ({ flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: C.line, borderRadius: 999, paddingVertical: 14, opacity: pressed ? 0.7 : 1 })}>
                      <ImageDown size={16} color={C.text} />
                      <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text }}>Story image</Text>
                    </Pressable>
                  )}
                  {note ? <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.muted, textAlign: "center" }}>{note}</Text> : null}
                </View>
              )}
            </>
          )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Line({ label, value, note }: { label: string; value: string; note?: string | null }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "baseline", gap: 10 }}>
      <Text style={{ flex: 1, fontFamily: "Sora", fontSize: 14, color: C.text2 }}>{label}</Text>
      <View style={{ alignItems: "flex-end" }}>
        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text }}>{value}</Text>
        {note ? <Text style={{ fontFamily: "Sora", fontSize: 11, color: C.muted }}>{note}</Text> : null}
      </View>
    </View>
  );
}
