/** A friendly poke for someone who hasn't been active: once a day per person. */
import { useState } from "react";
import { View, Text, Pressable, Modal, TextInput, ActivityIndicator } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useMutation } from "@tanstack/react-query";
import { Check, Hand } from "lucide-react-native";
import { apiRequest } from "@/lib/api";
import { SHEET_BG } from "@/components/feed/Moderation";
import { MAX_NUDGE_TEXT } from "@shared/notifications";

const WHITE = "#FFFFFF";
const DIM = "rgba(255,255,255,0.65)";
const LINE = "rgba(255,255,255,0.12)";

const PRESETS = [
  "Time to get a workout in!",
  "Don't let the streak die",
  "Catch me if you can",
  "Workout together this week?",
];

export function NudgeSheet({ person, onClose }: { person: { id: number; name: string }; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const [text, setText] = useState("");
  const first = person.name.split(" ")[0];
  const send = useMutation({ mutationFn: (t: string | null) => apiRequest("POST", `/api/nudges/${person.id}`, { text: t }) });

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)" }} />
      <View style={{ backgroundColor: SHEET_BG, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: insets.bottom + 24, gap: 12, width: "100%", maxWidth: 560, alignSelf: "center" }}>
        {send.isSuccess ? (
          <View style={{ alignItems: "center", gap: 10, paddingVertical: 8 }}>
            <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: "rgba(255,255,255,0.1)", alignItems: "center", justifyContent: "center" }}>
              <Check size={24} color={WHITE} />
            </View>
            <Text style={{ fontFamily: "Sora-Bold", fontSize: 17, color: WHITE }}>Nudged {first}</Text>
            <Text style={{ fontFamily: "Sora", fontSize: 14, color: DIM, textAlign: "center" }}>They'll see it in their notifications.</Text>
            <Pressable onPress={onClose} style={{ alignSelf: "stretch", marginTop: 8, borderRadius: 999, backgroundColor: WHITE, paddingVertical: 13, alignItems: "center" }}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: "#000" }}>Done</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <Hand size={20} color={WHITE} />
              <Text style={{ fontFamily: "Sora-Bold", fontSize: 17, color: WHITE }}>Nudge {first}</Text>
            </View>
            <Text style={{ fontFamily: "Sora", fontSize: 13, color: DIM, marginTop: -4 }}>Pick one or write your own. You can nudge each person once a day.</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {PRESETS.map(p => (
                <Pressable key={p} onPress={() => setText(p)} style={{ borderRadius: 999, borderWidth: 1, borderColor: text === p ? WHITE : LINE, paddingHorizontal: 12, paddingVertical: 8 }}>
                  <Text style={{ fontFamily: "Sora", fontSize: 13, color: WHITE }}>{p}</Text>
                </Pressable>
              ))}
            </View>
            <TextInput value={text} onChangeText={setText} placeholder="Or say something…" placeholderTextColor="rgba(255,255,255,0.4)"
              maxLength={MAX_NUDGE_TEXT}
              style={{ fontFamily: "Sora", fontSize: 14, color: WHITE, borderWidth: 1, borderColor: LINE, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12 }} />
            {send.isError ? <Text style={{ fontFamily: "Sora", fontSize: 13, color: "#FF8A9B" }}>{(send.error as any)?.message ?? "Couldn't send the nudge."}</Text> : null}
            <Pressable onPress={() => send.mutate(text.trim() || null)} disabled={send.isPending}
              style={{ borderRadius: 999, backgroundColor: WHITE, paddingVertical: 13, alignItems: "center", opacity: send.isPending ? 0.6 : 1 }}>
              {send.isPending ? <ActivityIndicator color="#000" /> : <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: "#000" }}>Send nudge</Text>}
            </Pressable>
          </>
        )}
      </View>
    </Modal>
  );
}
