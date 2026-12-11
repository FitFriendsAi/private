/** Admins review reported posts and comments: remove them, or keep them (un-hiding). */
import { View, Text, Pressable, ScrollView, ActivityIndicator, Image } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, EyeOff } from "lucide-react-native";
import { apiRequest } from "@/lib/api";
import { C } from "@/lib/theme";
import { FEED_KEY } from "@/lib/posts";
import { PersonAvatar, photoUri, useMe } from "@/components/social";
import { postHeadline, reasonLabel, timeAgo, type ReportItem } from "@shared/posts";

const RED = "#E5484D";

export default function ModerationScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const { data, isLoading, isError } = useQuery<ReportItem[]>({
    queryKey: ["/api/admin/reports"], queryFn: () => apiRequest("GET", "/api/admin/reports"), enabled: !!me?.isAdmin,
  });
  const resolve = useMutation({
    mutationFn: (v: { item: ReportItem; action: "remove" | "keep" }) =>
      apiRequest("POST", "/api/admin/reports/resolve", { postId: v.item.postId, commentId: v.item.commentId, action: v.action }),
    onSuccess: (_r, { item }) => {
      qc.setQueryData<ReportItem[]>(["/api/admin/reports"], old => old?.filter(i => !(i.postId === item.postId && i.commentId === item.commentId)));
      qc.invalidateQueries({ queryKey: [FEED_KEY] });
    },
  });

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top"]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 }}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.navigate("/(tabs)/profile" as any))} hitSlop={10} accessibilityLabel="Back">
          <ArrowLeft size={22} color={C.text} />
        </Pressable>
        <Text style={{ fontFamily: "Sora-Bold", fontSize: 20, color: C.text }}>Reports</Text>
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 4, gap: 12, width: "100%", maxWidth: 560, alignSelf: "center" }}>
        {me && !me.isAdmin ? <Empty text="Only admins can see reports." />
          : isLoading || !me ? <ActivityIndicator color={C.text} />
          : isError ? <Empty text="Couldn't load reports." />
          : !data?.length ? <Empty text="Nothing to review." />
          : data.map(item => {
            const { post, comment } = item;
            const busy = resolve.isPending && resolve.variables?.item === item;
            return (
              <View key={`${item.postId}-${item.commentId ?? 0}`} style={{ backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.line, padding: 14, gap: 10 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <Text style={{ fontFamily: "Sora-Bold", fontSize: 13, color: C.text }}>
                    {comment ? "Comment" : "Post"} · {item.reports} {item.reports === 1 ? "report" : "reports"}
                  </Text>
                  {item.hidden && (
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: C.text, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }}>
                      <EyeOff size={11} color={C.bg} /><Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: C.bg }}>Hidden</Text>
                    </View>
                  )}
                  <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted }}>{timeAgo(item.lastAt)}</Text>
                </View>
                <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.text2 }}>
                  {item.reasons.map(r => `${reasonLabel(r.reason)}${r.n > 1 ? ` ×${r.n}` : ""}`).join(" · ")}
                </Text>
                {item.details.map((d, i) => (
                  <Text key={i} style={{ fontFamily: "Sora", fontSize: 13, color: C.muted, fontStyle: "italic" }}>"{d}"</Text>
                ))}

                <View style={{ borderRadius: 14, borderWidth: 1, borderColor: C.line, padding: 12, gap: 8 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <PersonAvatar person={comment?.author ?? post.author} size={26} />
                    <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text }}>{(comment?.author ?? post.author).name}</Text>
                  </View>
                  {comment ? (
                    <>
                      <Text style={{ fontFamily: "Sora", fontSize: 14, color: C.text, lineHeight: 20 }}>{comment.body}</Text>
                      <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted }} numberOfLines={1}>
                        On {post.author.name}'s post: {post.kind === "manual" ? post.body ?? "photo" : postHeadline(post)}
                      </Text>
                    </>
                  ) : (
                    <>
                      {(post.kind === "manual" ? post.body : postHeadline(post)) ? (
                        <Text style={{ fontFamily: "Sora", fontSize: 14, color: C.text, lineHeight: 20 }}>{post.kind === "manual" ? post.body : postHeadline(post)}</Text>
                      ) : null}
                      {post.photos.length > 0 && (
                        <ScrollView horizontal contentContainerStyle={{ gap: 6 }}>
                          {post.photos.map(ph => (
                            <Image key={ph.url} source={{ uri: photoUri(ph.url)! }} style={{ width: 110, height: 138, borderRadius: 10, backgroundColor: C.line }} resizeMode="cover" />
                          ))}
                        </ScrollView>
                      )}
                    </>
                  )}
                </View>

                {resolve.isError && resolve.variables?.item === item && (
                  <Text style={{ fontFamily: "Sora-Medium", fontSize: 12, color: RED }}>{(resolve.error as Error).message}</Text>
                )}
                <View style={{ flexDirection: "row", gap: 10 }}>
                  <Pressable onPress={() => resolve.mutate({ item, action: "keep" })} disabled={busy}
                    style={{ flex: 1, borderRadius: 999, borderWidth: 1, borderColor: C.line, paddingVertical: 11, alignItems: "center" }}>
                    <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text }}>Keep{item.hidden ? " (unhide)" : ""}</Text>
                  </Pressable>
                  <Pressable onPress={() => resolve.mutate({ item, action: "remove" })} disabled={busy}
                    style={{ flex: 1, borderRadius: 999, backgroundColor: RED, paddingVertical: 11, alignItems: "center" }}>
                    {busy && resolve.variables?.action === "remove" ? <ActivityIndicator color="#fff" size="small" />
                      : <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: "#fff" }}>Remove {comment ? "comment" : "post"}</Text>}
                  </Pressable>
                </View>
              </View>
            );
          })}
      </ScrollView>
    </SafeAreaView>
  );
}

function Empty({ text }: { text: string }) {
  return <Text style={{ fontFamily: "Sora", fontSize: 14, color: C.muted, textAlign: "center", paddingVertical: 40 }}>{text}</Text>;
}
