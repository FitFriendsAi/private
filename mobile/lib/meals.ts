/** Meal planner queries and small helpers shared by the meal screens. */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api";
import type { FoodPrefs, PantryItem, RecipeCard, WeekPlan } from "@shared/meals";

export const PREFS_KEY = ["/api/meal-prefs"];
export const PANTRY_KEY = ["/api/pantry"];
export const PLAN_KEY = "/api/meal-plan";
export const RECIPES_KEY = "/api/recipes";

export const usePrefs = () => useQuery<FoodPrefs>({ queryKey: PREFS_KEY, queryFn: () => apiRequest("GET", "/api/meal-prefs") });
export const usePantry = () => useQuery<PantryItem[]>({ queryKey: PANTRY_KEY, queryFn: () => apiRequest("GET", "/api/pantry") });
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

export const errText = (e: unknown, fallback: string) => (e as any)?.message || fallback;
