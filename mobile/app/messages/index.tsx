// Chats: people you follow along the top, conversations below with unread counts.
import { useState } from "react";
import { View, Text, ScrollView, Pressable, TextInput, ActivityIndicator } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, Search, X } from "lucide-react-native";
import { apiRequest } from "@/lib/api";
import { C } from "@/lib/theme";
import { PersonAvatar, timeAgo, useFollows, type Person } from "@/components/social";

interface Conversation {
  user: Person;
  last: { body: string; createdAt: string; mine: boolean };
  unread: number;
}

export default function MessagesScreen() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const { data: convos = [], isLoading } = useQuery<Conversation[]>({
    queryKey: ["/api/messages"],
    queryFn: () => apiRequest("GET", "/api/messages"),
    refetchInterval: 10_000,
  });
  const { data: follows } = useFollows();

  // Anyone you can message: people you follow and people who follow you.
  const contacts = new Map<number, Person>();
  for (const p of [...(follows?.following ?? []), ...(follows?.followers ?? [])]) contacts.set(p.id, p);
  const needle = q.trim().toLowerCase();
  const match = (p: Person) => !needle || p.name.toLowerCase().includes(needle);
  const people = [...contacts.values()].filter(match);
  const shown = convos.filter(c => match(c.user));
  const open = (id: number) => router.push(`/messages/${id}` as any);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top"]}>
      <View style={{ width: "100%", maxWidth: 560, alignSelf: "center", flex: 1 }}>
        <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingTop: 8, height: 52 }}>
          <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/friends"))} hitSlop={10} style={{ padding: 6 }} accessibilityLabel="Back">
            <ChevronLeft size={24} color={C.text} />
          </Pressable>
        </View>
        <Text style={{ fontFamily: "Sora-Bold", fontSize: 30, color: C.text, paddingHorizontal: 20, marginBottom: 14 }}>Chats</Text>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: C.card, borderRadius: 14, marginHorizontal: 20, paddingHorizontal: 14, height: 44 }}>
          <Search size={16} color={C.muted} />
          <TextInput value={q} onChangeText={setQ} placeholder="Search" placeholderTextColor={C.muted}
            style={{ flex: 1, fontFamily: "Sora", fontSize: 14, color: C.text, outlineStyle: "none" } as any} />
          {q ? <Pressable onPress={() => setQ("")} hitSlop={8}><X size={16} color={C.muted} /></Pressable> : null}
        </View>

        <ScrollView contentContainerStyle={{ paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          {people.length > 0 && (
            <>
              <Text style={sectionTitle}>Friends</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, gap: 16 }}>
                {people.map(p => (
                  <Pressable key={p.id} onPress={() => open(p.id)} style={{ alignItems: "center", width: 62 }}>
                    <PersonAvatar person={p} size={58} />
                    <Text style={{ fontFamily: "Sora-Medium", fontSize: 11, color: C.text, marginTop: 6 }} numberOfLines={1}>{p.name.split(" ")[0]}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            </>
          )}

          <Text style={sectionTitle}>Recent</Text>
          {isLoading ? <ActivityIndicator color={C.text} style={{ marginTop: 24 }} /> : shown.length === 0 ? (
            <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.muted, paddingHorizontal: 20 }}>
              {needle ? "No chats match that name" : people.length ? "No messages yet. Tap a friend above to say hi." : "Follow people to start chatting."}
            </Text>
          ) : shown.map(c => (
            <Pressable key={c.user.id} onPress={() => open(c.user.id)}
              style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, paddingVertical: 10, backgroundColor: pressed ? C.card : "transparent" })}>
              <PersonAvatar person={c.user} size={52} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text }} numberOfLines={1}>{c.user.name}</Text>
                <Text style={{ fontFamily: c.unread ? "Sora-Medium" : "Sora", fontSize: 13, color: c.unread ? C.text : C.muted, marginTop: 2 }} numberOfLines={1}>
                  {c.last.mine ? "You: " : ""}{c.last.body}
                </Text>
              </View>
              <View style={{ alignItems: "flex-end", gap: 6 }}>
                <Text style={{ fontFamily: "Sora", fontSize: 11, color: C.muted }}>{timeAgo(c.last.createdAt)}</Text>
                {c.unread ? (
                  <View style={{ minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, backgroundColor: C.text, alignItems: "center", justifyContent: "center" }}>
                    <Text style={{ fontFamily: "Sora-Bold", fontSize: 10, color: C.bg }}>{c.unread > 99 ? "99+" : c.unread}</Text>
                  </View>
                ) : <View style={{ height: 20 }} />}
              </View>
            </Pressable>
          ))}
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const sectionTitle: any = { fontFamily: "Sora-SemiBold", fontSize: 13, color: C.muted, paddingHorizontal: 20, marginTop: 22, marginBottom: 12 };
