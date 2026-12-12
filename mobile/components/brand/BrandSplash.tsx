/**
 * Opening splash: off-white screen, three small captions, and an oversized
 * BALUNCE wordmark anchored to the bottom. Fades out on its own.
 */
import { useEffect, useRef, useState } from "react";
import { Animated, Platform, Text, View, useWindowDimensions } from "react-native";
import { BalunceWordmark } from "./BalunceLogo";
import { BRAND } from "./tokens";

const HOLD_MS = 1600;
const FADE_MS = 350;
const MAX_CONTENT_W = 640;
const PAD = 24;

const CAPTIONS = [
  { label: "Fitness", value: "Train smarter" },
  { label: "Nutrition", value: "Eat better" },
  { label: "Wellness", value: "Balunce." },
];

/** Three captions over the oversized wordmark; the splash and the sign-in screen share it. */
export function BrandFooter() {
  const { width } = useWindowDimensions();
  const contentW = Math.min(width, MAX_CONTENT_W) - PAD * 2;
  return (
    <View style={{ width: contentW, alignSelf: "center" }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 20 }}>
        {CAPTIONS.map(c => (
          <View key={c.label}>
            <Text style={{ fontFamily: "Sora", fontSize: 11, color: BRAND.muted }}>{c.label}</Text>
            <Text style={{ fontFamily: "Sora-Medium", fontSize: 12, color: BRAND.black, marginTop: 2 }}>{c.value}</Text>
          </View>
        ))}
      </View>
      <BalunceWordmark width={contentW} />
    </View>
  );
}
/** Space below the footer, the same on the splash and the sign-in screen */
export const BRAND_FOOTER_BOTTOM = 36;

// Replaying the splash (used on sign-out): it fades in over whatever is showing, the caller
// switches screens underneath once it fully covers them, then it holds and fades out.
const FADE_IN_MS = 220;
const REPLAY_HOLD_MS = 1100;
/** How long until a replayed splash fully covers the screen */
export const SPLASH_COVER_MS = FADE_IN_MS + 30;
const replayListeners = new Set<() => void>();
export function replayBrandSplash() {
  replayListeners.forEach(fn => fn());
}

export function BrandSplash() {
  const opacity = useRef(new Animated.Value(1)).current;
  const [done, setDone] = useState(false);
  const [run, setRun] = useState(0); // 0 = the opening splash; bumps on every replay

  useEffect(() => {
    replayListeners.add(() => { setDone(false); setRun(r => r + 1); });
    return () => replayListeners.clear();
  }, []);

  useEffect(() => {
    const native = Platform.OS !== "web";
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fadeOutAfter = (ms: number) => {
      timer = setTimeout(() => {
        Animated.timing(opacity, { toValue: 0, duration: FADE_MS, useNativeDriver: native })
          .start(({ finished }) => { if (finished) setDone(true); });
      }, ms);
    };
    opacity.stopAnimation();
    if (run === 0) {
      fadeOutAfter(HOLD_MS);
    } else {
      opacity.setValue(0);
      Animated.timing(opacity, { toValue: 1, duration: FADE_IN_MS, useNativeDriver: native })
        .start(({ finished }) => { if (finished) fadeOutAfter(REPLAY_HOLD_MS); });
    }
    return () => { if (timer) clearTimeout(timer); opacity.stopAnimation(); };
  }, [run, opacity]);

  if (done) return null;

  return (
    <Animated.View
      style={{
        position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 100,
        backgroundColor: BRAND.paper, opacity,
        justifyContent: "flex-end", alignItems: "center", paddingBottom: BRAND_FOOTER_BOTTOM,
      }}
    >
      <BrandFooter />
    </Animated.View>
  );
}
