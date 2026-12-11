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
  distanceM: number | null; distanceSource: ActivitySource;
  activeKcal: number | null; activeKcalSource: ActivitySource;
  estimatedKcal: number; estimatedWorkoutKcal: number; estimatedMoveKcal: number;
}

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
