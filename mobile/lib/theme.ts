/**
 * Balunce black-and-white theme, light and dark.
 *
 * The mode is read once when the app loads and changing it reloads the page,
 * so every style (including module-level constants) can use `C` directly.
 */
import { Platform } from "react-native";

export type Appearance = "light" | "dark" | "system";

const KEY = "balunce_appearance";
const web = Platform.OS === "web" && typeof window !== "undefined";

export function getAppearance(): Appearance {
  const v = web ? window.localStorage?.getItem(KEY) : null;
  return v === "dark" || v === "system" ? v : "light";
}

const appearance = getAppearance();
export const isDark =
  appearance === "dark" ||
  (appearance === "system" && web && window.matchMedia?.("(prefers-color-scheme: dark)").matches === true);

// Colors are 6-digit hex so call sites can append an alpha suffix.
const LIGHT = {
  bg: "#FFFFFF",
  card: "#F4F4F4",
  line: "#E7E7E7",
  text: "#000000",
  text2: "#4A4A4A",
  muted: "#8A8A8A",
  faint: "#C2C2C2",
  danger: "#D92D20",
};
const DARK: typeof LIGHT = {
  bg: "#000000",
  card: "#151515",
  line: "#292929",
  text: "#FFFFFF",
  text2: "#B4B4B4",
  muted: "#808080",
  faint: "#454545",
  danger: "#F97066",
};

export const C = isDark ? DARK : LIGHT;

const TEXT_RGB = isDark ? "255,255,255" : "0,0,0";
const BG_RGB = isDark ? "0,0,0" : "255,255,255";

/** Text color at the given opacity: subtle fills and secondary text on the page. */
export const inkA = (a: number) => `rgba(${TEXT_RGB},${a})`;
/** Page color at the given opacity: the same, but on a solid text-colored button or card. */
export const paperA = (a: number) => `rgba(${BG_RGB},${a})`;

export function setAppearance(next: Appearance) {
  if (!web) return;
  window.localStorage.setItem(KEY, next);
  window.location.reload();
}

if (web && document.body) document.body.style.backgroundColor = C.bg;
