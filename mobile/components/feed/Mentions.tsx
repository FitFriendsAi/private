/** @mentions: tappable names in posts and comments, and suggestions while typing. */
import { Fragment } from "react";
import { View, Text, Pressable, ScrollView } from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api";
import { PersonAvatar } from "@/components/social";

const MENTION = /(^|[^a-z0-9._@])@([a-z0-9._]{3,20})/gi;

/**
 * The text with each @username as a bold link to that person's profile.
 * Put it inside a <Text> (it returns nested Text pieces).
 */
export function Mentioned({ text, color }: { text: string; color?: string }) {
  const router = useRouter();
  const out: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(MENTION)) {
    const start = m.index! + m[1].length;
    const name = m[2].replace(/\.+$/, "");
    out.push(text.slice(last, start));
    out.push(
      <Text key={start} suppressHighlighting onPress={() => router.push(`/user/@${name.toLowerCase()}` as any)}
        style={{ fontFamily: "Sora-SemiBold", color }}>@{name}</Text>,
    );
    last = start + 1 + name.length;
  }
  out.push(text.slice(last));
  return <>{out.map((x, i) => <Fragment key={i}>{x}</Fragment>)}</>;
}

/** The @partial being typed at the end of `text`, if any. */
export function typingMention(text: string): string | null {
  const m = /(^|\s)@([a-z0-9._]{1,20})$/i.exec(text);
  return m ? m[2] : null;
}

/** People matching the @name being typed; tapping one completes it. */
export function MentionSuggest({ text, onPick, dark }: { text: string; onPick: (text: string) => void; dark?: boolean }) {
  const partial = typingMention(text);
  const { data } = useQuery<any[]>({
    queryKey: ["/api/users/search", partial],
    queryFn: () => apiRequest("GET", `/api/users/search?q=${encodeURIComponent(partial!)}`),
    enabled: !!partial,
    staleTime: 30_000,
  });
  const people = (data ?? []).filter(p => p.username).slice(0, 6);
  if (!partial || !people.length) return null;
  const fg = dark ? "#FFFFFF" : "#000000";
  const line = dark ? "rgba(255,255,255,0.2)" : "rgba(0,0,0,0.12)";
  return (
    <ScrollView horizontal keyboardShouldPersistTaps="always" showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 16, paddingVertical: 8 }}>
      {people.map(p => (
        <Pressable key={p.id} onPress={() => onPick(text.slice(0, text.length - partial.length) + p.username + " ")}
          style={{ flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderColor: line, borderRadius: 999, paddingLeft: 4, paddingRight: 12, paddingVertical: 4 }}>
          <PersonAvatar person={p} size={26} />
          <View>
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: fg }} numberOfLines={1}>{p.name}</Text>
            <Text style={{ fontFamily: "Sora", fontSize: 11, color: fg, opacity: 0.6 }}>@{p.username}</Text>
          </View>
        </Pressable>
      ))}
    </ScrollView>
  );
}
