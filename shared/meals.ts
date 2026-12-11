/**
 * Meal planning: food preferences, pantry, recipes and the weekly plan.
 * Shared by the server and the app; nothing here touches the database.
 */

export const SLOTS = ["breakfast", "lunch", "dinner", "snack"] as const;
export type Slot = typeof SLOTS[number];
export const SLOT_LABEL: Record<Slot, string> = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner", snack: "Snack" };

export const DIETS = [
  { key: "none", label: "None", icon: "none" },
  { key: "vegetarian", label: "Vegetarian", icon: "vegetarian" },
  { key: "vegan", label: "Vegan", icon: "vegan" },
  { key: "pescatarian", label: "Pescatarian", icon: "pescatarian" },
  { key: "low_carb", label: "Low-carb", icon: "low_carb" },
  { key: "paleo", label: "Paleo", icon: "paleo" },
  { key: "keto", label: "Keto", icon: "keto" },
  { key: "mediterranean", label: "Mediterranean", icon: "mediterranean" },
] as const;
export type Diet = typeof DIETS[number]["key"];

export const ALLERGENS = ["Gluten", "Dairy", "Egg", "Soy", "Peanut", "Tree nut", "Fish", "Shellfish", "Sesame"] as const;

export const FOOD_GOALS = [
  { key: "healthy", label: "Eat healthy", icon: "healthy" },
  { key: "plan", label: "Plan better", icon: "plan" },
  { key: "quick", label: "Quick & easy", icon: "quick" },
  { key: "budget", label: "Save money", icon: "budget" },
  { key: "muscle", label: "Build muscle", icon: "muscle" },
  { key: "lean", label: "Lose fat", icon: "lean" },
  { key: "waste", label: "Waste less", icon: "waste" },
] as const;

export interface FoodPrefs {
  diet: Diet;
  allergies: string[];
  goals: string[];
  dislikes: string;
  /** False until the person has been through the setup screens */
  done: boolean;
}
export const DEFAULT_PREFS: FoodPrefs = { diet: "none", allergies: [], goals: [], dislikes: "", done: false };

export const PANTRY_CATEGORIES = [
  { key: "produce", label: "Fruit & veg", icon: "produce" },
  { key: "protein", label: "Meat & fish", icon: "protein" },
  { key: "dairy", label: "Dairy & eggs", icon: "dairy" },
  { key: "grains", label: "Grains & bread", icon: "grains" },
  { key: "canned", label: "Cans & jars", icon: "canned" },
  { key: "spices", label: "Spices & sauces", icon: "spices" },
  { key: "frozen", label: "Frozen", icon: "frozen" },
  { key: "other", label: "Other", icon: "other" },
] as const;
export type PantryCategory = typeof PANTRY_CATEGORIES[number]["key"];

export interface Macros { calories: number; proteinG: number; carbsG: number; fatG: number }
export const ZERO: Macros = { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 };

/** Which product an ingredient or pantry item is, e.g. a scanned tub of yogurt. */
export interface ProductRef { name: string; brand: string | null; barcode: string | null }
/** A real product with its nutrition per 100 g (so any amount can be worked out). */
export interface Product extends ProductRef { per100g: Macros; /** One label serving, in grams */ servingG: number | null }

export interface PantryItem {
  id: number;
  name: string;
  category: PantryCategory;
  qty: string | null;
  /** YYYY-MM-DD, or null when it keeps */
  expiresOn: string | null;
  /** The exact product, when it was scanned or picked from a search */
  product: Product | null;
}

export interface Ingredient extends Macros {
  /** What the person reads, e.g. "2 chicken breasts" */
  text: string;
  /** Short name used to match the pantry, e.g. "chicken breast" */
  name: string;
  grams: number;
  /** Where the macros came from; "product" means a specific scanned or searched product */
  source: "usda" | "estimate" | "product";
  product?: ProductRef | null;
}

