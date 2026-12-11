/**
 * "Add BALUNCE to your home screen" on phone browsers. Android/Chrome gets the
 * real install prompt; iPhone gets the Share → Add to Home Screen steps.
 * Hidden once installed, and for two weeks after "Not now".
 */
import { useEffect, useState } from "react";
import { View, Text, Pressable, Platform } from "react-native";
import { Download, Share, X } from "lucide-react-native";

const DISMISS_KEY = "balunce.install.dismissedAt";
const SNOOZE_MS = 14 * 86_400_000;

// The browser fires this once, early: keep it for when the card is shown
let deferred: any = null;
if (Platform.OS === "web" && typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e: any) => { e.preventDefault(); deferred = e; });
}

function shouldShow(): "android" | "ios" | null {
  if (Platform.OS !== "web" || typeof window === "undefined") return null;
  const standalone = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as any).standalone;
  if (standalone) return null;
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
  const android = /Android/.test(ua);
  if (!ios && !android) return null;
  try {
    const t = Number(localStorage.getItem(DISMISS_KEY) ?? 0);
    if (Date.now() - t < SNOOZE_MS) return null;
  } catch {}
  return ios ? "ios" : "android";
}

export function InstallPrompt() {
  const [kind, setKind] = useState<"android" | "ios" | null>(null);
  const [canPrompt, setCanPrompt] = useState(false);

  useEffect(() => {
    // Give the page a moment before asking
    const t = setTimeout(() => { setKind(shouldShow()); setCanPrompt(!!deferred); }, 4000);
    const onPrompt = () => setCanPrompt(true);
    window.addEventListener?.("beforeinstallprompt", onPrompt);
    return () => { clearTimeout(t); window.removeEventListener?.("beforeinstallprompt", onPrompt); };
  }, []);

  if (!kind || (kind === "android" && !canPrompt)) return null;

  const dismiss = () => { try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch {} setKind(null); };
  const install = async () => {
    if (!deferred) return;
    deferred.prompt();
    try { await deferred.userChoice; } catch {}
    deferred = null;
    dismiss();
  };

  return (
    <View style={{ position: "absolute", left: 12, right: 12, bottom: 96, zIndex: 50, alignItems: "center" }} pointerEvents="box-none">
      <View style={{ width: "100%", maxWidth: 480, flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: "#0B0B0B", borderRadius: 18, padding: 14, shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 16, shadowOffset: { width: 0, height: 6 } }}>
        <View style={{ width: 38, height: 38, borderRadius: 10, backgroundColor: "#fff", alignItems: "center", justifyContent: "center" }}>
          {kind === "ios" ? <Share size={18} color="#000" /> : <Download size={18} color="#000" />}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: "#fff" }}>Get the BALUNCE app</Text>
          <Text style={{ fontFamily: "Sora", fontSize: 12, color: "rgba(255,255,255,0.65)", lineHeight: 17 }}>
            {kind === "ios" ? "Tap Share below, then “Add to Home Screen”." : "Install it on your home screen. Opens full screen, no app store."}
          </Text>
        </View>
        {kind === "android" ? (
          <Pressable onPress={install} style={{ backgroundColor: "#fff", borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 }}>
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: "#000" }}>Install</Text>
          </Pressable>
        ) : null}
        <Pressable onPress={dismiss} hitSlop={10} accessibilityLabel="Not now"><X size={18} color="rgba(255,255,255,0.7)" /></Pressable>
      </View>
    </View>
  );
}
