/** Meal planner queries and small helpers shared by the meal screens. */
import { Alert, Platform } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { shrink } from "@/components/social";
import { apiRequest } from "@/lib/api";
import type { FoodPrefs, PantryItem, RecipeCard, WeekPlan } from "@shared/meals";
import type { ShoppingItem } from "@shared/shopping";

export const PREFS_KEY = ["/api/meal-prefs"];
export const PANTRY_KEY = ["/api/pantry"];
export const SHOPPING_KEY = ["/api/shopping"];
export const PLAN_KEY = "/api/meal-plan";
export const RECIPES_KEY = "/api/recipes";

export const usePrefs = () => useQuery<FoodPrefs>({ queryKey: PREFS_KEY, queryFn: () => apiRequest("GET", "/api/meal-prefs") });
export const usePantry = () => useQuery<PantryItem[]>({ queryKey: PANTRY_KEY, queryFn: () => apiRequest("GET", "/api/pantry") });
export const useShopping = () => useQuery<ShoppingItem[]>({ queryKey: SHOPPING_KEY, queryFn: () => apiRequest("GET", "/api/shopping") });
export const useWeekPlan = (start: string, today: string) =>
  useQuery<WeekPlan>({ queryKey: [PLAN_KEY, start], queryFn: () => apiRequest("GET", `${PLAN_KEY}?start=${start}&today=${today}`) });

export function useRecipes(scope: "mine" | "saved" | "community", q: string, tag: string, sort: "new" | "popular") {
  const p = new URLSearchParams({ scope, sort });
  if (q.trim()) p.set("q", q.trim());
  if (tag) p.set("tag", tag);
  return useQuery<RecipeCard[]>({ queryKey: [RECIPES_KEY, scope, q.trim(), tag, sort], queryFn: () => apiRequest("GET", `${RECIPES_KEY}?${p}`) });
}

export function useRefreshMeals() {
  const qc = useQueryClient();
  return {
    plan: () => qc.invalidateQueries({ queryKey: [PLAN_KEY] }),
    recipes: () => qc.invalidateQueries({ queryKey: [RECIPES_KEY] }),
    pantry: () => qc.invalidateQueries({ queryKey: PANTRY_KEY }),
    all: () => { qc.invalidateQueries({ queryKey: [PLAN_KEY] }); qc.invalidateQueries({ queryKey: [RECIPES_KEY] }); },
  };
}

/** "420 kcal · 32g protein" */
export const macroLine = (m: { calories: number; proteinG: number }) => `${Math.round(m.calories)} kcal · ${Math.round(m.proteinG)}g protein`;

/** Choose up to `max` screenshots or photos of a recipe; returns readable JPEG data URLs. */
export async function pickRecipeImages(max: number): Promise<string[]> {
  if (Platform.OS !== "web") {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") { Alert.alert("Permission needed", "Allow photo library access to choose screenshots."); return []; }
  }
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ImagePicker.MediaTypeOptions.Images, allowsMultipleSelection: true, selectionLimit: max,
    quality: Platform.OS === "web" ? 1 : 0.7, base64: true,
  });
  if (result.canceled) return [];
  const out: string[] = [];
  for (const a of result.assets.slice(0, max)) {
    const raw = a.uri.startsWith("data:") ? a.uri : a.base64 ? `data:${a.mimeType ?? "image/jpeg"};base64,${a.base64}` : null;
    if (raw) out.push(await shrink(raw, 1700));
  }
  return out;
}

/** One photo straight from the camera (on the web, the phone's camera or a file chooser). */
export async function snapPhoto(): Promise<string | null> {
  if (Platform.OS !== "web") {
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== "granted") { Alert.alert("Permission needed", "Allow camera access to take a photo."); return null; }
  }
  const r = await ImagePicker.launchCameraAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, quality: Platform.OS === "web" ? 1 : 0.7, base64: true });
  if (r.canceled || !r.assets[0]) return null;
  const a = r.assets[0];
  const raw = a.uri.startsWith("data:") ? a.uri : a.base64 ? `data:${a.mimeType ?? "image/jpeg"};base64,${a.base64}` : null;
  return raw ? shrink(raw, 1700) : null;
}

export const errText = (e: unknown, fallback: string) => (e as any)?.message || fallback;