import type { PostAuthor } from "./posts";
export type RecipeAuthor = PostAuthor;

/** List view; macros are per serving. */
export interface RecipeCard extends Macros {
  id: number;
  title: string;
  minutes: number | null;
  servings: number;
  tags: string[];
  photoUrl: string | null;
  emoji: string;
  /** user: written by them; ai: made by the AI; import: from a link or photos. Only "user" recipes can be shared. */
  source: "user" | "ai" | "import";
  shared: boolean;
  saved: boolean;
  saves: number;
  author: RecipeAuthor;
  mine: boolean;
}

export interface Recipe extends RecipeCard {
  description: string | null;
  ingredients: Ingredient[];
  steps: string[];
}

/** A recipe the AI suggested that hasn't been saved yet. */
export interface RecipeDraft extends Macros {
  title: string;
  description: string;
  minutes: number;
  servings: number;
  emoji: string;
  tags: string[];
  ingredients: Ingredient[];
  steps: string[];
  /** Pantry items it uses */
  uses: string[];
}

export interface PlanEntry extends Macros {
  id: number;
  day: string;
  slot: Slot;
  servings: number;
  recipeId: number;
  title: string;
  emoji: string;
  photoUrl: string | null;
  loggedAt: string | null;
}

export interface PlanDay extends Macros { day: string; entries: PlanEntry[] }

export interface WeekPlan {
  start: string;
  days: PlanDay[];
  target: Macros | null;
  tdee: number | null;
  /** Projected change in lb if the counted days are eaten as planned, null without a TDEE or a mostly-planned day */
  projectedLb: number | null;
  /** Days with anything planned */
  plannedDays: number;
  /** Days planned enough to count toward the projection */
  projectedDays: number;
}

export const MAX_TITLE = 80;
export const MAX_INGREDIENTS = 30;
export const MAX_STEPS = 20;
export const KCAL_PER_LB = 3500;

const r1 = (n: number) => Math.round(n * 10) / 10;

export function addMacros(a: Macros, b: Macros, times = 1): Macros {
  return {
    calories: Math.round(a.calories + b.calories * times),
    proteinG: r1(a.proteinG + b.proteinG * times),
    carbsG: r1(a.carbsG + b.carbsG * times),
    fatG: r1(a.fatG + b.fatG * times),
  };
}

/** Per-serving macros from the whole recipe's ingredients. */
export function perServing(ingredients: Macros[], servings: number): Macros {
  const total = ingredients.reduce((s, i) => addMacros(s, i), ZERO);
  const n = Math.max(1, servings);
  return { calories: Math.round(total.calories / n), proteinG: r1(total.proteinG / n), carbsG: r1(total.carbsG / n), fatG: r1(total.fatG / n) };
}

/** A day counts toward the projection once it has at least this share of maintenance calories planned. */
export const FULL_DAY_SHARE = 0.6;

/**
 * Days to include in the projection. Days with nothing planned, or only a
 * snack or one meal, are left out: counting them would show a big loss for
 * a day that just isn't planned yet.
 */
export function projectionDays<T extends Macros>(days: T[], tdee: number | null): T[] {
  return tdee ? days.filter(d => d.calories >= tdee * FULL_DAY_SHARE) : [];
}

/** Pounds gained (+) or lost (−) if the counted days are eaten as planned, against maintenance calories. */
export function projectLb(days: Macros[], tdee: number | null): number | null {
  const counted = projectionDays(days, tdee);
  if (!tdee || !counted.length) return null;
  const diff = counted.reduce((s, d) => s + d.calories - tdee, 0);
  return Math.round((diff / KCAL_PER_LB) * 100) / 100;
}

