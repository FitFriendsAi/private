import { ScrollView, View, Text, Pressable, Image } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Target, Users, Award, Settings, ChevronRight, MessageCircle } from "lucide-react-native";
import { apiRequest } from "@/lib/api";
import { PersonAvatar, WebsiteLink, photoUri, useMe, useFollows, useUnreadCount } from "@/components/social";
import { C, getAppearance, setAppearance, type Appearance } from "@/lib/theme";

const LINKS = [
  { title: "Goals & coach",   sub: "Targets, weight goals, AI check-in", Icon: Target,          path: "/(tabs)/goals" },
  { title: "Friends",         sub: "Activity and shared routines",       Icon: Users,           path: "/(tabs)/friends" },
  { title: "Chats",           sub: "Messages with friends",              Icon: MessageCircle,   path: "/messages" },
  { title: "Badges",          sub: "Records and milestones",             Icon: Award,           path: "/badges" },
  { title: "Settings",        sub: "Body profile, weigh-ins, sign out",  Icon: Settings,        path: "/(tabs)/settings" },
];

const MODES: { key: Appearance; label: string }[] = [
  { key: "light", label: "Light" },
  { key: "dark", label: "Dark" },
  { key: "system", label: "Auto" },
];

export default function ProfileScreen() {
  const router = useRouter();
  const { data: me } = useMe();
  const { data: follows } = useFollows();
  const unread = useUnreadCount();
  const { data: targets } = useQuery<any>({ queryKey: ["/api/targets"], queryFn: () => apiRequest("GET", "/api/targets") });
  const mode = getAppearance();

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top"]}>
      <ScrollView
        contentContainerStyle={{ padding: 20, paddingBottom: 32, width: "100%", maxWidth: 560, alignSelf: "center" }}
        showsVerticalScrollIndicator={false}
      >
        {/* Cover + photo */}
        <View style={{ height: 120, borderRadius: 22, overflow: "hidden", backgroundColor: C.card, marginTop: 8 }}>
          {me?.coverUrl ? <Image source={{ uri: photoUri(me.coverUrl)! }} style={{ width: "100%", height: "100%" }} resizeMode="cover" /> : null}
        </View>
        <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", marginTop: -40, paddingHorizontal: 12 }}>
          <View style={{ padding: 4, borderRadius: 50, backgroundColor: C.bg }}>
            {me ? <PersonAvatar person={{ ...me, color: C.text }} size={84} /> : <View style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: C.card }} />}
          </View>
          <Pressable onPress={() => router.push("/edit-profile" as any)}
            style={({ pressed }) => ({ height: 36, paddingHorizontal: 16, borderRadius: 999, borderWidth: 1, borderColor: C.line, justifyContent: "center", marginBottom: 6, opacity: pressed ? 0.6 : 1 })}>
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text }}>Edit profile</Text>
          </Pressable>
        </View>
        <View style={{ paddingHorizontal: 4, marginTop: 10, marginBottom: 22 }}>
          <Text style={{ fontFamily: "Sora-Bold", fontSize: 24, color: C.text }} numberOfLines={1}>{me?.name ?? ""}</Text>
          {me?.username ? <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.muted, marginTop: 1 }}>@{me.username}</Text> : null}
          {me?.bio ? <Text style={{ fontFamily: "Sora", fontSize: 13, lineHeight: 19, color: C.text2, marginTop: 4 }}>{me.bio}</Text> : null}
          {me?.website ? <View style={{ marginTop: 6 }}><WebsiteLink url={me.website} /></View> : null}
          <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, marginTop: 4 }} numberOfLines={1}>
            {targets?.calories ? `${Math.round(targets.calories).toLocaleString()} kcal · ${Math.round(targets.proteinG ?? 0)} g protein a day` : me?.email ?? ""}
          </Text>
          <View style={{ flexDirection: "row", gap: 18, marginTop: 12 }}>
            {([["followers", follows?.followers.length, "Followers"], ["following", follows?.following.length, "Following"]] as const).map(([tab, n, label]) => (
              <Pressable key={tab} onPress={() => router.push(`/people?tab=${tab}` as any)} hitSlop={6}>
                <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.muted }}>
                  <Text style={{ fontFamily: "Sora-Bold", color: C.text }}>{n ?? 0}</Text> {label}
                </Text>
              </Pressable>
            ))}
            {follows?.requests.length ? (
              <Pressable onPress={() => router.push("/people?tab=requests" as any)} hitSlop={6}>
                <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.muted }}>
                  <Text style={{ fontFamily: "Sora-Bold", color: C.text }}>{follows.requests.length}</Text> Requests
                </Text>
              </Pressable>
            ) : null}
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
            {path === "/messages" && unread > 0 ? (
              <View style={{ minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, backgroundColor: C.text, alignItems: "center", justifyContent: "center" }}>
                <Text style={{ fontFamily: "Sora-Bold", fontSize: 10, color: C.bg }}>{unread}</Text>
              </View>
            ) : null}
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
