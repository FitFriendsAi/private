/** Reporting posts and comments, and blocking people. Dark sheets, for the full-screen viewer. */
import { useState } from "react";
import { View, Text, Pressable, Modal, TextInput, ActivityIndicator, Platform, Alert } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronRight } from "lucide-react-native";
import { apiRequest } from "@/lib/api";
import { FEED_KEY } from "@/lib/posts";
import { REPORT_REASONS, type FeedPost, type ReportReason } from "@shared/posts";

const WHITE = "#FFFFFF";
const DIM = "rgba(255,255,255,0.65)";
const LINE = "rgba(255,255,255,0.1)";
const RED = "#FF3B5C";
export const SHEET_BG = "#151515";

export function confirmBlock(name: string, onYes: () => void) {
  const msg = `Block ${name}? They won't be able to find you, follow you, message you or see your posts, and you won't see theirs. Any follows between you end. They aren't told.`;
  if (Platform.OS === "web") {
    if (window.confirm(msg)) onYes();
  } else {
    Alert.alert(`Block ${name}?`, msg.replace(/^Block [^?]+\? /, ""), [{ text: "Cancel", style: "cancel" }, { text: "Block", style: "destructive", onPress: onYes }]);
  }
}

/** Blocks someone and clears their posts out of every cached feed. */
export function useBlock() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (userId: number) => apiRequest("POST", `/api/blocks/${userId}`),
    onSuccess: (_r, userId) => {
      qc.setQueriesData<FeedPost[]>({ queryKey: [FEED_KEY] }, old => old?.filter(p => p.author.id !== userId));
      for (const k of ["/api/follows", "/api/friends", "/api/messages", "/api/blocks", "/api/posts"]) qc.invalidateQueries({ queryKey: [k] });
    },
  });
}

/** Choose a reason, add an optional note, send. */
export function ReportSheet({ target, what, onClose, onReported }: {
  target: { postId: number; commentId?: number };
  what: "post" | "comment";
  onClose: () => void;
  onReported: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState("");
  const send = useMutation({
    mutationFn: () => apiRequest("POST", "/api/reports", { ...target, reason, details: details.trim() || null }),
  });
  const finish = () => { if (send.isSuccess) onReported(); onClose(); };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={finish}>
      <Pressable onPress={finish} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)" }} />
      <View style={{ backgroundColor: SHEET_BG, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: insets.bottom + 24, gap: 12 }}>
        {send.isSuccess ? (
          <View style={{ alignItems: "center", gap: 10, paddingVertical: 8 }}>
            <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: "rgba(255,255,255,0.1)", alignItems: "center", justifyContent: "center" }}>
              <Check size={24} color={WHITE} />
            </View>
            <Text style={{ fontFamily: "Sora-Bold", fontSize: 17, color: WHITE }}>Thanks for letting us know</Text>
            <Text style={{ fontFamily: "Sora", fontSize: 14, color: DIM, textAlign: "center", lineHeight: 20 }}>
              We'll review it. You won't see this {what} anymore. The person isn't told who reported it.
            </Text>
            <Pressable onPress={finish} style={{ alignSelf: "stretch", marginTop: 8, borderRadius: 999, backgroundColor: WHITE, paddingVertical: 13, alignItems: "center" }}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: "#000" }}>Done</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <Text style={{ fontFamily: "Sora-Bold", fontSize: 17, color: WHITE }}>Report this {what}</Text>
            <Text style={{ fontFamily: "Sora", fontSize: 13, color: DIM, marginTop: -6 }}>What's wrong with it?</Text>
            <View>
              {REPORT_REASONS.map(r => {
                const on = reason === r.key;
                return (
                  <Pressable key={r.key} onPress={() => setReason(r.key)} accessibilityRole="radio" accessibilityState={{ selected: on }}
                    style={{ flexDirection: "row", alignItems: "center", paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: LINE }}>
                    <Text style={{ flex: 1, fontFamily: on ? "Sora-SemiBold" : "Sora", fontSize: 15, color: WHITE }}>{r.label}</Text>
                    <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: on ? WHITE : DIM, alignItems: "center", justifyContent: "center" }}>
                      {on && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: WHITE }} />}
                    </View>
                  </Pressable>
                );
              })}
            </View>
            {reason && (
              <TextInput value={details} onChangeText={setDetails} maxLength={500} placeholder="Anything else we should know? (optional)" placeholderTextColor={DIM}
                style={{ fontFamily: "Sora", fontSize: 14, color: WHITE, borderWidth: 1, borderColor: "rgba(255,255,255,0.2)", borderRadius: 14, paddingHorizontal: 14, paddingVertical: 11 }} />
            )}
            {send.isError && <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: RED }}>{(send.error as Error).message}</Text>}
            <Pressable onPress={() => send.mutate()} disabled={!reason || send.isPending}
              style={{ borderRadius: 999, backgroundColor: reason ? RED : "rgba(255,255,255,0.12)", paddingVertical: 13, alignItems: "center" }}>
              {send.isPending ? <ActivityIndicator color={WHITE} /> : <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: reason ? WHITE : DIM }}>Send report</Text>}
            </Pressable>
          </>
        )}
      </View>
    </Modal>
  );
}

/** One row in a dark action sheet */
export function SheetRow({ label, onPress, danger, Icon }: { label: string; onPress: () => void; danger?: boolean; Icon: any }) {
  return (
    <Pressable onPress={onPress}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14, borderTopWidth: 1, borderTopColor: LINE, opacity: pressed ? 0.6 : 1 })}>
      <Icon size={18} color={danger ? RED : WHITE} />
      <Text style={{ flex: 1, fontFamily: "Sora-SemiBold", fontSize: 15, color: danger ? RED : WHITE }}>{label}</Text>
      <ChevronRight size={16} color={DIM} />
    </Pressable>
  );
}
