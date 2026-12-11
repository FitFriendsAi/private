/**
 * Preview and share a Balunce image. "Share" opens the phone's share menu
 * (Instagram, Facebook, X, Messages…); "Save image" downloads it.
 */
import { useEffect, useState } from "react";
import { View, Text, Pressable, Modal, Image, ActivityIndicator, Platform, ScrollView } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { X, Share2, Download } from "lucide-react-native";
import { C, inkA } from "@/lib/theme";
import { renderShareCard, type ShareSpec, type ShareFormat, type ShareTheme } from "@/lib/share-card";

export function ShareSheet({ spec, onClose, title = "Share" }: { spec: ShareSpec | null; onClose: () => void; title?: string }) {
  const insets = useSafeAreaInsets();
  const [format, setFormat] = useState<ShareFormat>("post");
  const [theme, setTheme] = useState<ShareTheme>("light");
  const [out, setOut] = useState<{ dataUrl: string; file: File } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const web = Platform.OS === "web";

  useEffect(() => {
    if (!spec || !web) return;
    let live = true;
    setOut(null); setErr(null);
    renderShareCard(spec, format, theme)
      .then(r => live && setOut(r))
      .catch(e => { console.warn("share image failed", e); if (live) setErr("Couldn't make the image."); });
    return () => { live = false; };
  }, [spec, format, theme, web]);

  const canShareFiles = web && out && typeof navigator !== "undefined" && !!navigator.canShare?.({ files: [out.file] });

  // navigator.share must run straight from the tap (Safari), so the file is made in advance
  const share = () => {
    if (!out) return;
    navigator.share({ files: [out.file] }).catch((e: any) => {
      if (e?.name !== "AbortError") setNote("Sharing didn't work here. Save the image and post it from the app instead.");
    });
  };
  const save = () => {
    if (!out) return;
    const a = document.createElement("a");
    a.href = out.dataUrl; a.download = out.file.name;
    document.body.appendChild(a); a.click(); a.remove();
    setNote("Saved. Open Instagram, Facebook or X and pick it from your photos.");
  };

  const ratio = format === "post" ? 1080 / 1350 : 1080 / 1920;

  return (
    <Modal visible={!!spec} animationType="slide" transparent onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: C.bg, paddingTop: insets.top }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, height: 56 }}>
          <Text style={{ fontFamily: "Sora-Bold", fontSize: 20, color: C.text }}>{title}</Text>
          <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Close"
            style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: C.card, alignItems: "center", justifyContent: "center" }}>
            <X size={18} color={C.text} />
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24, alignItems: "center" }}>
          {!web ? (
            <Text style={{ fontFamily: "Sora", fontSize: 14, color: C.muted, paddingVertical: 40, textAlign: "center" }}>
              Sharing images works in the web app for now.
            </Text>
          ) : (
            <View style={{ width: "100%", maxWidth: format === "post" ? 360 : 280, aspectRatio: ratio, borderRadius: 14, overflow: "hidden", backgroundColor: C.card, borderWidth: 1, borderColor: C.line, alignItems: "center", justifyContent: "center" }}>
              {out ? <Image source={{ uri: out.dataUrl }} style={{ width: "100%", height: "100%" }} resizeMode="contain" accessibilityLabel="Share image preview" />
                : err ? <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.muted }}>{err}</Text>
                : <ActivityIndicator color={C.text} />}
            </View>
          )}

          <View style={{ flexDirection: "row", gap: 10, marginTop: 18, width: "100%", maxWidth: 420 }}>
            <Segment options={[["post", "Post"], ["story", "Story"]]} value={format} onChange={v => setFormat(v as ShareFormat)} />
            <Segment options={[["light", "Light"], ["dark", "Dark"]]} value={theme} onChange={v => setTheme(v as ShareTheme)} />
          </View>
        </ScrollView>

        {web && (
          <View style={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: Math.max(insets.bottom, 16), gap: 10, width: "100%", maxWidth: 460, alignSelf: "center" }}>
            {canShareFiles && (
              <Pressable onPress={share} disabled={!out}
                style={({ pressed }) => ({ height: 52, borderRadius: 14, backgroundColor: C.text, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", opacity: !out ? 0.4 : pressed ? 0.8 : 1 })}>
                <Share2 size={18} color={C.bg} />
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.bg }}>Share to Instagram, X, Facebook…</Text>
              </Pressable>
            )}
            <Pressable onPress={save} disabled={!out}
              style={({ pressed }) => ({
                height: 52, borderRadius: 14, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center",
                backgroundColor: canShareFiles ? "transparent" : C.text, borderWidth: canShareFiles ? 1 : 0, borderColor: C.text2,
                opacity: !out ? 0.4 : pressed ? 0.8 : 1,
              })}>
              <Download size={18} color={canShareFiles ? C.text : C.bg} />
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: canShareFiles ? C.text : C.bg }}>Save image</Text>
            </Pressable>
            <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, textAlign: "center", lineHeight: 17 }}>
              {note ?? (canShareFiles ? "Pick Instagram, Facebook, X or any app from your phone's share menu." : "Save the image, then post it from Instagram, Facebook or X.")}
            </Text>
          </View>
        )}
      </View>
    </Modal>
  );
}

function Segment({ options, value, onChange }: { options: [string, string][]; value: string; onChange: (v: string) => void }) {
  return (
    <View style={{ flex: 1, flexDirection: "row", backgroundColor: inkA(0.07), borderRadius: 12, padding: 3 }}>
      {options.map(([k, label]) => (
        <Pressable key={k} onPress={() => onChange(k)} accessibilityState={{ selected: value === k }}
          style={{ flex: 1, paddingVertical: 8, borderRadius: 9, alignItems: "center", backgroundColor: value === k ? C.text : "transparent" }}>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: value === k ? C.bg : C.text }}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}
