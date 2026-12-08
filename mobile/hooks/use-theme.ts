import { C } from "@/lib/theme";

// Kept so existing screens can keep reading `palette.*`.
const palette = {
  accent: C.text,
  accentText: C.bg,
  card: C.card,
  cardBorder: C.line,
  bg: C.bg,
  text: C.text,
  muted: C.muted,
  tabBar: C.bg,
};

export function useTheme() {
  return { palette };
}
