import { useState } from "react";
import { ScrollView, View, Text, Pressable } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Settings, Sparkles, ChevronRight, Pencil, Ban, Flag, Camera, CalendarCheck } from "lucide-react-native";
import { apiRequest } from "@/lib/api";
import { WebsiteLink, useMe, useFollows } from "@/components/social";
import { ProfileHeader, FeedRow, DateSquare, ago } from "@/components/profile/ProfileHeader";
import { BadgeEmblem } from "@/components/badges/BadgeEmblem";
import { PostGrid } from "@/components/feed/PostGrid";
import { RecapBanner } from "@/components/feed/RecapBanner";
import type { BadgeDef } from "@shared/badges";
import { C, getAppearance, setAppearance, type Appearance } from "@/lib/theme";

const MODES: { key: Appearance; label: string }[] = [
  { key: "light", label: "Light" },
  { key: "dark", label: "Dark" },
  { key: "system", label: "Auto" },
];
const TABS = ["Posts", "Activity", "Badges", "About"];
type Badge = BadgeDef & { earned: boolean; earnedAt: string | null };

export default function ProfileScreen() {
  const router = useRouter();
  const { data: me } = useMe();
  const { data: follows } = useFollows();
  // Your own card (streak, workouts, points)
  const { data: card } = useQuery<any>({ queryKey: ["/api/friends", me?.id], queryFn: () => apiRequest("GET", `/api/friends/${me!.id}`), enabled: !!me });
  const [tab, setTab] = useState("Posts");
  const back = () => (router.canGoBack() ? router.back() : router.navigate("/(tabs)"));

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top"]}>
      <ScrollView contentContainerStyle={{ paddingBottom: 40, width: "100%", maxWidth: 560, alignSelf: "center" }} showsVerticalScrollIndicator={false}>
        <ProfileHeader
          person={me}
          subtitle={me?.username ? `@${me.username}` : null}
          stats={[
            { label: "Workouts", value: card?.workouts ?? "–" },
            { label: "Followers", value: follows?.followers.length ?? 0, onPress: () => router.push("/people?tab=followers" as any) },
            { label: "Following", value: follows?.following.length ?? 0, onPress: () => router.push("/people?tab=following" as any) },
          ]}
          meta={follows?.requests.length ? (
            <Pressable onPress={() => router.push("/people?tab=requests" as any)} hitSlop={6} style={{ marginTop: 8 }}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text }}>
                {follows.requests.length} follow {follows.requests.length === 1 ? "request" : "requests"} →
              </Text>
            </Pressable>
          ) : null}
          onBack={back}
          right={
            <Pressable onPress={() => router.navigate("/(tabs)/settings")} hitSlop={10} accessibilityLabel="Settings">
              <Settings size={23} color={C.text} strokeWidth={1.75} />
            </Pressable>
          }
          primary={{ label: "Edit profile", onPress: () => router.push("/edit-profile" as any), Icon: Pencil }}
          secondary={{ label: "AI Coach", onPress: () => router.navigate("/(tabs)/goals"), Icon: Sparkles }}
          tabs={TABS} tab={tab} onTab={setTab}
        />
        <View style={{ paddingHorizontal: 20, paddingTop: 6 }}>
          {tab === "Posts" && me?.id && <PostGrid authorId={me.id} mine emptyText="Your posts show up here, along with your shared workouts, badges and challenge wins." />}
          {tab === "Activity" && <View style={{ paddingHorizontal: 16, paddingTop: 12 }}><RecapBanner /></View>}
          {tab === "Activity" && <ActivityTab />}
          {tab === "Badges" && <BadgesTab />}
          {tab === "About" && <AboutTab me={me} />}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function ActivityTab() {
  const router = useRouter();
  const { data: workouts = [], isLoading } = useQuery<any[]>({
    queryKey: ["/api/workouts"],
    queryFn: () => apiRequest("GET", "/api/workouts?limit=30"),
  });
  const done = workouts.filter(w => w.completedAt).slice(0, 15);
  if (isLoading) return null;
  if (!done.length) return <Empty text="Your finished workouts show up here." />;
  return (
    <View>
      {done.map((w, i) => {
        const d = new Date(w.date + "T12:00:00");
        return (
          <View key={w.id} style={{ borderTopWidth: i ? 1 : 0, borderTopColor: C.line }}>
            <FeedRow
              title={w.name}
              line1={[ago(w.date), w.durationMinutes ? `${w.durationMinutes} min` : null].filter(Boolean).join(" · ")}
              line2={d.toLocaleDateString("en-US", { weekday: "long" })}
              onPress={() => router.push({ pathname: "/workout-detail/[workoutId]", params: { workoutId: String(w.id) } })}
              square={<DateSquare d={d} />}
            />
          </View>
        );
      })}
    </View>
  );
}

