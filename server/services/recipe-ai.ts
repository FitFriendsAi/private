/**
 * Recipe AI: Claude writes original recipes shaped to the person's pantry,
 * diet, allergies and macro targets, and turns typed ingredient lines into
 * grams. Macros then come from USDA FoodData Central (public domain) when a
 * close match is found, falling back to the model's estimate.
 */
import Anthropic from "@anthropic-ai/sdk";
import { COACH_MODEL } from "./coach.js";
import {
  MAX_INGREDIENTS, MAX_STEPS, SLOT_LABEL, perServing,
  type FoodPrefs, type Ingredient, type Macros, type PantryItem, type RecipeDraft, type Slot,
} from "../../shared/meals.js";

export class RecipeAiError extends Error {
  constructor(message: string, public status = 500) { super(message); }
}

// ── Daily limits (each request is a paid model call) ─────────────────────────
export const RECIPE_LIMITS = { generate: 10, analyze: 25, import: 15, scan: 20 } as const;
const usage = new Map<string, number>();
const today = () => new Date().toISOString().slice(0, 10);
export function quota(userId: number, kind: keyof typeof RECIPE_LIMITS) {
  const key = `${userId}:${kind}:${today()}`;
  if ((usage.get(key) ?? 0) >= RECIPE_LIMITS[kind]) {
    throw new RecipeAiError(kind === "generate"
      ? `That's ${RECIPE_LIMITS.generate} recipe requests today, the daily limit. Try again tomorrow.`
      : kind === "import"
      ? `That's ${RECIPE_LIMITS.import} imports today, the daily limit. Try again tomorrow.`
      : kind === "scan"
      ? `That's ${RECIPE_LIMITS.scan} scans today, the daily limit. Try again tomorrow.`
      : `That's ${RECIPE_LIMITS.analyze} ingredient checks today, the daily limit. Try again tomorrow.`, 429);
  }
  return () => {
    if (usage.size > 10_000) for (const k of usage.keys()) if (!k.endsWith(today())) usage.delete(k);
    usage.set(key, (usage.get(key) ?? 0) + 1);
  };
}

export async function callTool<T>(prompt: string | any[], tool: { name: string; description: string; input_schema: any }, maxTokens: number): Promise<T> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new RecipeAiError("AI service is not configured. Contact support.");
  try {
    const msg = await new Anthropic({ apiKey }).messages.create({
      model: COACH_MODEL,
      max_tokens: maxTokens,
      tools: [tool],
      tool_choice: { type: "tool", name: tool.name },
      messages: [{ role: "user", content: prompt }],
    } as any);
    if (msg.stop_reason === "max_tokens") throw new RecipeAiError("The reply was cut short. Please try again.");
    const block = (msg.content as any[]).find(b => b.type === "tool_use");
    if (!block) throw new RecipeAiError("Unexpected reply. Please try again.");
    return block.input as T;
  } catch (err: any) {
    if (err instanceof RecipeAiError) throw err;
    if (err?.status === 429 || err?.status === 529) throw new RecipeAiError("The AI is busy right now. Try again in a minute.", 503);
    console.error("[recipe-ai]", err?.status, err?.message);
    throw new RecipeAiError("Couldn't reach the AI. Please try again.", 502);
  }
}

export const INGREDIENT_SCHEMA = {
  type: "object",
  properties: {
    text: { type: "string", description: "How it reads in the recipe, e.g. '2 chicken breasts (about 340 g)'" },
    name: { type: "string", description: "Short plain name, e.g. 'chicken breast', 'olive oil', 'rolled oats'" },
    grams: { type: "number", description: "Total weight for the whole recipe, in grams (ml for liquids)" },
    usda_query: { type: "string", description: "Search words for a generic USDA food, raw/uncooked form, e.g. 'chicken breast raw', 'rice white long-grain raw', 'oil olive'" },
    calories: { type: "number", description: "Your estimate for this amount" },
    protein_g: { type: "number" },
    carbs_g: { type: "number" },
    fat_g: { type: "number" },
  },
  required: ["text", "name", "grams", "usda_query", "calories", "protein_g", "carbs_g", "fat_g"],
};

export type RawIngredient = { text: string; name: string; grams: number; usda_query: string; calories: number; protein_g: number; carbs_g: number; fat_g: number };

