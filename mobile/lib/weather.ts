/**
 * Weather for the Home chip and the Weather page.
 *
 * Forecasts come from Open-Meteo (free, no key). The place is either the
 * browser's location (reverse-geocoded by BigDataCloud for a city name) or a
 * city the user searched for. Coordinates are rounded to ~1 km before they
 * leave the device, and the chosen place is remembered on this device.
 */
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api";

export type Units = "imperial" | "metric";

export interface Place {
  lat: number;
  lon: number;
  name: string;      // "Austin, Texas"
  source: "gps" | "search";
}

export interface HourPoint { time: string; temp: number; code: number; isDay: boolean }
export interface DayPoint { date: string; min: number; max: number; code: number }

export interface Weather {
  place: Place;
  units: Units;
  /** Local time at the place, "YYYY-MM-DDTHH:MM" */
  now: string;
  temp: number;
  feelsLike: number;
  code: number;
  isDay: boolean;
  humidity: number;
  windSpeed: number;
  windDir: string;
  pressureHpa: number;
  visibilityM: number | null;
  uv: number;
  sunrise: string | null;
  sunset: string | null;
  hours: HourPoint[];
  days: DayPoint[];
}

const PLACE_KEY = "balunce_weather_place";
const round2 = (n: number) => Math.round(n * 100) / 100;

export async function loadPlace(): Promise<Place | null> {
  try {
    const raw = await AsyncStorage.getItem(PLACE_KEY);
    const p = raw ? JSON.parse(raw) : null;
    return p && typeof p.lat === "number" && typeof p.lon === "number" ? p : null;
  } catch { return null; }
}

export async function savePlace(p: Place): Promise<void> {
  await AsyncStorage.setItem(PLACE_KEY, JSON.stringify(p));
}

/** True when this device can ask for its location (web build in a browser with geolocation). */
export const canLocate = Platform.OS === "web" && typeof navigator !== "undefined" && !!navigator.geolocation;

function currentPosition(): Promise<{ lat: number; lon: number }> {
  return new Promise((resolve, reject) => {
    if (!canLocate) return reject(new Error("Location isn't available here. Search for a city instead."));
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: round2(pos.coords.latitude), lon: round2(pos.coords.longitude) }),
      (err) => reject(new Error(err.code === 1
        ? "Location access is off. Allow it in your browser, or search for a city."
        : "Couldn't find your location. Try again or search for a city.")),
      { enableHighAccuracy: false, timeout: 12_000, maximumAge: 30 * 60_000 },
    );
  });
}

async function placeName(lat: number, lon: number): Promise<string> {
  try {
    const r = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`);
    const j = await r.json();
    const city = j.city || j.locality || "";
    const region = j.countryCode === "US" ? j.principalSubdivision : j.countryName;
    return [city, region].filter(Boolean).join(", ") || "Your location";
  } catch { return "Your location"; }
}

/** Asks for the device location and saves it as the weather place. */
export async function locateMe(): Promise<Place> {
  const { lat, lon } = await currentPosition();
  const place: Place = { lat, lon, name: await placeName(lat, lon), source: "gps" };
  await savePlace(place);
  return place;
}

/** Re-checks the location without prompting (only if it was already allowed). Returns null if unchanged. */
async function refreshGpsPlace(prev: Place): Promise<Place | null> {
  if (!canLocate) return null;
  try {
    const perm = await (navigator as any).permissions?.query({ name: "geolocation" });
    if (perm && perm.state !== "granted") return null;
    const { lat, lon } = await currentPosition();
    if (Math.abs(lat - prev.lat) < 0.05 && Math.abs(lon - prev.lon) < 0.05) return null;
    const place: Place = { lat, lon, name: await placeName(lat, lon), source: "gps" };
    await savePlace(place);
    return place;
  } catch { return null; }
}

export interface CityResult { lat: number; lon: number; name: string; detail: string }

export async function searchCities(q: string): Promise<CityResult[]> {
  const query = q.trim();
  if (query.length < 2) return [];
  const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=8&language=en&format=json`);
  const j = await r.json();
  return (j.results ?? []).map((c: any) => ({
    lat: round2(c.latitude), lon: round2(c.longitude),
    name: [c.name, c.country_code === "US" ? c.admin1 : c.country].filter(Boolean).join(", "),
    detail: [c.admin1, c.country].filter(Boolean).join(", "),
  }));
}

const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