function BadgesTab() {
  const router = useRouter();
  const { data: badges = [] } = useQuery<Badge[]>({ queryKey: ["/api/badges"], queryFn: () => apiRequest("GET", "/api/badges") });
  const earned = badges.filter(b => b.earned).sort((a, b) => (b.earnedAt ?? "").localeCompare(a.earnedAt ?? ""));
  return (
    <View style={{ paddingTop: 12 }}>
      {earned.length ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
          {earned.slice(0, 9).map(b => (
            <View key={b.id} style={{ width: "33.33%", alignItems: "center", paddingVertical: 12 }}>
              <BadgeEmblem id={b.id} tier={b.tier} earned color={C.text} faint={C.faint} size={58} />
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: C.text, marginTop: 8, textAlign: "center" }} numberOfLines={2}>{b.label}</Text>
            </View>
          ))}
        </View>
      ) : <Empty text="Finish workouts and hit records to earn badges." />}
      <Pressable onPress={() => router.push("/badges" as any)}
        style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 16, borderTopWidth: 1, borderTopColor: C.line, marginTop: 8, opacity: pressed ? 0.6 : 1 })}>
        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text }}>Trophy case · {earned.length} of {badges.length}</Text>
        <ChevronRight size={18} color={C.muted} />
      </Pressable>
    </View>
  );
}

function AboutTab({ me }: { me: any }) {
  const router = useRouter();
  const mode = getAppearance();
  const { data: targets } = useQuery<any>({ queryKey: ["/api/targets"], queryFn: () => apiRequest("GET", "/api/targets") });
  return (
    <View style={{ paddingTop: 14 }}>
      {me?.bio ? <Text style={{ fontFamily: "Sora", fontSize: 15, lineHeight: 22, color: C.text }}>{me.bio}</Text> : null}
      {me?.website ? <View style={{ marginTop: 8 }}><WebsiteLink url={me.website} /></View> : null}
      {targets?.calories ? (
        <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.muted, marginTop: me?.bio || me?.website ? 10 : 0 }}>
          Daily plan: {Math.round(targets.calories).toLocaleString()} kcal · {Math.round(targets.proteinG ?? 0)} g protein
        </Text>
      ) : null}

      {[
        { title: "AI Coach", sub: "Your plan, weekly check-ins and goals", Icon: Sparkles, go: () => router.navigate("/(tabs)/goals") },
        { title: "Weekly recap", sub: "Your week in numbers, ready to share", Icon: CalendarCheck, go: () => router.push("/recap" as any) },
        { title: "Settings", sub: "Body profile, weigh-ins, sign out", Icon: Settings, go: () => router.navigate("/(tabs)/settings") },
        { title: "Blocked accounts", sub: "People you've blocked", Icon: Ban, go: () => router.push("/blocked" as any) },
        ...(me?.isAdmin ? [{ title: "Reports", sub: "Review reported posts and comments", Icon: Flag, go: () => router.push("/moderation" as any) }] : []),
      ].map(({ title, sub, Icon, go }) => (
        <Pressable key={title} onPress={go}
          style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 16, borderTopWidth: 1, borderTopColor: C.line, marginTop: title === "AI Coach" ? 18 : 0, opacity: pressed ? 0.6 : 1 })}>
          <Icon size={20} color={C.text} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text }}>{title}</Text>
            <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, marginTop: 2 }}>{sub}</Text>
          </View>
          <ChevronRight size={18} color={C.muted} />
        </Pressable>
      ))}

      <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text, marginTop: 18, marginBottom: 10 }}>Appearance</Text>
      <View style={{ flexDirection: "row", backgroundColor: C.card, borderRadius: 14, padding: 4 }}>
        {MODES.map(m => (
          <Pressable key={m.key} onPress={() => mode !== m.key && setAppearance(m.key)} accessibilityState={{ selected: mode === m.key }}
            style={{ flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: "center", backgroundColor: mode === m.key ? C.text : "transparent" }}>
            <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: mode === m.key ? C.bg : C.muted }}>{m.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function Empty({ text }: { text: string }) {
  return <Text style={{ fontFamily: "Sora", fontSize: 14, color: C.muted, textAlign: "center", paddingVertical: 40 }}>{text}</Text>;
}
