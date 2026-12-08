/** Rest countdown docked under the exercise list. Tap the time to change the length. */
import { useState } from "react";
import { View, Text, Pressable } from "react-native";
import { Pause, Play, X } from "lucide-react-native";
import { C } from "@/lib/theme";

export function fmtRest(secs: number): string {
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
}

interface Props {
  secs: number;
  total: number;
  paused: boolean;
  length: number;
  onPause: () => void;
  onAdjust: (delta: number) => void;
  onLength: (secs: number) => void;
  onClose: () => void;
}

export function RestBar({ secs, total, paused, length, onPause, onAdjust, onLength, onClose }: Props) {
  const [choosing, setChoosing] = useState(false);
  const progress = Math.max(0, Math.min(1, secs / Math.max(total, secs, 1)));
  const color = secs <= 10 ? C.danger : C.text;

  const small = (label: string, delta: number) => (
    <Pressable onPress={() => onAdjust(delta)} accessibilityLabel={`${label} seconds`} hitSlop={6}>
      <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: C.muted }}>{label}</Text>
    </Pressable>
  );
  const round = (label: string, onPress: () => void, children: React.ReactNode) => (
    <Pressable
      onPress={onPress}
      accessibilityLabel={label}
      style={({ pressed }) => ({
        width: 36, height: 36, borderRadius: 18, backgroundColor: C.bg,
        alignItems: "center", justifyContent: "center", opacity: pressed ? 0.6 : 1,
      })}
    >
      {children}
    </Pressable>
  );

  return (
    <View style={{ paddingHorizontal: 12, paddingTop: 6, paddingBottom: 12 }}>
      <View style={{ backgroundColor: C.card, borderRadius: 24, padding: 10, borderWidth: 1, borderColor: C.line }}>
        {choosing && (
          <View style={{ flexDirection: "row", gap: 8, marginBottom: 10 }}>
            {[60, 90, 120, 180].map(d => (
              <Pressable
                key={d}
                onPress={() => { onLength(d); setChoosing(false); }}
                style={{
                  flex: 1, alignItems: "center", paddingVertical: 8, borderRadius: 12,
                  backgroundColor: length === d ? C.text : C.bg,
                }}
              >
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: length === d ? C.bg : C.text }}>
                  {fmtRest(d)}
                </Text>
              </Pressable>
            ))}
          </View>
        )}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Pressable onPress={() => setChoosing(v => !v)} accessibilityLabel="Change rest length" style={{ paddingLeft: 6 }}>
            <Text style={{ fontFamily: "Sora-Bold", fontSize: 22, color, minWidth: 54 }}>{fmtRest(secs)}</Text>
          </Pressable>
          {small("−15", -15)}
          <View style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: C.line, overflow: "hidden" }}>
            <View style={{ width: `${progress * 100}%`, height: "100%", backgroundColor: color }} />
          </View>
          {small("+15", 15)}
          {round(paused ? "Resume rest" : "Pause rest", onPause,
            paused ? <Play size={15} color={C.text} /> : <Pause size={15} color={C.text} />)}
          {round("Skip rest", onClose, <X size={16} color={C.text} />)}
        </View>
      </View>
    </View>
  );
}