async function fetchWeather(place: Place, units: Units): Promise<Weather> {
  const params = new URLSearchParams({
    latitude: String(place.lat), longitude: String(place.lon), timezone: "auto", forecast_days: "7",
    current: "temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,is_day,wind_speed_10m,wind_direction_10m,pressure_msl,visibility,uv_index",
    hourly: "temperature_2m,weather_code,is_day",
    daily: "temperature_2m_max,temperature_2m_min,weather_code,sunrise,sunset",
    ...(units === "imperial" ? { temperature_unit: "fahrenheit", wind_speed_unit: "mph" } : {}),
  });
  const r = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`);
  if (!r.ok) throw new Error("Weather is unavailable right now");
  const j = await r.json();
  const c = j.current, h = j.hourly, d = j.daily;

  // Hourly from the current hour on
  const hourNow = String(c.time).slice(0, 13);
  const startIdx = Math.max(0, (h.time as string[]).findIndex(t => t.slice(0, 13) === hourNow));
  const hours: HourPoint[] = (h.time as string[]).slice(startIdx, startIdx + 25).map((t, i) => ({
    time: t, temp: Math.round(h.temperature_2m[startIdx + i]), code: h.weather_code[startIdx + i], isDay: h.is_day[startIdx + i] === 1,
  }));
  // "Now" shows the current reading, same as the big number
  if (hours[0]) hours[0] = { ...hours[0], temp: Math.round(c.temperature_2m), code: c.weather_code, isDay: c.is_day === 1 };
  const days: DayPoint[] = (d.time as string[]).map((t, i) => ({
    date: t, min: Math.round(d.temperature_2m_min[i]), max: Math.round(d.temperature_2m_max[i]), code: d.weather_code[i],
  }));

  return {
    place, units, now: c.time,
    temp: Math.round(c.temperature_2m), feelsLike: Math.round(c.apparent_temperature),
    code: c.weather_code, isDay: c.is_day === 1,
    humidity: Math.round(c.relative_humidity_2m),
    windSpeed: Math.round(c.wind_speed_10m), windDir: COMPASS[Math.round((c.wind_direction_10m ?? 0) / 45) % 8],
    pressureHpa: c.pressure_msl, visibilityM: c.visibility ?? null, uv: Math.round(c.uv_index ?? 0),
    sunrise: d.sunrise?.[0] ?? null, sunset: d.sunset?.[0] ?? null,
    hours, days,
  };
}

/** The saved place, refreshed from GPS in the background when location was already allowed. */
export function usePlace() {
  const qc = useQueryClient();
  return useQuery<Place | null>({
    queryKey: ["weather-place"],
    queryFn: async () => {
      const p = await loadPlace();
      if (p?.source === "gps") {
        refreshGpsPlace(p).then(next => { if (next) qc.setQueryData(["weather-place"], next); });
      }
      return p;
    },
    staleTime: Infinity,
  });
}

export function useUnits(): Units {
  const { data: profile } = useQuery<any>({ queryKey: ["/api/profile"], queryFn: () => apiRequest("GET", "/api/profile") });
  return profile?.weightUnitPreference === "kg" ? "metric" : "imperial";
}

export function useWeather() {
  const { data: place, isFetched: placeFetched } = usePlace();
  const units = useUnits();
  const q = useQuery<Weather>({
    queryKey: ["weather", place?.lat, place?.lon, units],
    queryFn: () => fetchWeather(place!, units),
    enabled: !!place,
    staleTime: 15 * 60_000,
    refetchInterval: 30 * 60_000,
  });
  return { ...q, place, placeFetched, units };
}

// ── Display helpers ──────────────────────────────────────────────────────────

export type WeatherKind = "clear" | "partly" | "cloudy" | "fog" | "drizzle" | "rain" | "snow" | "storm";

/** WMO weather code → a kind we have an icon for. */
export function weatherKind(code: number): WeatherKind {
  if (code === 0) return "clear";
  if (code <= 2) return "partly";
  if (code === 3) return "cloudy";
  if (code === 45 || code === 48) return "fog";
  if (code >= 51 && code <= 57) return "drizzle";
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 95) return "storm";
  return "cloudy";
}

export function weatherLabel(code: number, isDay = true): string {
  return ({
    clear: isDay ? "Sunny" : "Clear", partly: "Partly cloudy", cloudy: "Cloudy", fog: "Fog",
    drizzle: "Drizzle", rain: "Rain", snow: "Snow", storm: "Thunderstorms",
  } as const)[weatherKind(code)];
}

/** "2026-12-10T07:23" → "7:23 a.m." */
export function clockLabel(iso: string | null): string {
  if (!iso) return "—";
  const [hh, mm] = iso.slice(11, 16).split(":").map(Number);
  return `${hh % 12 || 12}:${String(mm).padStart(2, "0")} ${hh < 12 ? "a.m." : "p.m."}`;
}

/** "2026-12-10T21:00" → "9 PM" */
export function hourLabel(iso: string): string {
  const hh = Number(iso.slice(11, 13));
  return `${hh % 12 || 12} ${hh < 12 ? "AM" : "PM"}`;
}

export function uvLabel(uv: number): string {
  return uv <= 2 ? "low" : uv <= 5 ? "moderate" : uv <= 7 ? "high" : uv <= 10 ? "very high" : "extreme";
}

export function visibilityLabel(m: number | null, units: Units): string {
  if (m == null) return "—";
  return units === "imperial" ? `${Math.round(m / 1609.34)} mi` : `${Math.round(m / 1000)} km`;
}

export function pressureLabel(hpa: number, units: Units): string {
  return units === "imperial" ? `${(hpa * 0.02953).toFixed(2)} inHg` : `${Math.round(hpa).toLocaleString("en-US").replace(",", " ")} hPa`;
}
