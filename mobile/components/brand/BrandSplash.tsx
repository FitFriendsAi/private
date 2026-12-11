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

export function BrandSplash() {
  const opacity = useRef(new Animated.Value(1)).current;
  const [done, setDone] = useState(false);

  useEffect(() => {
    const id = setTimeout(() => {
      Animated.timing(opacity, {
        toValue: 0,
        duration: FADE_MS,
        useNativeDriver: Platform.OS !== "web",
      }).start(() => setDone(true));
    }, HOLD_MS);
    return () => clearTimeout(id);
  }, [opacity]);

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
