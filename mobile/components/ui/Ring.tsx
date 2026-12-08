import Svg, { Circle } from "react-native-svg";
import { C } from "@/lib/theme";

/** Progress ring; `progress` is 0–1. */
export function Ring({ progress, size = 56, stroke = 6, color = C.text, track = C.line }: {
  progress: number; size?: number; stroke?: number; color?: string; track?: string;
}) {
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const dash = Math.max(0, Math.min(progress, 1)) * circ;
  return (
    <Svg width={size} height={size}>
      <Circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" />
      {dash > 0 && (
        <Circle
          cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none"
          strokeDasharray={`${dash} ${circ - dash}`} strokeLinecap="round"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      )}
    </Svg>
  );
}
