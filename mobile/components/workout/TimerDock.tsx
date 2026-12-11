/**
 * Dark panel docked under the workout. Between sets it is a slim bar: workout time,
 * a ring for sets done, and a Rest button. While resting it opens into a large
 * countdown ring with pause, ±15 s and skip. Tap the countdown to change the length.
 */
import { useState } from "react";
import { View, Text, Pressable } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { Pause, Play, X, Timer } from "lucide-react-native";
import { C, inkA, paperA, isDark } from "@/lib/theme";

// Always a dark panel: black on the light theme, a raised grey on the dark one
const PANEL = isDark ? C.card : C.text;
const FG = isDark ? C.text : C.bg;
const fgA = isDark ? inkA : paperA;

export function fmtRest(secs: number): string {
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
}

export function fmtClock(secs: number): string {
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = String(secs % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${String(m).padStart(2, "0")}:${s}`;
}

function Ring({ size, stroke, progress, color }: { size: number; stroke: number; progress: number; color: string }) {
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(1, progress));
  return (
    <Svg width={size} height={size} style={{ position: "absolute", transform: [{ rotate: "-90deg" }] }}>
      <Circle cx={size / 2} cy={size / 2} r={r} stroke={fgA(0.14)} strokeWidth={stroke} fill="none" />
      {p > 0 && (
        <Circle
          cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none"
          strokeLinecap="round" strokeDasharray={`${circ} ${circ}`} strokeDashoffset={circ * (1 - p)}
        />
      )}
    </Svg>
  );
}

function RoundButton({ label, onPress, size = 40, solid, children }: {
  label: string; onPress: () => void; size?: number; solid?: boolean; children: React.ReactNode;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityLabel={label}
      hitSlop={6}
      style={({ pressed }) => ({
        width: size, height: size, borderRadius: size / 2,
        backgroundColor: solid ? FG : fgA(0.12),
        alignItems: "center", justifyContent: "center", opacity: pressed ? 0.6 : 1,
      })}
    >
      {children}
    </Pressable>
  );
}

interface Props {
  elapsed: number;
  setsDone: number;
  setsTotal: number;
  rest: { secs: number; total: number; paused: boolean; length: number } | null;
  onStartRest: () => void;
  onPause: () => void;
  onAdjust: (delta: number) => void;
  onLength: (secs: number) => void;
  onSkip: () => void;
}

export function TimerDock({ elapsed, setsDone, setsTotal, rest, onStartRest, onPause, onAdjust, onLength, onSkip }: Props) {
  const [choosing, setChoosing] = useState(false);
  const setsLabel = `${setsDone} of ${setsTotal} set${setsTotal !== 1 ? "s" : ""}`;
  const panel = { backgroundColor: PANEL, borderRadius: 28, marginHorizontal: 12, marginBottom: 12, marginTop: 6 } as const;

  if (!rest) {
    return (
      <View style={[panel, { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 12, paddingHorizontal: 14 }]}>
        <View style={{ width: 46, height: 46, alignItems: "center", justifyContent: "center" }}>
          <Ring size={46} stroke={4} progress={setsTotal ? setsDone / setsTotal : 0} color={FG} />
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: FG }}>{setsDone}</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontFamily: "Sora-Medium", fontSize: 22, color: FG, letterSpacing: 0.5 }}>{fmtClock(elapsed)}</Text>
          <Text style={{ fontFamily: "Sora", fontSize: 11, color: fgA(0.6) }} numberOfLines={1}>{setsLabel}</Text>
        </View>
        <Pressable
          onPress={onStartRest}
          accessibilityLabel="Start rest timer"
          style={({ pressed }) => ({
            flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 18,
            paddingHorizontal: 14, paddingVertical: 10, backgroundColor: fgA(0.12), opacity: pressed ? 0.6 : 1,
          })}
        >
          <Timer size={15} color={FG} />
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: FG }}>Rest</Text>
        </Pressable>
      </View>
    );
  }

  const { secs, total, paused, length } = rest;
  const ending = secs <= 10;
  const color = ending ? C.danger : FG;

  return (
    <View style={[panel, { padding: 16 }]}>
      <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: FG }}>{paused ? "Paused" : "Rest"}</Text>
          <Text style={{ fontFamily: "Sora", fontSize: 11, color: fgA(0.6), marginTop: 2 }}>
            {fmtClock(elapsed)} · {setsLabel}
          </Text>
        </View>
        <RoundButton label="Skip rest" onPress={() => { setChoosing(false); onSkip(); }}>
          <X size={17} color={FG} />
        </RoundButton>
      </View>

      <Pressable
        onPress={() => setChoosing(v => !v)}
        accessibilityLabel="Change rest length"
        style={{ alignSelf: "center", width: 150, height: 150, alignItems: "center", justifyContent: "center", marginVertical: 6 }}
      >
        <Ring size={150} stroke={5} progress={secs / Math.max(total, secs, 1)} color={color} />
        <Text style={{ fontFamily: "Sora-Medium", fontSize: 36, color, letterSpacing: 0.5 }}>{fmtRest(secs)}</Text>
        <Text style={{ fontFamily: "Sora", fontSize: 11, color: fgA(0.5), marginTop: 2 }}>of {fmtRest(length)}</Text>
      </Pressable>

      {choosing && (
        <View style={{ flexDirection: "row", gap: 8, marginBottom: 14 }}>
          {[60, 90, 120, 180].map(d => (
            <Pressable
              key={d}
              onPress={() => { onLength(d); setChoosing(false); }}
              style={{
                flex: 1, alignItems: "center", paddingVertical: 9, borderRadius: 14,
                backgroundColor: length === d ? FG : fgA(0.12),
              }}
            >
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: length === d ? PANEL : FG }}>{fmtRest(d)}</Text>
            </Pressable>
          ))}
        </View>
      )}

      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 28 }}>
        <RoundButton label="Minus 15 seconds" onPress={() => onAdjust(-15)} size={46}>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: FG }}>−15</Text>
        </RoundButton>
        <RoundButton label={paused ? "Resume rest" : "Pause rest"} onPress={onPause} size={56} solid>
          {paused ? <Play size={20} color={PANEL} /> : <Pause size={20} color={PANEL} />}
        </RoundButton>
        <RoundButton label="Plus 15 seconds" onPress={() => onAdjust(15)} size={46}>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: FG }}>+15</Text>
        </RoundButton>
      </View>
    </View>
  );
}
