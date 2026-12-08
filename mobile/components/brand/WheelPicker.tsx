/**
 * Vertical number wheel: the centred value is large, neighbours shrink and fade.
 * Scroll (snaps to a row) or tap a value to select it.
 */
import { useEffect, useRef } from "react";
import { ScrollView, View, Text, Pressable, Platform } from "react-native";
import { BRAND } from "./tokens";

const ROW = 52;
const VISIBLE = 7;
const PAD_ROWS = (VISIBLE - 1) / 2;

// by distance from the selected row
const SIZES = [48, 32, 26, 20, 16];
const FADES = [1, 0.42, 0.28, 0.16, 0.08];

interface Props {
  values: number[];
  value: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
}

export function WheelPicker({ values, value, onChange, format = String }: Props) {
  const ref = useRef<ScrollView>(null);
  const placed = useRef(false);
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(settle.current), []);
  const index = Math.max(0, values.indexOf(value));

  // react-native-web ignores snapToInterval, so use CSS scroll snapping there.
  const webSnap = Platform.OS === "web" ? ({ scrollSnapType: "y mandatory" } as any) : null;
  const webSnapRow = Platform.OS === "web" ? ({ scrollSnapAlign: "center" } as any) : null;

  return (
    <View style={{ height: ROW * VISIBLE, width: 220 }}>
      <View pointerEvents="none" style={{
        position: "absolute", left: 30, right: 30, top: ROW * PAD_ROWS - 4, height: ROW + 8,
        borderTopWidth: 1, borderBottomWidth: 1, borderColor: BRAND.line,
      }} />
      <ScrollView
        ref={ref}
        style={webSnap}
        showsVerticalScrollIndicator={false}
        snapToInterval={ROW}
        decelerationRate="fast"
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingVertical: ROW * PAD_ROWS }}
        onContentSizeChange={() => {
          if (placed.current) return;
          ref.current?.scrollTo({ y: index * ROW, animated: false });
          placed.current = true;
        }}
        onScroll={e => {
          if (!placed.current) return;
          const y = e.nativeEvent.contentOffset.y;
          const i = Math.min(values.length - 1, Math.max(0, Math.round(y / ROW)));
          if (values[i] !== value) onChange(values[i]);
          // CSS snapping doesn't always engage on web, so centre the row once scrolling stops.
          if (Platform.OS === "web") {
            clearTimeout(settle.current);
            settle.current = setTimeout(() => {
              if (Math.abs(y - i * ROW) > 1) ref.current?.scrollTo({ y: i * ROW, animated: true });
            }, 160);
          }
        }}
      >
        {values.map((v, i) => {
          const d = Math.min(SIZES.length - 1, Math.abs(i - index));
          return (
            <Pressable
              key={v}
              onPress={() => ref.current?.scrollTo({ y: i * ROW, animated: true })}
              style={[{ height: ROW, alignItems: "center", justifyContent: "center" }, webSnapRow]}
            >
              <Text style={{
                fontFamily: d === 0 ? "Sora-SemiBold" : "Sora-Medium",
                fontSize: SIZES[d], color: BRAND.black, opacity: FADES[d],
              }}>
                {format(v)}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}