/** "4h", "2d", "1w", "3w", "2mo"; "Expired" once past. Dates are local YYYY-MM-DD. */
export function expiresLabel(expiresOn: string | null, today: string): { label: string; soon: boolean; gone: boolean } | null {
  if (!expiresOn) return null;
  const days = Math.round((Date.parse(expiresOn + "T12:00:00Z") - Date.parse(today + "T12:00:00Z")) / 86_400_000);
  if (days < 0) return { label: "Expired", soon: true, gone: true };
  if (days === 0) return { label: "Today", soon: true, gone: false };
  if (days < 7) return { label: `${days}d`, soon: days <= 2, gone: false };
  if (days < 60) return { label: `${Math.floor(days / 7)}w`, soon: false, gone: false };
  return { label: `${Math.floor(days / 30)}mo`, soon: false, gone: false };
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim()
  .split(" ").map(w => w.length > 3 && w.endsWith("es") && !w.endsWith("ses") ? w.slice(0, -2) : w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w).join(" ");

/** Does the pantry item cover this ingredient? Word-level match so "egg" ≠ "eggplant". */
export function pantryHas(pantryName: string, ingredientName: string): boolean {
  const p = norm(pantryName), i = norm(ingredientName);
  if (!p || !i) return false;
  if (p === i) return true;
  const pw = p.split(" "), iw = i.split(" ");
  // Every word of the shorter name appears in the longer one
  const [short, long] = pw.length <= iw.length ? [pw, iw] : [iw, pw];
  return short.every(w => long.includes(w));
}

/** Monday of the week containing `day` (YYYY-MM-DD). */
export function weekStart(day: string): string {
  const d = new Date(day + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

export function addDays(day: string, n: number): string {
  const d = new Date(day + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// ── Real products ───────────────────────────────────────────────────────────
/** What a food search or barcode lookup gives: nutrition for one serving of `servingSizeG` grams. */
export interface FoodFacts {
  name: string; brand?: string | null; barcode?: string | null; servingSizeG: number;
  calories: number; proteinG: number; carbsG: number; fatG: number;
}

/** Per-100 g nutrition from per-serving facts; null when the serving size isn't a usable weight. */
export function productFromFacts(f: FoodFacts): Product | null {
  const g = Number(f.servingSizeG);
  if (!f.name || !(g > 0) || g > 5000) return null;
  const k = 100 / g;
  return {
    name: String(f.name).trim().slice(0, 80), brand: f.brand ? String(f.brand).trim().slice(0, 60) : null, barcode: f.barcode ? String(f.barcode).slice(0, 20) : null,
    per100g: { calories: Math.round(f.calories * k * 10) / 10, proteinG: r1(f.proteinG * k), carbsG: r1(f.carbsG * k), fatG: r1(f.fatG * k) },
    servingG: Math.round(g * 10) / 10,
  };
}

export const productLabel = (p: ProductRef) => [p.brand, p.name].filter(Boolean).join(" ");

/** An ingredient made of `grams` of a real product. */
export function ingredientFromProduct(p: Product, grams: number): Ingredient {
  const g = Math.max(1, Math.round(grams));
  const f = g / 100;
  return {
    text: `${g} g ${productLabel(p)}`, name: p.name.toLowerCase().slice(0, 60), grams: g, source: "product",
    product: { name: p.name, brand: p.brand, barcode: p.barcode },
    calories: Math.round(p.per100g.calories * f), proteinG: r1(p.per100g.proteinG * f), carbsG: r1(p.per100g.carbsG * f), fatG: r1(p.per100g.fatG * f),
  };
}

/** The same ingredient with a different weight; nutrition scales with it. */
export function rescaleIngredient(i: Ingredient, grams: number): Ingredient {
  const g = Math.max(1, Math.round(grams));
  if (!i.grams) return { ...i, grams: g };
  const k = g / i.grams;
  return {
    ...i, grams: g, text: `${g} g ${i.product ? productLabel(i.product) : i.name || i.text}`,
    calories: Math.round(i.calories * k), proteinG: r1(i.proteinG * k), carbsG: r1(i.carbsG * k), fatG: r1(i.fatG * k),
  };
}
