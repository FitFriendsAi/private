// Followers / Following / Requests — one list, styled like a social followers page.
import { useState } from "react";
import { View, Text, ScrollView, Pressable, TextInput, ActivityIndicator } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ChevronLeft, Search, X } from "lucide-react-native";
import { C } from "@/lib/theme";
import {
  PersonAvatar, FollowButton, confirmUnfollow, useFollows, useFollowActions, type FollowPerson,
} from "@/components/social";

type Tab = "followers" | "following" | "requests";

export default function PeopleScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<Tab>(params.tab === "following" || params.tab === "requests" ? params.tab : "followers");
  const [q, setQ] = useState("");
  const { data, isLoading } = useFollows();
  const { follow, unfollow, approve, remove } = useFollowActions();

  const lists = { followers: data?.followers ?? [], following: data?.following ?? [], requests: data?.requests ?? [] };
  const tabs: { key: Tab; label: string }[] = [
    { key: "followers", label: `${lists.followers.length} Followers` },
    { key: "following", label: `${lists.following.length} Following` },
    ...(lists.requests.length || tab === "requests" ? [{ key: "requests" as Tab, label: `${lists.requests.length} Requests` }] : []),
  ];
  const needle = q.trim().toLowerCase();
  const shown = lists[tab].filter(p => !needle || p.name.toLowerCase().includes(needle) || !!p.username?.includes(needle.replace(/^@/, "")));

  const busyFor = (p: FollowPerson) =>
    (follow.isPending && follow.variables === p.id) || (unfollow.isPending && unfollow.variables === p.id);

  function toggle(p: FollowPerson) {
    if (p.iFollow === "none") follow.mutate(p.id);
    else if (p.iFollow === "requested") unfollow.mutate(p.id);
    else confirmUnfollow(p.name, () => unfollow.mutate(p.id));
  }

  const subtitle = (p: FollowPerson) => [
    p.username ? `@${p.username}` : null,
    p.bio || (p.streak > 0 ? `${p.streak}-week streak` : p.workouts > 0 ? `${p.workouts} workouts` : "New to Balunce"),
  ].filter(Boolean).join(" · ");

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top"]}>
      <View style={{ width: "100%", maxWidth: 560, alignSelf: "center", flex: 1 }}>
        <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingTop: 8, height: 52 }}>
          <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/friends"))} hitSlop={10} style={{ padding: 6 }} accessibilityLabel="Back">
            <ChevronLeft size={24} color={C.text} />
          </Pressable>
          <Text style={{ flex: 1, textAlign: "center", fontFamily: "Sora-SemiBold", fontSize: 16, color: C.text, marginRight: 36 }}>People</Text>
        </View>

        <View style={{ flexDirection: "row", paddingHorizontal: 20, gap: 22, borderBottomWidth: 1, borderBottomColor: C.line }}>
          {tabs.map(t => (
            <Pressable key={t.key} onPress={() => setTab(t.key)} accessibilityState={{ selected: tab === t.key }}
              style={{ paddingVertical: 12, borderBottomWidth: 2, borderBottomColor: tab === t.key ? C.text : "transparent", marginBottom: -1 }}>
              <Text style={{ fontFamily: tab === t.key ? "Sora-SemiBold" : "Sora", fontSize: 14, color: tab === t.key ? C.text : C.muted }}>{t.label}</Text>
            </Pressable>
          ))}
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: C.card, borderRadius: 14, marginHorizontal: 20, marginTop: 16, marginBottom: 6, paddingHorizontal: 14, height: 44 }}>
          <Search size={16} color={C.muted} />
          <TextInput value={q} onChangeText={setQ} placeholder="Search" placeholderTextColor={C.muted}
            style={{ flex: 1, fontFamily: "Sora", fontSize: 14, color: C.text, outlineStyle: "none" } as any} />
          {q ? <Pressable onPress={() => setQ("")} hitSlop={8}><X size={16} color={C.muted} /></Pressable> : null}
        </View>

        <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          {isLoading ? <ActivityIndicator color={C.text} style={{ marginTop: 40 }} /> : shown.length === 0 ? (
            <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.muted, textAlign: "center", marginTop: 40 }}>
              {needle ? "No one matches that name" : tab === "followers" ? "No followers yet" : tab === "following" ? "You're not following anyone yet" : "No requests"}
            </Text>
          ) : shown.map(p => (
            <View key={p.id} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10 }}>
              <Pressable
                onPress={() => p.iFollow === "following" && router.push(`/friend/${p.id}` as any)}
                style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 12, minWidth: 0 }}
              >
                <PersonAvatar person={p} size={50} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text }} numberOfLines={1}>{p.name}</Text>
                  <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, marginTop: 2 }} numberOfLines={1}>{subtitle(p)}</Text>
                </View>
              </Pressable>
              {tab === "requests" ? (
                <View style={{ flexDirection: "row", gap: 6 }}>
                  <Pressable onPress={() => p.requestId && approve.mutate(p.requestId)} disabled={approve.isPending}
                    style={({ pressed }) => ({ height: 32, paddingHorizontal: 14, borderRadius: 999, backgroundColor: C.text, justifyContent: "center", opacity: pressed ? 0.6 : 1 })}>
                    <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.bg }}>Approve</Text>
                  </Pressable>
                  <Pressable onPress={() => remove.mutate(p.id)} accessibilityLabel={`Decline ${p.name}`}
                    style={({ pressed }) => ({ width: 32, height: 32, borderRadius: 16, borderWidth: 1, borderColor: C.line, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.6 : 1 })}>
                    <X size={14} color={C.text} />
                  </Pressable>
                </View>
              ) : (
                <FollowButton state={p.iFollow} followsMe={p.followsMe} busy={busyFor(p)} onPress={() => toggle(p)} compact />
              )}
            </View>
          ))}
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}
