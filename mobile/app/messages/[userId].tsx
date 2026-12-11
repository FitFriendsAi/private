// One conversation: black bubbles for you, grey for them. Checks for new messages every few seconds.
import { useEffect, useRef, useState } from "react";
import { View, Text, ScrollView, Pressable, TextInput, ActivityIndicator, KeyboardAvoidingView, Platform } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ArrowUp } from "lucide-react-native";
import { apiRequest } from "@/lib/api";
import { C } from "@/lib/theme";
import { PersonAvatar, type Person } from "@/components/social";

interface Msg { id: number; body: string; createdAt: string; mine: boolean; pending?: boolean }
interface Thread { user: Person; canMessage: boolean; messages: Msg[] }

const dayLabel = (d: Date) => {
  const today = new Date(); const y = new Date(); y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
};
const clock = (d: Date) => d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

export default function ConversationScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { userId } = useLocalSearchParams<{ userId: string }>();
  const otherId = Number(userId);
  const key = ["/api/messages", otherId];
  const { data, isLoading, error } = useQuery<Thread>({
    queryKey: key,
    queryFn: () => apiRequest("GET", `/api/messages/${otherId}`),
    refetchInterval: 4_000,
  });
  const [text, setText] = useState("");
  const [sendError, setSendError] = useState("");
  const scroller = useRef<ScrollView>(null);
  const count = data?.messages.length ?? 0;

  // Opening the chat marks it read; refresh the list's unread badges.
  useEffect(() => { if (data) qc.invalidateQueries({ queryKey: ["/api/messages"], exact: true }); }, [!!data]);
  useEffect(() => { setTimeout(() => scroller.current?.scrollToEnd({ animated: count > 0 }), 50); }, [count]);

  async function send() {
    const body = text.trim();
    if (!body || !data) return;
    setText(""); setSendError("");
    const temp: Msg = { id: -Date.now(), body, createdAt: new Date().toISOString(), mine: true, pending: true };
    qc.setQueryData<Thread>(key, t => (t ? { ...t, messages: [...t.messages, temp] } : t));
    try {
      const saved = await apiRequest<Msg>("POST", `/api/messages/${otherId}`, { body });
      qc.setQueryData<Thread>(key, t => (t ? { ...t, messages: t.messages.map(m => (m.id === temp.id ? saved : m)) } : t));
      qc.invalidateQueries({ queryKey: ["/api/messages"], exact: true });
    } catch (e: any) {
      qc.setQueryData<Thread>(key, t => (t ? { ...t, messages: t.messages.filter(m => m.id !== temp.id) } : t));
      setText(body);
      setSendError(e?.message ?? "Message not sent");
    }
  }

  const back = () => (router.canGoBack() ? router.back() : router.replace("/messages" as any));
  const user = data?.user;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top", "bottom"]}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <View style={{ width: "100%", maxWidth: 640, alignSelf: "center", flex: 1 }}>
          {/* Header */}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, height: 60, borderBottomWidth: 1, borderBottomColor: C.line }}>
            <Pressable onPress={back} hitSlop={10} style={{ padding: 6 }} accessibilityLabel="Back"><ChevronLeft size={24} color={C.text} /></Pressable>
            {user ? (
              <Pressable onPress={() => router.push(`/friend/${user.id}` as any)} style={{ flexDirection: "row", alignItems: "center", gap: 10, flex: 1 }}>
                <PersonAvatar person={user} size={38} />
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 16, color: C.text, flex: 1 }} numberOfLines={1}>{user.name}</Text>
              </Pressable>
            ) : <View style={{ flex: 1 }} />}
          </View>

          {/* Messages */}
          {isLoading ? <ActivityIndicator color={C.text} style={{ marginTop: 40 }} /> : error ? (
            <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.muted, textAlign: "center", marginTop: 40, paddingHorizontal: 30 }}>
              {(error as any)?.message ?? "Couldn't open this chat"}
            </Text>
          ) : (
            <ScrollView ref={scroller} style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingBottom: 8, flexGrow: 1, justifyContent: "flex-end" }}
              onContentSizeChange={() => scroller.current?.scrollToEnd({ animated: false })}>
              {count === 0 && user ? (
                <View style={{ alignItems: "center", marginBottom: 24 }}>
                  <PersonAvatar person={user} size={72} />
                  <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 16, color: C.text, marginTop: 10 }}>{user.name}</Text>
                  <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, marginTop: 4 }}>Say hi 👋</Text>
                </View>
              ) : null}
              {data?.messages.map((m, i) => {
                const d = new Date(m.createdAt);
                const prev = data.messages[i - 1];
                const next = data.messages[i + 1];
                const newDay = !prev || new Date(prev.createdAt).toDateString() !== d.toDateString();
                const lastOfRun = !next || next.mine !== m.mine || new Date(next.createdAt).getTime() - d.getTime() > 5 * 60_000;
                return (
                  <View key={m.id}>
                    {newDay ? <Text style={{ fontFamily: "Sora-Medium", fontSize: 11, color: C.muted, textAlign: "center", marginVertical: 12 }}>{dayLabel(d)}</Text> : null}
                    <View style={{ alignItems: m.mine ? "flex-end" : "flex-start", marginBottom: lastOfRun ? 10 : 3 }}>
                      <View style={{
                        maxWidth: "78%", paddingHorizontal: 14, paddingVertical: 10, borderRadius: 20,
                        borderBottomRightRadius: m.mine && lastOfRun ? 6 : 20,
                        borderBottomLeftRadius: !m.mine && lastOfRun ? 6 : 20,
                        backgroundColor: m.mine ? C.text : C.card, opacity: m.pending ? 0.6 : 1,
                      }}>
                        <Text style={{ fontFamily: "Sora", fontSize: 14, lineHeight: 20, color: m.mine ? C.bg : C.text }}>{m.body}</Text>
                      </View>
                      {lastOfRun ? <Text style={{ fontFamily: "Sora", fontSize: 10, color: C.faint, marginTop: 4, marginHorizontal: 6 }}>{m.pending ? "Sending…" : clock(d)}</Text> : null}
                    </View>
                  </View>
                );
              })}
            </ScrollView>
          )}

          {/* Composer */}
          {data && !data.canMessage ? (
            <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, textAlign: "center", padding: 16 }}>
              You can only message people you follow or who follow you.
            </Text>
          ) : data ? (
            <View style={{ paddingHorizontal: 12, paddingTop: 8, paddingBottom: 12 }}>
              {sendError ? <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.danger, marginBottom: 6, marginLeft: 8 }}>{sendError}</Text> : null}
              <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8, backgroundColor: C.card, borderRadius: 26, paddingLeft: 18, paddingRight: 5, paddingVertical: 5 }}>
                <TextInput
                  value={text} onChangeText={setText} placeholder="Message" placeholderTextColor={C.muted}
                  multiline maxLength={2000}
                  onKeyPress={(e: any) => {
                    // Enter sends on web; Shift+Enter makes a new line
                    if (Platform.OS === "web" && e.nativeEvent.key === "Enter" && !e.nativeEvent.shiftKey) { e.preventDefault(); send(); }
                  }}
                  style={{ flex: 1, fontFamily: "Sora", fontSize: 14, color: C.text, maxHeight: 120, paddingVertical: 10, outlineStyle: "none" } as any}
                />
                <Pressable onPress={send} disabled={!text.trim()} accessibilityLabel="Send"
                  style={({ pressed }) => ({ width: 40, height: 40, borderRadius: 20, backgroundColor: C.text, alignItems: "center", justifyContent: "center", opacity: !text.trim() ? 0.3 : pressed ? 0.7 : 1 })}>
                  <ArrowUp size={18} color={C.bg} />
                </Pressable>
              </View>
            </View>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