// ── USDA lookup (Foundation + SR Legacy generic foods, values per 100 g) ─────
const usdaCache = new Map<string, Macros | null>();
async function usdaPer100g(query: string): Promise<Macros | null> {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  if (usdaCache.has(q)) return usdaCache.get(q)!;
  const key = process.env.USDA_API_KEY?.trim() || "DEMO_KEY";
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    const url = `https://api.nal.usda.gov/fdc/v1/foods/search?query=${encodeURIComponent(q)}&pageSize=3&dataType=Foundation,SR%20Legacy&api_key=${key}`;
    const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: "application/json" } });
    if (!res.ok) return null; // don't cache: may be a rate limit
    const data: any = await res.json();
    let out: Macros | null = null;
    for (const f of data.foods ?? []) {
      const n: Record<number, number> = {};
      for (const x of f.foodNutrients ?? []) n[x.nutrientId] = x.value ?? 0;
      const kcal = n[1008] ?? n[2047] ?? n[2048];
      if (kcal == null) continue;
      out = { calories: kcal, proteinG: n[1003] ?? 0, carbsG: n[1005] ?? 0, fatG: n[1004] ?? 0 };
      break;
    }
    if (usdaCache.size > 5000) usdaCache.clear();
    usdaCache.set(q, out);
    return out;
  } catch { return null; } finally { clearTimeout(timer); }
}

const r1 = (n: number) => Math.round(n * 10) / 10;
const num = (v: any, max = 100_000) => Math.min(max, Math.max(0, Number(v) || 0));

/**
 * Use USDA's numbers when they're in the same ballpark as the model's
 * estimate (a wrong match, like "oil" finding a fish oil, is usually far off).
 */
export async function withUsda(raw: RawIngredient[]): Promise<Ingredient[]> {
  return Promise.all(raw.slice(0, MAX_INGREDIENTS).map(async (r): Promise<Ingredient> => {
    const grams = num(r.grams, 5000);
    const est: Ingredient = {
      text: String(r.text ?? "").slice(0, 120), name: String(r.name ?? "").slice(0, 60).toLowerCase(), grams: Math.round(grams),
      calories: Math.round(num(r.calories)), proteinG: r1(num(r.protein_g)), carbsG: r1(num(r.carbs_g)), fatG: r1(num(r.fat_g)), source: "estimate",
    };
    if (!grams) return est;
    const per = await usdaPer100g(String(r.usda_query ?? r.name ?? ""));
    if (!per) return est;
    const f = grams / 100;
    const usda = { calories: Math.round(per.calories * f), proteinG: r1(per.proteinG * f), carbsG: r1(per.carbsG * f), fatG: r1(per.fatG * f) };
    const close = est.calories < 25 || (usda.calories >= est.calories * 0.5 && usda.calories <= est.calories * 2);
    return close ? { ...est, ...usda, source: "usda" } : est;
  }));
}

function prefsLine(p: FoodPrefs): string {
  const parts: string[] = [];
  if (p.diet !== "none") parts.push(`Diet: ${p.diet.replace("_", "-")}.`);
  if (p.allergies.length) parts.push(`ALLERGIES (must never appear, including hidden sources like sauces, stocks, breads): ${p.allergies.join(", ")}.`);
  if (p.goals.length) parts.push(`Goals: ${p.goals.join(", ")}.`);
  if (p.dislikes.trim()) parts.push(`Won't eat: ${p.dislikes.trim().slice(0, 200)}.`);
  return parts.join(" ") || "No dietary restrictions.";
}

