/** People you've blocked, with Unblock. */
import { View, Text, Pressable, ScrollView, ActivityIndicator } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react-native";
import { apiRequest } from "@/lib/api";
import { C } from "@/lib/theme";
import { FEED_KEY } from "@/lib/posts";
import { PersonAvatar } from "@/components/social";
import type { PostAuthor } from "@shared/posts";

export default function BlockedScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery<PostAuthor[]>({ queryKey: ["/api/blocks"], queryFn: () => apiRequest("GET", "/api/blocks") });
  const unblock = useMutation({
    mutationFn: (id: number) => apiRequest("DELETE", `/api/blocks/${id}`),
    onSuccess: (_r, id) => {
      qc.setQueryData<PostAuthor[]>(["/api/blocks"], old => old?.filter(p => p.id !== id));
      qc.invalidateQueries({ queryKey: [FEED_KEY] });
    },
  });
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top"]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 }}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.navigate("/(tabs)/profile" as any))} hitSlop={10} accessibilityLabel="Back">
          <ArrowLeft size={22} color={C.text} />
        </Pressable>
        <Text style={{ fontFamily: "Sora-Bold", fontSize: 20, color: C.text }}>Blocked accounts</Text>
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 4, width: "100%", maxWidth: 560, alignSelf: "center" }}>
        <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.muted, lineHeight: 19, marginBottom: 12 }}>
          People you block can't find you, follow you, message you or see your posts, and you won't see theirs. Unblocking doesn't restore follows.
        </Text>
        {isLoading ? <ActivityIndicator color={C.text} /> : !data?.length ? (
          <Text style={{ fontFamily: "Sora", fontSize: 14, color: C.muted, textAlign: "center", paddingVertical: 40 }}>You haven't blocked anyone.</Text>
        ) : data.map(p => (
          <View key={p.id} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, borderTopWidth: 1, borderTopColor: C.line }}>
            <PersonAvatar person={p} size={40} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text }}>{p.name}</Text>
              {p.username ? <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted }}>@{p.username}</Text> : null}
            </View>
            <Pressable onPress={() => unblock.mutate(p.id)} disabled={unblock.isPending && unblock.variables === p.id}
              style={({ pressed }) => ({ borderRadius: 999, borderWidth: 1, borderColor: C.line, paddingHorizontal: 16, paddingVertical: 8, opacity: pressed ? 0.6 : 1 })}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text }}>Unblock</Text>
            </Pressable>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}
