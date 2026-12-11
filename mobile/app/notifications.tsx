/** Activity: likes, comments, mentions, follows, challenges and nudges. */
import { useEffect, useRef } from "react";
import { View, Text, Pressable, ScrollView, Image, ActivityIndicator, RefreshControl } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { ArrowLeft, Heart, MessageCircle, AtSign, UserPlus, UserCheck, Trophy, Hand } from "lucide-react-native";
import { C } from "@/lib/theme";
import { useMarkNoticesRead, useNotices } from "@/lib/notifications";
import { PersonAvatar, photoUri, useFollowActions, useFollows } from "@/components/social";
import { noticeLine, type Notice } from "@shared/notifications";
import { timeAgo } from "@shared/posts";

const KIND_ICON: Record<Notice["kind"], any> = {
  like: Heart, comment: MessageCircle, mention: AtSign, follow_request: UserPlus, follow_accepted: UserCheck,
  challenge_joined: Trophy, challenge_passed: Trophy, nudge: Hand,
};

export default function NotificationsScreen() {
  const router = useRouter();
  const { data, isLoading, isError, refetch, isRefetching } = useNotices();
  const markRead = useMarkNoticesRead();
  const { data: follows } = useFollows();
  const { approve, remove } = useFollowActions();
  const marked = useRef(false);

  // Seen now: clear the badge (rows that were unread keep their dot until you leave)
  useEffect(() => {
    if (data && !marked.current) { marked.current = true; void markRead(); }
  }, [data]);

  const following = new Set((follows?.following ?? []).map(p => p.id));
  const requests = new Map((follows?.requests ?? []).map(p => [p.id, p.requestId]));

  const open = (n: Notice) => {
    if (n.postId) return router.push(`/post/${n.postId}` as any);
    if (n.challengeId) return router.push(`/challenge/${n.challengeId}` as any);
    if (n.kind === "follow_request") return router.push("/people?tab=requests" as any);
    if (n.actor) return router.push((following.has(n.actor.id) ? `/friend/${n.actor.id}` : `/user/${n.actor.id}`) as any);
  };

  const fresh = (data ?? []).filter(n => !n.read);
  const earlier = (data ?? []).filter(n => n.read);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top"]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 }}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.navigate("/(tabs)/friends" as any))} hitSlop={10} accessibilityLabel="Back">
          <ArrowLeft size={22} color={C.text} />
        </Pressable>
        <Text style={{ fontFamily: "Sora-Bold", fontSize: 20, color: C.text }}>Notifications</Text>
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: 40, width: "100%", maxWidth: 560, alignSelf: "center" }}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} />}>
        {isLoading ? <ActivityIndicator color={C.text} style={{ paddingVertical: 40 }} />
          : isError ? <Empty text="Couldn't load notifications." />
          : !data?.length ? <Empty text="Nothing yet. Likes, comments, follows and challenge updates show up here." />
          : (
            <>
              {fresh.length > 0 && <Heading text="New" />}
              {fresh.map(n => <Row key={n.id} n={n} onPress={() => open(n)} requestId={n.kind === "follow_request" && n.actor ? requests.get(n.actor.id) : undefined}
                onApprove={id => approve.mutate(id)} onDecline={() => n.actor && remove.mutate(n.actor.id)} />)}
              {earlier.length > 0 && <Heading text="Earlier" />}
              {earlier.map(n => <Row key={n.id} n={n} onPress={() => open(n)} requestId={n.kind === "follow_request" && n.actor ? requests.get(n.actor.id) : undefined}
                onApprove={id => approve.mutate(id)} onDecline={() => n.actor && remove.mutate(n.actor.id)} />)}
            </>
          )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Row({ n, onPress, requestId, onApprove, onDecline }: {
  n: Notice; onPress: () => void; requestId?: number; onApprove: (requestId: number) => void; onDecline: () => void;
}) {
  const Icon = KIND_ICON[n.kind];
  const thumb = n.preview?.photoUrl ? photoUri(n.preview.photoUrl) : null;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: pressed ? C.card : "transparent" })}>
      <View>
        {n.actor ? <PersonAvatar person={n.actor} size={44} /> : (
          <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: C.card, alignItems: "center", justifyContent: "center" }}><Icon size={18} color={C.text} /></View>
        )}
        {n.actor && (
          <View style={{ position: "absolute", right: -3, bottom: -3, width: 20, height: 20, borderRadius: 10, backgroundColor: C.text, borderWidth: 2, borderColor: C.bg, alignItems: "center", justifyContent: "center" }}>
            <Icon size={10} color={C.bg} fill={n.kind === "like" ? C.bg : "transparent"} />
          </View>
        )}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ fontFamily: "Sora", fontSize: 14, color: C.text, lineHeight: 20 }} numberOfLines={3}>
          {noticeLine(n)} <Text style={{ color: C.muted, fontSize: 12 }}>{timeAgo(n.createdAt)}</Text>
        </Text>
        {requestId ? (
          <View style={{ flexDirection: "row", gap: 8, marginTop: 8 }}>
            <Pressable onPress={() => onApprove(requestId)} style={{ backgroundColor: C.text, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 7 }}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: C.bg }}>Approve</Text>
            </Pressable>
            <Pressable onPress={onDecline} style={{ borderWidth: 1, borderColor: C.line, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 7 }}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: C.text }}>Decline</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
      {thumb ? <Image source={{ uri: thumb }} style={{ width: 44, height: 44, borderRadius: 8, backgroundColor: C.card }} /> : null}
      {!n.read && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: C.danger }} />}
    </Pressable>
  );
}

function Heading({ text }: { text: string }) {
  return <Text style={{ fontFamily: "Sora-Bold", fontSize: 15, color: C.text, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 4 }}>{text}</Text>;
}
function Empty({ text }: { text: string }) {
  return <Text style={{ fontFamily: "Sora", fontSize: 14, color: C.muted, textAlign: "center", paddingVertical: 48, paddingHorizontal: 32, lineHeight: 20 }}>{text}</Text>;
}