export async function generateRecipes(userId: number, o: {
  prefs: FoodPrefs; pantry: PantryItem[]; today: string;
  slot: Slot | null; request: string; usePantry: boolean;
  /** Per-serving goal for this meal, from the person's daily targets */
  goal: Macros | null;
}): Promise<RecipeDraft[]> {
  const record = quota(userId, "generate");
  const pantry = o.usePantry ? o.pantry
    .filter(p => !p.expiresOn || p.expiresOn >= o.today)
    .sort((a, b) => (a.expiresOn ?? "9999").localeCompare(b.expiresOn ?? "9999"))
    .slice(0, 60)
    .map(p => `- ${p.name}${p.qty ? ` (${p.qty})` : ""}${p.expiresOn ? `, use by ${p.expiresOn}` : ""}`).join("\n") : "";
  const prompt = [
    `Suggest 3 different original recipes${o.slot ? ` for ${SLOT_LABEL[o.slot].toLowerCase()}` : ""}. Write them yourself: well-known home-cooking dishes are fine, but don't copy any published recipe's wording.`,
    prefsLine(o.prefs),
    o.goal ? `Aim for about ${o.goal.calories} kcal and ${Math.round(o.goal.proteinG)} g protein per serving (within ~15%).` : "",
    pantry ? `They have these at home. Build the recipes mainly around them, using items that expire soonest first; a few common extras (oil, salt, spices) are fine:\n${pantry}` : "",
    o.request.trim() ? `They asked for: "${o.request.trim().slice(0, 300)}"` : "",
    `Today is ${o.today}. Keep steps short and practical. Use US kitchen amounts in the ingredient text but always give grams. Ingredient macros are for the full amount in the recipe.`,
  ].filter(Boolean).join("\n\n");

  const out = await callTool<{ recipes: any[] }>(prompt, {
    name: "suggest_recipes",
    description: "Return recipe suggestions",
    input_schema: {
      type: "object",
      properties: {
        recipes: {
          type: "array",
          items: {
            type: "object",
            properties: {
              title: { type: "string" },
              description: { type: "string", description: "One sentence" },
              emoji: { type: "string", description: "One food emoji" },
              minutes: { type: "integer", description: "Total time" },
              servings: { type: "integer" },
              tags: { type: "array", items: { type: "string" }, description: "Up to 4, lowercase, e.g. 'high protein', 'vegetarian', 'gluten-free', 'meal prep'" },
              ingredients: { type: "array", items: INGREDIENT_SCHEMA },
              steps: { type: "array", items: { type: "string" } },
              uses: { type: "array", items: { type: "string" }, description: "Names of the pantry items this uses, exactly as listed" },
            },
            required: ["title", "description", "emoji", "minutes", "servings", "tags", "ingredients", "steps", "uses"],
          },
        },
      },
      required: ["recipes"],
    },
  }, 8000);

  const drafts = await Promise.all((out.recipes ?? []).slice(0, 3).map(async (r): Promise<RecipeDraft> => {
    const ingredients = await withUsda(Array.isArray(r.ingredients) ? r.ingredients : []);
    const servings = Math.min(12, Math.max(1, Math.round(Number(r.servings) || 1)));
    return {
      title: String(r.title ?? "Recipe").slice(0, 80),
      description: String(r.description ?? "").slice(0, 240),
      emoji: String(r.emoji ?? "🍽️").slice(0, 4),
      minutes: Math.min(600, Math.max(1, Math.round(Number(r.minutes) || 20))),
      servings,
      tags: (Array.isArray(r.tags) ? r.tags : []).slice(0, 4).map((t: any) => String(t).toLowerCase().slice(0, 24)),
      ingredients,
      steps: (Array.isArray(r.steps) ? r.steps : []).slice(0, MAX_STEPS).map((s: any) => String(s).slice(0, 400)),
      uses: (Array.isArray(r.uses) ? r.uses : []).slice(0, 20).map((s: any) => String(s).slice(0, 60)),
      ...perServing(ingredients, servings),
    };
  }));
  record();
  return drafts;
}

/** Turn typed lines like "1 cup rice" into ingredients with grams and macros. */
export async function analyzeIngredients(userId: number, lines: string[]): Promise<Ingredient[]> {
  const clean = lines.map(l => l.trim().slice(0, 120)).filter(Boolean).slice(0, MAX_INGREDIENTS);
  if (!clean.length) return [];
  const record = quota(userId, "analyze");
  const out = await callTool<{ ingredients: RawIngredient[] }>(
    `Read these recipe ingredient lines. For each, give the weight in grams and nutrition for that amount. Keep "text" as the person wrote it. If an amount is missing, assume a typical amount for one recipe.\n\n${clean.map((l, i) => `${i + 1}. ${l}`).join("\n")}`,
    { name: "ingredients", description: "Return one entry per line, in order", input_schema: { type: "object", properties: { ingredients: { type: "array", items: INGREDIENT_SCHEMA } }, required: ["ingredients"] } },
    4000,
  );
  const result = await withUsda(out.ingredients ?? []);
  record();
  return result;
}

// ── Images people give us ────────────────────────────────────────────────────
const PHOTO_RE = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/;
const MAX_IMAGE_CHARS = 4_500_000;
/** Checked image blocks for a Claude request; throws a 400 the person can read. */
export function imageBlocks(images: unknown, max: number, none: string): any[] {
  const list = Array.isArray(images) ? images.slice(0, max) : [];
  if (!list.length) throw new RecipeAiError(none, 400);
  return list.map(i => {
    const m = typeof i === "string" && i.length <= MAX_IMAGE_CHARS ? i.match(PHOTO_RE) : null;
    if (!m) throw new RecipeAiError("One of those images couldn't be used. Try JPG or PNG photos.", 400);
    return { type: "image", source: { type: "base64", media_type: m[1], data: m[2] } };
  });
}
