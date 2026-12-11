/**
 * Steps, sleep, distance and calories burned: data hook and formatting.
 * Values come from Apple Health (via the user's Shortcut), from what the user
 * typed, or (calories only) an estimate from workouts and steps.
 */
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api";
import type { Units } from "@/lib/weather";

export type ActivitySource = "apple_health" | "manual" | null;

export interface ActivityDay {
  date: string;
  steps: number | null; stepsSource: ActivitySource;
  sleepMinutes: number | null; sleepSource: ActivitySource;
  /** The day's distance: logged runs, or the device total when that's bigger */
  distanceM: number | null; distanceSource: ActivitySource;
  /** Apple Health's total for the day, if synced */
  deviceDistanceM?: number | null;
  /** Runs/walks the user logged that day */
  distanceEntries?: DistanceEntry[];
  activeKcal: number | null; activeKcalSource: ActivitySource;
  estimatedKcal: number; estimatedWorkoutKcal: number; estimatedMoveKcal: number;
}

export interface DistanceEntry { id: number; meters: number; durationSec: number | null }

export interface ActivityData {
  days: ActivityDay[];
  /** workoutsPerWeek: the user's own weekly goal, null = follow the routine */
  goals: { steps: number; sleepMinutes: number; workoutsPerWeek: number | null };
  appleHealth: { connected: boolean; lastSyncAt: string | null };
}

const localISO = (d: Date) => d.toLocaleDateString("en-CA");
export function daysAgo(n: number): string { const d = new Date(); d.setDate(d.getDate() - n); return localISO(d); }

export const ACTIVITY_KEY = "/api/activity";

/** Last 90 days of activity (enough for every chart period). */
export function useActivity() {
  const start = daysAgo(89), end = daysAgo(0);
  return useQuery<ActivityData>({
    queryKey: [ACTIVITY_KEY, start, end],
    queryFn: () => apiRequest("GET", `/api/activity?start=${start}&end=${end}`),
    refetchInterval: 5 * 60_000,
  });
}

export interface DistanceRow { id: number; name: string; username: string | null; avatarUrl: string | null; initials: string; color: string; distanceM: number; isMe: boolean }
export function useDistanceBoard(days = 7) {
  return useQuery<{ days: number; rows: DistanceRow[] }>({
    queryKey: ["/api/friends/distance-leaderboard", days],
    queryFn: () => apiRequest("GET", `/api/friends/distance-leaderboard?days=${days}`),
  });
}

/** Calories burned for a day: device or typed number if there is one, else the estimate. */
export function kcalFor(d: ActivityDay | undefined): { value: number; source: "apple_health" | "manual" | "estimate" } {
  if (d?.activeKcal != null) return { value: d.activeKcal, source: d.activeKcalSource === "apple_health" ? "apple_health" : "manual" };
  return { value: d?.estimatedKcal ?? 0, source: "estimate" };
}

export function sourceLabel(s: ActivitySource | "estimate"): string {
  return s === "apple_health" ? "From Apple Health" : s === "manual" ? "Entered by you" : s === "estimate" ? "Estimated" : "";
}

export function fmtSleep(min: number | null | undefined): string {
  if (min == null) return "—";
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  return m ? `${h}h ${m}m` : `${h}h`;
}

/** "7.5", "7h 30m", "7:30", "450m" → minutes; null if not understood. */
export function parseSleep(raw: string): number | null {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  let m = s.match(/^(\d{1,2}):(\d{2})$/);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  const hr = s.match(/(\d+(?:[.,]\d+)?)\s*h/), mi = s.match(/(\d+)\s*m/);
  if (hr || mi) return Math.round((hr ? Number(hr[1].replace(",", ".")) * 60 : 0) + (mi ? Number(mi[1]) : 0));
  const n = Number(s.replace(",", "."));
  if (!Number.isFinite(n)) return null;
  return Math.round(n <= 24 ? n * 60 : n);
}

export const distUnit = (u: Units) => (u === "imperial" ? "mi" : "km");
export const metersToUnit = (m: number, u: Units) => (u === "imperial" ? m / 1609.344 : m / 1000);
export const unitToMeters = (v: number, u: Units) => (u === "imperial" ? v * 1609.344 : v * 1000);
export function fmtDist(m: number | null | undefined, u: Units, digits = 1): string {
  if (m == null) return "—";
  return metersToUnit(m, u).toFixed(digits);
}

/** 1925 → "32:05", 4500 → "1:15:00" */
export function fmtDuration(sec: number | null | undefined): string {
  if (sec == null || sec <= 0) return "";
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.round(sec % 60);
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

/**
 * Run time as typed: "32" (minutes), "32:05" (min:sec), "1:05:30" (h:min:sec),
 * or "1h 5m", "45 min". Returns seconds, null if blank, NaN if it can't be read.
 */
export function parseDuration(text: string): number | null {
  const t = text.trim().toLowerCase();
  if (!t) return null;
  if (/^\d+(\.\d+)?$/.test(t)) return Math.round(Number(t) * 60);
  const colon = t.match(/^(\d+):(\d{1,2})(?::(\d{1,2}))?$/);
  if (colon) {
    const [a, b, c] = [Number(colon[1]), Number(colon[2]), colon[3] != null ? Number(colon[3]) : null];
    if (b >= 60 || (c != null && c >= 60)) return NaN;
    return c == null ? a * 60 + b : a * 3600 + b * 60 + c;
  }
  const h = t.match(/(\d+(?:\.\d+)?)\s*h/), m = t.match(/(\d+(?:\.\d+)?)\s*m(?!s)/), s = t.match(/(\d+)\s*s/);
  if (!h && !m && !s) return NaN;
  return Math.round((h ? Number(h[1]) * 3600 : 0) + (m ? Number(m[1]) * 60 : 0) + (s ? Number(s[1]) : 0));
}

/** Pace per mile/km, e.g. "8:32". */
export function fmtPace(meters: number, sec: number | null | undefined, u: Units): string {
  if (!sec || meters <= 0) return "";
  return fmtDuration(Math.round(sec / metersToUnit(meters, u)));
}
