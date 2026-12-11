/** Shopping list types and the logic for what a week of meals still needs. */
import { pantryHas, type Ingredient, type PantryCategory } from "./meals";

export interface ShoppingItem {
  id: number;
  name: string;
  /** e.g. "2", "1 lb", "450 g" */
  qty: string | null;
  /** The aisle, using the pantry categories so bought items file themselves */
  category: PantryCategory;
  /** Which store you plan to buy it at, if any */
  store: string | null;
  checked: boolean;
  priceCents: number | null;
}

/** Order the aisles are shown in, roughly the way a shop is walked. */
export const AISLE_ORDER: PantryCategory[] = ["produce", "dairy", "protein", "grains", "canned", "spices", "frozen", "other"];

// First matching rule wins, so the specific ones ("chicken broth", "peanut butter") come before the general.
const RULES: [PantryCategory, RegExp][] = [
  ["frozen", /\b(frozen|ice cream)\b/],
  ["canned", /\b(broth|stock|canned|can of|beans?|chickpeas?|lentils?|coconut milk|peanut butter|almond butter|tomato (sauce|paste)|crushed tomatoes|diced tomatoes|jam|jelly|tuna|olives|pickles?|salsa)\b/],
  ["spices", /\b(salt|black pepper|pepper flakes|cumin|paprika|oregano|cinnamon|turmeric|chili powder|curry|seasoning|spices?|extract|vanilla|soy sauce|hot sauce|sauce|vinegar|oil|mustard|ketchup|mayo|mayonnaise|honey|sugar|syrup|baking (soda|powder)|cornstarch)\b/],
  ["dairy", /\b(milk|cheese|cheddar|mozzarella|parmesan|feta|yogurt|yoghurt|butter|cream|sour cream|eggs?)\b/],
  ["protein", /\b(chicken|beef|pork|turkey|lamb|steak|bacon|sausage|ham|salmon|fish|cod|shrimp|prawns?|tofu|tempeh|mince|ground (beef|turkey|pork))\b/],
  ["grains", /\b(rice|pasta|spaghetti|noodles?|bread|buns?|rolls?|tortillas?|wraps?|flour|oats?|oatmeal|quinoa|couscous|cereal|bagels?|pita|granola)\b/],
  ["produce", /\b(apples?|bananas?|berries|strawberr\w+|blueberr\w+|lettuce|spinach|kale|arugula|tomato(es)?|onions?|scallions?|garlic|potato(es)?|carrots?|bell peppers?|peppers?|lemons?|limes?|oranges?|avocados?|broccoli|cauliflower|cucumbers?|mushrooms?|zucchini|celery|cabbage|corn|peas|ginger|cilantro|parsley|basil|mint|herbs?|mango|pineapple|grapes?|peach\w*|pears?|squash|pumpkin|eggplant|asparagus|sweet potato(es)?)\b/],
];

/** Which aisle an ingredient or product name belongs in. */
export function aisleOf(name: string): PantryCategory {
  const n = String(name ?? "").toLowerCase();
  for (const [cat, re] of RULES) if (re.test(n)) return cat;
  return "other";
}

/** "450 g", or "1.2 kg" from 1200 g; null when the weight is unknown. */
export function gramsLabel(g: number): string | null {
  if (!(g > 0)) return null;
  if (g >= 1000) return `${Math.round(g / 100) / 10} kg`;
  return `${g < 100 ? Math.round(g) : Math.round(g / 5) * 5} g`;
}

export interface PlannedRecipe { servingsPlanned: number; recipeServings: number; ingredients: Ingredient[] }
export interface Need { name: string; qty: string | null; category: PantryCategory }

/**
 * What the planned meals need that the pantry doesn't already cover.
 * Amounts for the same ingredient are added together, scaled to how many
 * servings are planned. Water is skipped.
 */
export function needsFromPlan(planned: PlannedRecipe[], pantryNames: string[]): Need[] {
  const totals = new Map<string, { name: string; grams: number }>();
  for (const p of planned) {
    const k = p.servingsPlanned / Math.max(1, p.recipeServings);
    for (const i of p.ingredients) {
      const name = String(i.name || i.text || "").trim().toLowerCase();
      if (!name || name === "water") continue;
      const t = totals.get(name) ?? { name, grams: 0 };
      t.grams += (i.grams || 0) * k;
      totals.set(name, t);
    }
  }
  const out: Need[] = [];
  for (const t of totals.values()) {
    if (pantryNames.some(p => pantryHas(p, t.name))) continue;
    out.push({ name: t.name.charAt(0).toUpperCase() + t.name.slice(1), qty: gramsLabel(t.grams), category: aisleOf(t.name) });
  }
  return out.sort((a, b) => AISLE_ORDER.indexOf(a.category) - AISLE_ORDER.indexOf(b.category) || a.name.localeCompare(b.name));
}
