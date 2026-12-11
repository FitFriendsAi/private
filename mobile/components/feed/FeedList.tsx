/** Posts on the Friends → Feed tab. Tapping one opens it full screen. */
import { useState } from "react";
import { View, Text, Pressable, Image, ActivityIndicator } from "react-native";
import { useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { Heart, MessageCircle, PenSquare, Images, Globe, Users } from "lucide-react-native";
import { C } from "@/lib/theme";
import { loadMore, sourceParam, useFeed, useLike, type FeedSource } from "@/lib/posts";
import { PersonAvatar, photoUri, useFollowActions, useFollows } from "@/components/social";
import { SlideView, slidesFor } from "@/components/feed/PostSlides";
import { Mentioned } from "@/components/feed/Mentions";
import { postHeadline, timeAgo, type FeedPost } from "@shared/posts";

const LIKE_RED = "#FF3B5C";
const KIND_LABEL: Record<string, string> = { workout: "Workout", badges: "Badge", challenge: "Challenge", recap: "Weekly recap" };

export function NewPostButton() {
  const router = useRouter();
  return (
    <Pressable onPress={() => router.push("/post/new" as any)}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.line, paddingHorizontal: 16, paddingVertical: 14, opacity: pressed ? 0.8 : 1 })}>
      <PenSquare size={18} color={C.text} />
      <Text style={{ flex: 1, fontFamily: "Sora-Medium", fontSize: 14, color: C.muted }}>Share a workout, a meal, a win…</Text>
      <Images size={18} color={C.muted} />
    </Pressable>
  );
}

/** `emptyHint` null: show nothing when there are no posts (the screen has its own empty state). */
/** Following / Everyone switch above the feed */
export function FeedScopeToggle({ value, onChange }: { value: "following" | "everyone"; onChange: (v: "following" | "everyone") => void }) {
  return (
    <View style={{ flexDirection: "row", gap: 8 }}>
      {([["following", "Following"], ["everyone", "Everyone"]] as const).map(([key, label]) => {
        const on = value === key;
        return (
          <Pressable key={key} onPress={() => onChange(key)} accessibilityRole="tab" accessibilityState={{ selected: on }}
            style={{ paddingHorizontal: 16, paddingVertical: 8, borderRadius: 999, backgroundColor: on ? C.text : "transparent", borderWidth: 1, borderColor: on ? C.text : C.line }}>
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: on ? C.bg : C.text2 }}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function FeedList({ emptyHint, src = "following" }: { emptyHint: string | null; src?: FeedSource }) {
  const qc = useQueryClient();
  const { data, isLoading, isError } = useFeed(src);
  const [more, setMore] = useState<"idle" | "loading" | "done">("idle");
  const posts = data ?? [];

  if (isLoading) return <ActivityIndicator color={C.text} style={{ paddingVertical: 30 }} />;
  if (isError) return <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: C.muted, textAlign: "center", paddingVertical: 24 }}>Couldn't load the feed.</Text>;
  if (!posts.length) {
    if (emptyHint === null) return null;
    return (
      <View style={{ backgroundColor: C.card, borderRadius: 20, borderWidth: 1, borderColor: C.line, padding: 26, alignItems: "center", gap: 6 }}>
        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text }}>No posts yet</Text>
        <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.muted, textAlign: "center", lineHeight: 19 }}>{emptyHint}</Text>
      </View>
    );
  }
  return (
    <View style={{ gap: 12 }}>
      {posts.map(p => <FeedCard key={p.id} post={p} src={src} />)}
      {posts.length >= 30 && more !== "done" && (
        <Pressable onPress={async () => { setMore("loading"); const n = await loadMore(qc, posts, src).catch(() => 0); setMore(n ? "idle" : "done"); }}
          style={{ paddingVertical: 14, alignItems: "center" }}>
          {more === "loading" ? <ActivityIndicator color={C.text} /> : <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text2 }}>Show older posts</Text>}
        </Pressable>
      )}
    </View>
  );
}

/** Follow state for someone in the feed: following, requested or neither. */
function useFollowState(authorId: number) {
  const { data } = useFollows();
  if (!data) return "unknown" as const;
  if (data.following.some(p => p.id === authorId)) return "following" as const;
  if (data.sent?.includes(authorId)) return "requested" as const;
  return "none" as const;
}

