/** A person's posts as a 3-across grid, for profiles. Tapping one opens it full screen. */
import { useState } from "react";
import { View, Text, Pressable, Image, ActivityIndicator } from "react-native";
import { useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { Copy, Dumbbell, Award, Trophy, PenSquare, CalendarCheck } from "lucide-react-native";
import { C } from "@/lib/theme";
import { loadMore, sourceParam, useFeed, type FeedSource } from "@/lib/posts";
import { photoUri } from "@/components/social";
import { postHeadline, type FeedPost } from "@shared/posts";

const GOLD = "#E5B53A";
const KIND_ICON = { workout: Dumbbell, badges: Award, challenge: Trophy, recap: CalendarCheck } as const;

export function PostGrid({ authorId, mine, emptyText }: { authorId: number; mine?: boolean; emptyText: string }) {
  const router = useRouter();
  const qc = useQueryClient();
  const src: FeedSource = { authorId };
  const { data, isLoading, isError } = useFeed(src);
  const [more, setMore] = useState<"idle" | "loading" | "done">("idle");
  const posts = data ?? [];

  if (isLoading) return <ActivityIndicator color={C.text} style={{ paddingVertical: 30 }} />;
  if (isError) return <Text style={{ fontFamily: "Sora", fontSize: 14, color: C.muted, textAlign: "center", paddingVertical: 40 }}>Couldn't load posts.</Text>;
  if (!posts.length) {
    return (
      <View style={{ alignItems: "center", paddingVertical: 36, gap: 14 }}>
        <Text style={{ fontFamily: "Sora", fontSize: 14, color: C.muted, textAlign: "center", lineHeight: 20 }}>{emptyText}</Text>
        {mine && (
          <Pressable onPress={() => router.push("/post/new" as any)}
            style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: C.text, borderRadius: 999, paddingHorizontal: 18, paddingVertical: 11, opacity: pressed ? 0.8 : 1 })}>
            <PenSquare size={16} color={C.bg} />
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.bg }}>New post</Text>
          </Pressable>
        )}
      </View>
    );
  }
  return (
    <View style={{ paddingTop: 10 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", marginHorizontal: -1.5 }}>
        {posts.map(p => (
          <Pressable key={p.id} onPress={() => router.push(`/post/${p.id}?from=${sourceParam(src)}` as any)}
            accessibilityLabel={p.kind === "manual" ? p.body ?? "Photo post" : postHeadline(p)}
            style={({ pressed }) => ({ width: "33.333%", aspectRatio: 4 / 5, padding: 1.5, opacity: pressed ? 0.8 : 1 })}>
            <Tile post={p} />
          </Pressable>
        ))}
      </View>
      {posts.length >= 30 && more !== "done" && (
        <Pressable onPress={async () => { setMore("loading"); const n = await loadMore(qc, posts, src).catch(() => 0); setMore(n ? "idle" : "done"); }}
          style={{ paddingVertical: 14, alignItems: "center" }}>
          {more === "loading" ? <ActivityIndicator color={C.text} /> : <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text2 }}>Show older posts</Text>}
        </Pressable>
      )}
    </View>
  );
}

function Tile({ post }: { post: FeedPost }) {
  if (post.photos.length) {
    return (
      <View style={{ flex: 1, backgroundColor: C.card, overflow: "hidden" }}>
        <Image source={{ uri: photoUri(post.photos[0].url)! }} style={{ width: "100%", height: "100%" }} resizeMode="cover" />
        {post.photos.length > 1 && (
          <View style={{ position: "absolute", top: 6, right: 6 }}><Copy size={15} color="#fff" /></View>
        )}
      </View>
    );
  }
  if (post.kind === "manual") {
    return (
      <View style={{ flex: 1, backgroundColor: C.card, padding: 10, justifyContent: "center" }}>
        <Text style={{ fontFamily: "Sora-Medium", fontSize: 12, lineHeight: 16, color: C.text }} numberOfLines={6}>{post.body}</Text>
      </View>
    );
  }
  const Icon = KIND_ICON[post.kind];
  return (
    <View style={{ flex: 1, backgroundColor: "#000", padding: 10, justifyContent: "center", alignItems: "center", gap: 8 }}>
      <Icon size={22} color={GOLD} />
      <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, lineHeight: 15, color: "#fff", textAlign: "center" }} numberOfLines={4}>{postHeadline(post)}</Text>
    </View>
  );
}
