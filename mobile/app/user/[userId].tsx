/**
 * Someone's public profile: who they are and their public posts. Opened from
 * the Everyone feed, search and notifications. Once you follow them, their
 * full profile (stats, compare) is at /friend/[userId].
 */
import { useEffect, useState } from "react";
import { View, Text, Pressable, ScrollView, ActivityIndicator } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MoreHorizontal, UserPlus, Hand } from "lucide-react-native";
import { C } from "@/lib/theme";
import { apiRequest } from "@/lib/api";
import { ProfileHeader } from "@/components/profile/ProfileHeader";
import { PostGrid } from "@/components/feed/PostGrid";
import { confirmBlock, useBlock } from "@/components/feed/Moderation";
import { useFollowActions } from "@/components/social";
import { NudgeSheet } from "@/components/social/Nudge";

export interface PublicProfile {
  id: number; name: string; username: string | null; bio: string | null; website: string | null;
  avatarUrl: string | null; coverUrl: string | null; initials: string; color: string;
  followers: number; following: number; badges: number;
  iFollow: "self" | "none" | "requested" | "following";
  followsMe: boolean;
}

export default function PublicProfileScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const userId = Number(useLocalSearchParams<{ userId: string }>().userId);
  const key = ["/api/users", userId, "profile"];
  const { data: p, isLoading, isError } = useQuery<PublicProfile>({ queryKey: key, queryFn: () => apiRequest("GET", `/api/users/${userId}/profile`) });
  const { follow, unfollow } = useFollowActions();
  const blockUser = useBlock();
  const [nudging, setNudging] = useState(false);
  const back = () => (router.canGoBack() ? router.back() : router.navigate("/(tabs)/friends" as any));

  // Already following (or yourself): the full profile has everything
  useEffect(() => {
    if (p?.iFollow === "following") router.replace(`/friend/${userId}` as any);
    if (p?.iFollow === "self") router.replace("/(tabs)/profile" as any);
  }, [p?.iFollow]);

  const refresh = () => qc.invalidateQueries({ queryKey: key });

  if (isLoading) return <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}><ActivityIndicator color={C.text} style={{ marginTop: 80 }} /></SafeAreaView>;
  if (isError || !p) return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg, alignItems: "center", justifyContent: "center", gap: 14 }}>
      <Text style={{ fontFamily: "Sora", fontSize: 15, color: C.muted }}>This profile isn't available.</Text>
      <Pressable onPress={back}><Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text }}>Go back</Text></Pressable>
    </SafeAreaView>
  );

  const requested = p.iFollow === "requested";
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top"]}>
      <ScrollView contentContainerStyle={{ paddingBottom: 56 }} showsVerticalScrollIndicator={false}>
        <ProfileHeader
          person={p}
          subtitle={p.username ? `@${p.username}` : null}
          meta={
            <View style={{ marginTop: 4, gap: 4 }}>
              <Text style={{ fontFamily: "Sora", fontSize: 14, color: C.text2 }}>
                {p.followers} {p.followers === 1 ? "follower" : "followers"} · {p.following} following · {p.badges} {p.badges === 1 ? "badge" : "badges"}
              </Text>
              {p.followsMe ? <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted }}>Follows you</Text> : null}
            </View>
          }
          onBack={back}
          right={
            <Pressable hitSlop={10} accessibilityLabel={`Block ${p.name}`}
              onPress={() => confirmBlock(p.name, () => blockUser.mutate(p.id, { onSuccess: back }))}>
              <MoreHorizontal size={23} color={C.text} />
            </Pressable>
          }
          primary={requested
            ? { label: "Requested", onPress: () => unfollow.mutate(p.id, { onSuccess: refresh }) }
            : { label: p.followsMe ? "Follow back" : "Follow", Icon: UserPlus, onPress: () => follow.mutate(p.id, { onSuccess: refresh }) }}
          secondary={p.followsMe ? { label: "Nudge", Icon: Hand, onPress: () => setNudging(true) } : undefined}
          tabs={["Posts"]}
          tab="Posts"
          onTab={() => {}}
        />
        <View style={{ paddingHorizontal: 2, paddingTop: 4 }}>
          <PostGrid authorId={p.id} emptyText={`${p.name.split(" ")[0]} hasn't shared anything publicly yet.`} />
        </View>
        {requested ? (
          <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.muted, textAlign: "center", paddingHorizontal: 32, paddingTop: 16 }}>
            Once {p.name.split(" ")[0]} approves your request you'll see their stats and follower-only posts.
          </Text>
        ) : null}
      </ScrollView>
      {nudging ? <NudgeSheet person={p} onClose={() => setNudging(false)} /> : null}
    </SafeAreaView>
  );
}