function FeedCard({ post, src }: { post: FeedPost; src: FeedSource }) {
  const router = useRouter();
  const like = useLike();
  const followState = useFollowState(post.author.id);
  const { follow } = useFollowActions();
  const openAuthor = () => router.push((post.mine ? "/(tabs)/profile" : `/user/${post.author.id}`) as any);
  const open = () => router.push(`/post/${post.id}?from=${sourceParam(src)}` as any);
  const slides = slidesFor(post);
  const text = post.kind === "manual" ? post.body : postHeadline(post);
  const showMedia = post.photos.length > 0 || post.kind !== "manual";

  return (
    <Pressable onPress={open} style={({ pressed }) => ({ backgroundColor: C.card, borderRadius: 20, borderWidth: 1, borderColor: C.line, overflow: "hidden", opacity: pressed ? 0.92 : 1 })}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, padding: 14, paddingBottom: 10 }}>
        <Pressable onPress={openAuthor} hitSlop={4} accessibilityLabel={`${post.author.name}'s profile`}>
          <PersonAvatar person={post.author} size={38} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text onPress={openAuthor} style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text }} numberOfLines={1}>{post.mine ? `${post.author.name} (you)` : post.author.name}</Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
            <Text style={{ fontFamily: "Sora", fontSize: 11, color: C.muted }}>
              {timeAgo(post.createdAt)}{KIND_LABEL[post.kind] ? ` · ${KIND_LABEL[post.kind]}` : ""}{post.mine ? " ·" : ""}
            </Text>
            {post.mine && (post.audience === "everyone"
              ? <Globe size={11} color={C.muted} accessibilityLabel="Everyone can see this" />
              : <Users size={11} color={C.muted} accessibilityLabel="Followers can see this" />)}
          </View>
        </View>
        {!post.mine && (followState === "none" || followState === "requested") ? (
          <Pressable onPress={() => followState === "none" && follow.mutate(post.author.id)} disabled={followState !== "none" || follow.isPending}
            accessibilityLabel={followState === "none" ? `Follow ${post.author.name}` : "Follow requested"}
            style={({ pressed }) => ({ borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7, backgroundColor: followState === "none" ? C.text : "transparent", borderWidth: 1, borderColor: followState === "none" ? C.text : C.line, opacity: pressed ? 0.8 : 1 })}>
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: followState === "none" ? C.bg : C.muted }}>{followState === "none" ? "Follow" : "Requested"}</Text>
          </Pressable>
        ) : null}
      </View>

      {text ? (
        <Text style={{ fontFamily: post.kind === "manual" ? "Sora" : "Sora-SemiBold", fontSize: 14, color: C.text, lineHeight: 20, paddingHorizontal: 14, paddingBottom: showMedia ? 12 : 4 }} numberOfLines={5}>
          {post.kind === "manual" ? <Mentioned text={text} /> : text}
        </Text>
      ) : null}

      {post.photos.length > 0 ? (
        <View style={{ aspectRatio: 4 / 5, backgroundColor: "#000" }}>
          <Image source={{ uri: photoUri(post.photos[0].url)! }} style={{ width: "100%", height: "100%" }} resizeMode="cover" />
          {post.photos.length > 1 && <Badge label={`1/${post.photos.length}`} />}
        </View>
      ) : post.kind !== "manual" ? (
        <View style={{ height: 300, backgroundColor: "#000" }}>
          <SlideView slide={slides[0]} post={post} compact />
          {slides.length > 1 && <Badge label={`1/${slides.length}`} />}
        </View>
      ) : null}

      <View style={{ flexDirection: "row", alignItems: "center", gap: 18, paddingHorizontal: 14, paddingVertical: 12 }}>
        <Pressable onPress={() => like.mutate(post)} hitSlop={8} style={{ flexDirection: "row", alignItems: "center", gap: 6 }} accessibilityLabel={post.liked ? "Unlike" : "Like"}>
          <Heart size={19} color={post.liked ? LIKE_RED : C.text2} fill={post.liked ? LIKE_RED : "transparent"} strokeWidth={post.liked ? 0 : 2} />
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text2 }}>{post.likes}</Text>
        </Pressable>
        <Pressable onPress={open} hitSlop={8} style={{ flexDirection: "row", alignItems: "center", gap: 6 }} accessibilityLabel="Comments">
          <MessageCircle size={19} color={C.text2} />
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text2 }}>{post.comments}</Text>
        </Pressable>
      </View>
    </Pressable>
  );
}

function Badge({ label }: { label: string }) {
  return (
    <View style={{ position: "absolute", top: 10, right: 10, backgroundColor: "rgba(0,0,0,0.6)", borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4 }}>
      <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: "#fff" }}>{label}</Text>
    </View>
  );
}

