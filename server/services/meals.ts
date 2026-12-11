/**
 * Meal planning storage (see shared/meals.ts): food preferences, pantry,
 * recipes (your own, AI-made, and ones others share) and the meal plan.
 * Tables are created on first use. Recipe photos are resized JPEG data URLs
 * served from an address with a random key, like post photos.
 *
 * Takes the drizzle db as a parameter so it can be tested against a scratch
 * Postgres.
 */
import { sql, type SQL } from "drizzle-orm";
import { randomBytes } from "crypto";
import type { PostAuthor } from "../../shared/posts.js";
import {
  ALLERGENS, DEFAULT_PREFS, DIETS, FOOD_GOALS, MAX_INGREDIENTS, MAX_STEPS, MAX_TITLE, PANTRY_CATEGORIES, SLOTS,
  addDays, addMacros, perServing, projectLb, projectionDays, ZERO,
  type FoodPrefs, type Ingredient, type Macros, type PantryItem, type Product, type ProductRef, type PlanDay, type PlanEntry, type Recipe, type RecipeCard, type Slot, type WeekPlan,
} from "../../shared/meals.js";
import { AISLE_ORDER, aisleOf, needsFromPlan, type ShoppingItem } from "../../shared/shopping.js";

const rowsOf = (r: any): any[] => r?.rows ?? [];
const PHOTO_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_PHOTO_CHARS = 3_000_000;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
export const RECIPE_REPORT_HIDE_AT = 3;
const ymd = (v: any): string | null => v == null ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10);

export interface AuthorRow { id: number; name: string; username: string | null; avatarUpdatedAt: Date | null }
export class MealError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export interface RecipeInput {
  title: string;
  description?: string | null;
  emoji?: string;
  minutes?: number | null;
  servings: number;
  tags?: string[];
  ingredients: Ingredient[];
  steps: string[];
  source?: "user" | "ai" | "import";
  /** Only honoured for recipes the person wrote themselves */
  shared?: boolean;
  /** data URL to set, null to remove, undefined to leave alone */
  photo?: string | null;
}

export function mealOps(db: any, toAuthor: (u: AuthorRow) => PostAuthor, ready: () => Promise<void> = async () => {}) {
  let made: Promise<void> | null = null;
  const ensure = (): Promise<void> => {
    made ??= (async () => {
      await ready(); // user_blocks lives with the posts tables
      await db.execute(sql`CREATE TABLE IF NOT EXISTS "food_prefs" (
        "user_id" integer PRIMARY KEY NOT NULL REFERENCES "users"("id"),
        "diet" text NOT NULL DEFAULT 'none',
        "allergies" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "goals" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "dislikes" text NOT NULL DEFAULT '',
        "updated_at" timestamp DEFAULT now() NOT NULL
      )`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS "pantry_items" (
        "id" serial PRIMARY KEY NOT NULL,
        "user_id" integer NOT NULL REFERENCES "users"("id"),
        "name" text NOT NULL,
        "category" text NOT NULL DEFAULT 'other',
        "qty" text,
        "expires_on" date,
        "created_at" timestamp DEFAULT now() NOT NULL
      )`);
      await db.execute(sql`ALTER TABLE "pantry_items" ADD COLUMN IF NOT EXISTS "product" jsonb`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS "pantry_items_user_idx" ON "pantry_items" ("user_id")`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS "recipes" (
        "id" serial PRIMARY KEY NOT NULL,
        "user_id" integer NOT NULL REFERENCES "users"("id"),
        "title" text NOT NULL,
        "description" text,
        "emoji" text NOT NULL DEFAULT '🍽️',
        "minutes" integer,
        "servings" integer NOT NULL DEFAULT 1,
        "tags" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "ingredients" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "steps" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "calories" real NOT NULL DEFAULT 0,
        "protein_g" real NOT NULL DEFAULT 0,
        "carbs_g" real NOT NULL DEFAULT 0,
        "fat_g" real NOT NULL DEFAULT 0,
        "source" text NOT NULL DEFAULT 'user',
        "shared" boolean NOT NULL DEFAULT false,
        "shared_at" timestamp,
        "photo_key" text,
        "photo" text,
        "hidden_at" timestamp,
        "deleted_at" timestamp,
        "created_at" timestamp DEFAULT now() NOT NULL
      )`);
      // Only recipes people wrote themselves are shared with the community
      await db.execute(sql`UPDATE "recipes" SET "shared" = false, "shared_at" = NULL WHERE "shared" AND "source" <> 'user'`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS "recipes_user_idx" ON "recipes" ("user_id", "id")`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS "recipes_shared_idx" ON "recipes" ("shared_at") WHERE "shared" AND "deleted_at" IS NULL`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS "recipe_saves" (
        "user_id" integer NOT NULL REFERENCES "users"("id"),
        "recipe_id" integer NOT NULL REFERENCES "recipes"("id") ON DELETE CASCADE,
        "created_at" timestamp DEFAULT now() NOT NULL,
        PRIMARY KEY ("user_id", "recipe_id")
      )`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS "recipe_saves_recipe_idx" ON "recipe_saves" ("recipe_id")`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS "recipe_reports" (
        "recipe_id" integer NOT NULL REFERENCES "recipes"("id") ON DELETE CASCADE,
        "reporter_id" integer NOT NULL REFERENCES "users"("id"),
        "reason" text NOT NULL,
        "created_at" timestamp DEFAULT now() NOT NULL,
        PRIMARY KEY ("recipe_id", "reporter_id")
      )`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS "meal_plan" (
        "id" serial PRIMARY KEY NOT NULL,
        "user_id" integer NOT NULL REFERENCES "users"("id"),
        "day" date NOT NULL,
        "slot" text NOT NULL,
        "recipe_id" integer NOT NULL REFERENCES "recipes"("id") ON DELETE CASCADE,
        "servings" real NOT NULL DEFAULT 1,
        "logged_at" timestamp,
        "created_at" timestamp DEFAULT now() NOT NULL
      )`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS "meal_plan_user_day_idx" ON "meal_plan" ("user_id", "day")`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS "shopping_items" (
        "id" serial PRIMARY KEY NOT NULL,
        "user_id" integer NOT NULL REFERENCES "users"("id"),
        "name" text NOT NULL,
        "qty" text,
        "category" text NOT NULL DEFAULT 'other',
        "store" text,
        "checked" boolean NOT NULL DEFAULT false,
        "price_cents" integer,
        "created_at" timestamp DEFAULT now() NOT NULL
      )`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS "shopping_items_user_idx" ON "shopping_items" ("user_id")`);
    })().catch(e => { made = null; throw e; });
    return made;
  };

  const one = async (q: SQL) => rowsOf(await db.execute(q))[0] as any;

  /** Either person has blocked the other. */
  const blockedWith = (viewerId: number, col: SQL) => sql`EXISTS (SELECT 1 FROM "user_blocks" b
    WHERE (b."blocker_id" = ${viewerId} AND b."blocked_id" = ${col}) OR (b."blocker_id" = ${col} AND b."blocked_id" = ${viewerId}))`;
  /** Recipe `r` is shown to others: shared, not removed, hidden, blocked or reported by the viewer. */
  const openTo = (viewerId: number) => sql`(r."shared" AND r."deleted_at" IS NULL AND r."hidden_at" IS NULL
    AND NOT ${blockedWith(viewerId, sql`r."user_id"`)}
    AND NOT EXISTS (SELECT 1 FROM "recipe_reports" x WHERE x."recipe_id" = r."id" AND x."reporter_id" = ${viewerId}))`;
  /** The viewer may open recipe `r`: their own, open to them, or already in their plan. */
  const canSee = (viewerId: number) => sql`((r."user_id" = ${viewerId} AND r."deleted_at" IS NULL) OR ${openTo(viewerId)}
    OR EXISTS (SELECT 1 FROM "meal_plan" m WHERE m."recipe_id" = r."id" AND m."user_id" = ${viewerId}))`;

  const photoUrl = (id: number, key: string | null) => key ? `/api/recipe-photos/${id}?k=${key}` : null;

  const cardCols = sql`r."id", r."user_id", r."title", r."emoji", r."minutes", r."servings", r."tags", r."calories", r."protein_g", r."carbs_g", r."fat_g",
    r."source", r."shared", r."photo_key", u."name" AS "author_name", u."username" AS "author_username", u."avatar_updated_at" AS "author_avatar",
    (SELECT count(*)::int FROM "recipe_saves" s WHERE s."recipe_id" = r."id") AS "saves"`;

  const toCard = (r: any, viewerId: number, savedIds: Set<number>): RecipeCard => ({
    id: Number(r.id),
    title: r.title,
    emoji: r.emoji,
    minutes: r.minutes == null ? null : Number(r.minutes),
    servings: Number(r.servings),
    tags: r.tags ?? [],
    calories: Math.round(Number(r.calories)), proteinG: Number(r.protein_g), carbsG: Number(r.carbs_g), fatG: Number(r.fat_g),
    photoUrl: photoUrl(Number(r.id), r.photo_key),
    source: r.source,
    shared: !!r.shared,
    saved: savedIds.has(Number(r.id)),
    saves: Number(r.saves ?? 0),
    author: toAuthor({ id: Number(r.user_id), name: r.author_name, username: r.author_username, avatarUpdatedAt: r.author_avatar }),
    mine: Number(r.user_id) === viewerId,
  });

  async function savedSet(userId: number, ids: number[]): Promise<Set<number>> {
    if (!ids.length) return new Set();
    const r = await db.execute(sql`SELECT "recipe_id" FROM "recipe_saves" WHERE "user_id" = ${userId} AND "recipe_id" IN (${sql.join(ids.map(i => sql`${i}`), sql`, `)})`);
    return new Set(rowsOf(r).map(x => Number(x.recipe_id)));
  }

  // ── Preferences ──────────────────────────────────────────────────────────
  async function prefs(userId: number): Promise<FoodPrefs> {
    await ensure();
    const r = await one(sql`SELECT * FROM "food_prefs" WHERE "user_id" = ${userId}`);
    if (!r) return { ...DEFAULT_PREFS };
    return { diet: r.diet, allergies: r.allergies ?? [], goals: r.goals ?? [], dislikes: r.dislikes ?? "", done: true };
  }

  async function setPrefs(userId: number, p: Partial<FoodPrefs>): Promise<FoodPrefs> {
    await ensure();
    const cur = await prefs(userId);
    const diet = DIETS.some(d => d.key === p.diet) ? p.diet! : cur.diet;
    const allergies = Array.isArray(p.allergies) ? ALLERGENS.filter(a => p.allergies!.includes(a)) : cur.allergies;
    const goals = Array.isArray(p.goals) ? FOOD_GOALS.map(g => g.key).filter(k => p.goals!.includes(k)) : cur.goals;
    const dislikes = typeof p.dislikes === "string" ? p.dislikes.trim().slice(0, 200) : cur.dislikes;
    await db.execute(sql`INSERT INTO "food_prefs" ("user_id", "diet", "allergies", "goals", "dislikes")
      VALUES (${userId}, ${diet}, ${JSON.stringify(allergies)}::jsonb, ${JSON.stringify(goals)}::jsonb, ${dislikes})
      ON CONFLICT ("user_id") DO UPDATE SET "diet" = EXCLUDED."diet", "allergies" = EXCLUDED."allergies",
        "goals" = EXCLUDED."goals", "dislikes" = EXCLUDED."dislikes", "updated_at" = now()`);
    return prefs(userId);
  }

  // ── Products ─────────────────────────────────────────────────────────────
  const num = (v: unknown, max: number) => Math.min(max, Math.max(0, Math.round((Number(v) || 0) * 10) / 10));
  const cleanRef = (p: any): ProductRef | null => {
    const name = typeof p?.name === "string" ? p.name.trim().slice(0, 80) : "";
    if (!name) return null;
    const brand = typeof p.brand === "string" && p.brand.trim() ? p.brand.trim().slice(0, 60) : null;
    const barcode = typeof p.barcode === "string" && /^\d{6,20}$/.test(p.barcode) ? p.barcode : null;
    return { name, brand, barcode };
  };
  function cleanProduct(p: any): Product | null {
    const ref = cleanRef(p);
    if (!ref || !p.per100g) return null;
    return {
      ...ref,
      per100g: { calories: num(p.per100g.calories, 1000), proteinG: num(p.per100g.proteinG, 100), carbsG: num(p.per100g.carbsG, 100), fatG: num(p.per100g.fatG, 100) },
      servingG: p.servingG ? num(p.servingG, 5000) || null : null,
    };
  }

  // ── Pantry ───────────────────────────────────────────────────────────────
  const toPantry = (r: any): PantryItem => ({ id: Number(r.id), name: r.name, category: r.category, qty: r.qty ?? null, expiresOn: ymd(r.expires_on), product: r.product ?? null });
  const cleanPantry = (p: Partial<PantryItem>) => {
    const name = String(p.name ?? "").trim().slice(0, 60);
    if (!name) throw new MealError("Give the item a name.");
    const category = PANTRY_CATEGORIES.some(c => c.key === p.category) ? p.category! : "other";
    const qty = p.qty ? String(p.qty).trim().slice(0, 30) || null : null;
    const expiresOn = p.expiresOn && DAY_RE.test(p.expiresOn) ? p.expiresOn : null;
    return { name, category, qty, expiresOn, product: cleanProduct(p.product) };
  };

  async function pantry(userId: number): Promise<PantryItem[]> {
    await ensure();
    const r = await db.execute(sql`SELECT * FROM "pantry_items" WHERE "user_id" = ${userId}
      ORDER BY "expires_on" ASC NULLS LAST, lower("name")`);
    return rowsOf(r).map(toPantry);
  }

  async function addPantry(userId: number, items: Partial<PantryItem>[]): Promise<PantryItem[]> {
    await ensure();
    const clean = items.slice(0, 50).map(cleanPantry);
    const count = await one(sql`SELECT count(*)::int AS n FROM "pantry_items" WHERE "user_id" = ${userId}`);
    if (Number(count?.n ?? 0) + clean.length > 300) throw new MealError("Your pantry is full (300 items). Remove a few first.");
    for (const c of clean) {
      await db.execute(sql`INSERT INTO "pantry_items" ("user_id", "name", "category", "qty", "expires_on", "product")
        VALUES (${userId}, ${c.name}, ${c.category}, ${c.qty}, ${c.expiresOn}, ${c.product ? JSON.stringify(c.product) : null}::jsonb)`);
    }
    return pantry(userId);
  }

  async function updatePantry(userId: number, id: number, p: Partial<PantryItem>): Promise<PantryItem> {
    await ensure();
    const cur = await one(sql`SELECT * FROM "pantry_items" WHERE "id" = ${id} AND "user_id" = ${userId}`);
    if (!cur) throw new MealError("Not found", 404);
    const c = cleanPantry({ ...toPantry(cur), ...p }); // a product left out of the update is kept; null removes it
    const r = await one(sql`UPDATE "pantry_items" SET "name" = ${c.name}, "category" = ${c.category}, "qty" = ${c.qty}, "expires_on" = ${c.expiresOn}, "product" = ${c.product ? JSON.stringify(c.product) : null}::jsonb
      WHERE "id" = ${id} AND "user_id" = ${userId} RETURNING *`);
    return toPantry(r);
  }

  async function removePantry(userId: number, ids: number[]): Promise<void> {
    await ensure();
    if (!ids.length) return;
    await db.execute(sql`DELETE FROM "pantry_items" WHERE "user_id" = ${userId} AND "id" IN (${sql.join(ids.map(i => sql`${i}`), sql`, `)})`);
  }

  // ── Recipes ──────────────────────────────────────────────────────────────
  function cleanRecipe(input: RecipeInput) {
    const title = String(input.title ?? "").trim().slice(0, MAX_TITLE);
    if (!title) throw new MealError("Give the recipe a name.");
    const ingredients: Ingredient[] = (Array.isArray(input.ingredients) ? input.ingredients : []).slice(0, MAX_INGREDIENTS).map(i => ({
      text: String(i.text ?? "").slice(0, 120), name: String(i.name ?? "").slice(0, 60), grams: Math.max(0, Math.round(Number(i.grams) || 0)),
      calories: Math.max(0, Math.round(Number(i.calories) || 0)), proteinG: Math.max(0, Number(i.proteinG) || 0),
      carbsG: Math.max(0, Number(i.carbsG) || 0), fatG: Math.max(0, Number(i.fatG) || 0),
      source: (i.source === "usda" || i.source === "product" ? i.source : "estimate") as Ingredient["source"],
      product: i.source === "product" ? cleanRef(i.product) : null,
    })).filter(i => i.text || i.name);
    if (!ingredients.length) throw new MealError("Add at least one ingredient.");
    const steps = (Array.isArray(input.steps) ? input.steps : []).map(s => String(s).trim().slice(0, 400)).filter(Boolean).slice(0, MAX_STEPS);
    const servings = Math.min(24, Math.max(1, Math.round(Number(input.servings) || 1)));
    const minutes = input.minutes == null ? null : Math.min(1440, Math.max(1, Math.round(Number(input.minutes) || 0))) || null;
    const tags = (Array.isArray(input.tags) ? input.tags : []).map(t => String(t).toLowerCase().trim().slice(0, 24)).filter(Boolean).slice(0, 6);
    const emoji = String(input.emoji ?? "🍽️").slice(0, 4) || "🍽️";
    const description = input.description ? String(input.description).trim().slice(0, 300) || null : null;
    if (input.photo && (!PHOTO_RE.test(input.photo) || input.photo.length > MAX_PHOTO_CHARS)) throw new MealError("That photo couldn't be used. Try a smaller image.");
    return { title, description, emoji, minutes, servings, tags, ingredients, steps, macros: perServing(ingredients, servings) };
  }

  async function createRecipe(userId: number, input: RecipeInput): Promise<number> {
    await ensure();
    const c = cleanRecipe(input);
    const count = await one(sql`SELECT count(*)::int AS n FROM "recipes" WHERE "user_id" = ${userId} AND "created_at" > now() - interval '1 day'`);
    if (Number(count?.n ?? 0) >= 50) throw new MealError("That's a lot of recipes today. Try again tomorrow.", 429);
    const key = input.photo ? randomBytes(12).toString("hex") : null;
    const source = input.source === "ai" ? "ai" : input.source === "import" ? "import" : "user";
    if (input.shared && source !== "user") throw new MealError("Only recipes you wrote yourself can be shared.");
    const shared = !!input.shared;
    const r = await one(sql`INSERT INTO "recipes" ("user_id", "title", "description", "emoji", "minutes", "servings", "tags", "ingredients", "steps",
        "calories", "protein_g", "carbs_g", "fat_g", "source", "shared", "shared_at", "photo_key", "photo")
      VALUES (${userId}, ${c.title}, ${c.description}, ${c.emoji}, ${c.minutes}, ${c.servings}, ${JSON.stringify(c.tags)}::jsonb,
        ${JSON.stringify(c.ingredients)}::jsonb, ${JSON.stringify(c.steps)}::jsonb,
        ${c.macros.calories}, ${c.macros.proteinG}, ${c.macros.carbsG}, ${c.macros.fatG},
        ${source}, ${shared}, ${shared ? sql`now()` : null}, ${key}, ${input.photo ?? null})
      RETURNING "id"`);
    return Number(r.id);
  }

  async function updateRecipe(userId: number, id: number, input: Partial<RecipeInput>): Promise<void> {
    await ensure();
    const cur = await one(sql`SELECT * FROM "recipes" WHERE "id" = ${id} AND "user_id" = ${userId} AND "deleted_at" IS NULL`);
    if (!cur) throw new MealError("Not found", 404);
    const c = cleanRecipe({
      title: input.title ?? cur.title, description: input.description !== undefined ? input.description : cur.description,
      emoji: input.emoji ?? cur.emoji, minutes: input.minutes !== undefined ? input.minutes : cur.minutes,
      servings: input.servings ?? cur.servings, tags: input.tags ?? cur.tags,
      ingredients: input.ingredients ?? cur.ingredients, steps: input.steps ?? cur.steps, photo: input.photo,
    });
    if (input.shared && cur.source !== "user") throw new MealError("Only recipes you wrote yourself can be shared.");
    const shared = input.shared === undefined ? !!cur.shared : !!input.shared;
    const photo = input.photo === undefined ? sql`"photo"` : sql`${input.photo}`;
    const key = input.photo === undefined ? sql`"photo_key"` : sql`${input.photo ? randomBytes(12).toString("hex") : null}`;
    await db.execute(sql`UPDATE "recipes" SET "title" = ${c.title}, "description" = ${c.description}, "emoji" = ${c.emoji}, "minutes" = ${c.minutes},
      "servings" = ${c.servings}, "tags" = ${JSON.stringify(c.tags)}::jsonb, "ingredients" = ${JSON.stringify(c.ingredients)}::jsonb,
      "steps" = ${JSON.stringify(c.steps)}::jsonb, "calories" = ${c.macros.calories}, "protein_g" = ${c.macros.proteinG},
      "carbs_g" = ${c.macros.carbsG}, "fat_g" = ${c.macros.fatG}, "shared" = ${shared},
      "shared_at" = CASE WHEN ${shared} AND NOT "shared" THEN now() WHEN ${shared} THEN "shared_at" ELSE NULL END,
      "photo" = ${photo}, "photo_key" = ${key}
      WHERE "id" = ${id} AND "user_id" = ${userId}`);
  }

  /** Taken off your list and the community; stays in any plan that already has it. */
  async function deleteRecipe(userId: number, id: number): Promise<void> {
    await ensure();
    const r = await one(sql`UPDATE "recipes" SET "deleted_at" = now(), "shared" = false WHERE "id" = ${id} AND "user_id" = ${userId} AND "deleted_at" IS NULL RETURNING "id"`);
    if (!r) throw new MealError("Not found", 404);
    await db.execute(sql`DELETE FROM "recipe_saves" WHERE "recipe_id" = ${id}`);
  }

  async function recipe(viewerId: number, id: number): Promise<Recipe | null> {
    await ensure();
    const r = await one(sql`SELECT ${cardCols}, r."description", r."ingredients", r."steps" FROM "recipes" r JOIN "users" u ON u."id" = r."user_id"
      WHERE r."id" = ${id} AND ${canSee(viewerId)}`);
    if (!r) return null;
    const saved = await savedSet(viewerId, [id]);
    return { ...toCard(r, viewerId, saved), description: r.description ?? null, ingredients: r.ingredients ?? [], steps: r.steps ?? [] };
  }

  async function recipes(viewerId: number, o: { scope: "mine" | "saved" | "community"; q?: string; tag?: string; sort?: "new" | "popular"; before?: number; limit?: number }): Promise<RecipeCard[]> {
    await ensure();
    const limit = Math.min(60, Math.max(1, o.limit ?? 30));
    const conds: SQL[] = [];
    if (o.scope === "mine") conds.push(sql`r."user_id" = ${viewerId} AND r."deleted_at" IS NULL`);
    else if (o.scope === "saved") conds.push(sql`EXISTS (SELECT 1 FROM "recipe_saves" s WHERE s."recipe_id" = r."id" AND s."user_id" = ${viewerId}) AND (r."user_id" = ${viewerId} OR ${openTo(viewerId)})`);
    else conds.push(openTo(viewerId));
    const q = o.q?.trim().slice(0, 60);
    if (q) conds.push(sql`(r."title" ILIKE ${"%" + q.replace(/[%_\\]/g, m => "\\" + m) + "%"} OR r."tags" @> ${JSON.stringify([q.toLowerCase()])}::jsonb)`);
    if (o.tag === "quick") conds.push(sql`r."minutes" <= 20`);
    else if (o.tag === "high protein") conds.push(sql`r."protein_g" >= 30`);
    else if (o.tag) conds.push(sql`r."tags" @> ${JSON.stringify([o.tag.toLowerCase().slice(0, 24)])}::jsonb`);
    if (o.before) conds.push(sql`r."id" < ${o.before}`);
    const order = o.scope === "community" && o.sort === "popular" ? sql`"saves" DESC, r."id" DESC` : sql`r."id" DESC`;
    const r = await db.execute(sql`SELECT ${cardCols} FROM "recipes" r JOIN "users" u ON u."id" = r."user_id"
      WHERE ${sql.join(conds, sql` AND `)} ORDER BY ${order} LIMIT ${limit}`);
    const rows = rowsOf(r);
    const saved = await savedSet(viewerId, rows.map(x => Number(x.id)));
    return rows.map(x => toCard(x, viewerId, saved));
  }

  async function setSaved(viewerId: number, id: number, on: boolean): Promise<void> {
    await ensure();
    if (!on) { await db.execute(sql`DELETE FROM "recipe_saves" WHERE "user_id" = ${viewerId} AND "recipe_id" = ${id}`); return; }
    const ok = await one(sql`SELECT 1 AS ok FROM "recipes" r WHERE r."id" = ${id} AND ((r."user_id" = ${viewerId} AND r."deleted_at" IS NULL) OR ${openTo(viewerId)})`);
    if (!ok) throw new MealError("Not found", 404);
    await db.execute(sql`INSERT INTO "recipe_saves" ("user_id", "recipe_id") VALUES (${viewerId}, ${id}) ON CONFLICT DO NOTHING`);
  }

  async function report(viewerId: number, id: number, reason: string): Promise<void> {
    await ensure();
    const ok = await one(sql`SELECT 1 AS ok FROM "recipes" r WHERE r."id" = ${id} AND r."user_id" <> ${viewerId} AND ${openTo(viewerId)}`);
    if (!ok) throw new MealError("Not found", 404);
    await db.execute(sql`INSERT INTO "recipe_reports" ("recipe_id", "reporter_id", "reason") VALUES (${id}, ${viewerId}, ${reason.slice(0, 40)}) ON CONFLICT DO NOTHING`);
    await db.execute(sql`UPDATE "recipes" SET "hidden_at" = now() WHERE "id" = ${id} AND "hidden_at" IS NULL
      AND (SELECT count(*) FROM "recipe_reports" WHERE "recipe_id" = ${id}) >= ${RECIPE_REPORT_HIDE_AT}`);
    await db.execute(sql`DELETE FROM "recipe_saves" WHERE "user_id" = ${viewerId} AND "recipe_id" = ${id}`);
  }

  async function photo(id: number, key: string): Promise<string | null> {
    await ensure();
    const r = await one(sql`SELECT "photo" FROM "recipes" WHERE "id" = ${id} AND "photo_key" = ${key}`);
    return r?.photo ?? null;
  }

  // ── Plan ─────────────────────────────────────────────────────────────────
  async function addToPlan(userId: number, e: { day: string; slot: Slot; recipeId: number; servings?: number }): Promise<void> {
    await ensure();
    if (!DAY_RE.test(e.day)) throw new MealError("Pick a day.");
    if (!SLOTS.includes(e.slot)) throw new MealError("Pick a meal.");
    const ok = await one(sql`SELECT 1 AS ok FROM "recipes" r WHERE r."id" = ${e.recipeId} AND ${canSee(userId)}`);
    if (!ok) throw new MealError("Recipe not found", 404);
    const n = await one(sql`SELECT count(*)::int AS n FROM "meal_plan" WHERE "user_id" = ${userId} AND "day" = ${e.day}`);
    if (Number(n?.n ?? 0) >= 12) throw new MealError("That day is full (12 items).");
    const servings = Math.min(10, Math.max(0.25, Number(e.servings) || 1));
    await db.execute(sql`INSERT INTO "meal_plan" ("user_id", "day", "slot", "recipe_id", "servings") VALUES (${userId}, ${e.day}, ${e.slot}, ${e.recipeId}, ${servings})`);
  }

  async function updatePlan(userId: number, id: number, p: { servings?: number; day?: string; slot?: Slot }): Promise<void> {
    await ensure();
    if (p.day !== undefined && !DAY_RE.test(p.day)) throw new MealError("Pick a day.");
    if (p.slot !== undefined && !SLOTS.includes(p.slot)) throw new MealError("Pick a meal.");
    const servings = p.servings === undefined ? null : Math.min(10, Math.max(0.25, Number(p.servings) || 1));
    const r = await one(sql`UPDATE "meal_plan" SET "servings" = COALESCE(${servings}, "servings"), "day" = COALESCE(${p.day ?? null}::date, "day"),
      "slot" = COALESCE(${p.slot ?? null}, "slot") WHERE "id" = ${id} AND "user_id" = ${userId} RETURNING "id"`);
    if (!r) throw new MealError("Not found", 404);
  }

  async function removeFromPlan(userId: number, id: number): Promise<void> {
    await ensure();
    await db.execute(sql`DELETE FROM "meal_plan" WHERE "id" = ${id} AND "user_id" = ${userId}`);
  }

  /** The plan entry with what to log; marks it logged. Null if missing or already logged. */
  async function takeForLog(userId: number, id: number): Promise<(PlanEntry & { recipeTitle: string }) | null> {
    await ensure();
    const r = await one(sql`UPDATE "meal_plan" SET "logged_at" = now() WHERE "id" = ${id} AND "user_id" = ${userId} AND "logged_at" IS NULL RETURNING "id"`);
    if (!r) return null;
    const e = (await entries(userId, sql`m."id" = ${id}`))[0];
    return e ? { ...e, recipeTitle: e.title } : null;
  }

  async function unmarkLogged(userId: number, id: number): Promise<void> {
    await db.execute(sql`UPDATE "meal_plan" SET "logged_at" = NULL WHERE "id" = ${id} AND "user_id" = ${userId}`);
  }

  async function entries(userId: number, where: SQL): Promise<PlanEntry[]> {
    const r = await db.execute(sql`SELECT m."id", m."day", m."slot", m."servings", m."logged_at", r."id" AS "recipe_id", r."title", r."emoji", r."photo_key",
        r."calories", r."protein_g", r."carbs_g", r."fat_g"
      FROM "meal_plan" m JOIN "recipes" r ON r."id" = m."recipe_id"
      WHERE m."user_id" = ${userId} AND ${where} ORDER BY m."day", m."id"`);
    return rowsOf(r).map((x): PlanEntry => {
      const s = Number(x.servings);
      return {
        id: Number(x.id), day: ymd(x.day)!, slot: x.slot, servings: s, recipeId: Number(x.recipe_id), title: x.title, emoji: x.emoji,
        photoUrl: photoUrl(Number(x.recipe_id), x.photo_key), loggedAt: x.logged_at ? new Date(x.logged_at).toISOString() : null,
        ...addMacros(ZERO, { calories: Number(x.calories), proteinG: Number(x.protein_g), carbsG: Number(x.carbs_g), fatG: Number(x.fat_g) }, s),
      };
    });
  }

  async function week(userId: number, start: string, target: Macros | null, tdee: number | null): Promise<WeekPlan> {
    await ensure();
    if (!DAY_RE.test(start)) throw new MealError("Bad date");
    const end = addDays(start, 6);
    const list = await entries(userId, sql`m."day" BETWEEN ${start}::date AND ${end}::date`);
    const days: PlanDay[] = Array.from({ length: 7 }, (_, i) => {
      const day = addDays(start, i);
      const es = list.filter(e => e.day === day);
      return { day, entries: es, ...es.reduce((s, e) => addMacros(s, e), ZERO) };
    });
    return { start, days, target, tdee, projectedLb: projectLb(days, tdee), plannedDays: days.filter(d => d.calories > 0).length, projectedDays: projectionDays(days, tdee).length };
  }

  // ── Shopping list ────────────────────────────────────────────────────────
  const SHOPPING_MAX = 200;
  const toShopping = (r: any): ShoppingItem => ({
    id: Number(r.id), name: r.name, qty: r.qty ?? null, category: r.category, store: r.store ?? null,
    checked: !!r.checked, priceCents: r.price_cents == null ? null : Number(r.price_cents),
  });
  const cleanShopping = (p: Partial<ShoppingItem>) => {
    const name = String(p.name ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
    if (!name) throw new MealError("Give the item a name.");
    const cents = Math.round(Number(p.priceCents));
    return {
      name,
      qty: String(p.qty ?? "").trim().slice(0, 30) || null,
      category: PANTRY_CATEGORIES.some(c => c.key === p.category) ? p.category! : aisleOf(name),
      store: String(p.store ?? "").trim().slice(0, 30) || null,
      priceCents: cents > 0 && cents < 1_000_000 ? cents : null,
    };
  };

  async function shopping(userId: number): Promise<ShoppingItem[]> {
    await ensure();
    const rows = rowsOf(await db.execute(sql`SELECT * FROM "shopping_items" WHERE "user_id" = ${userId} ORDER BY "checked", "id"`));
    return rows.map(toShopping).sort((a, b) => Number(a.checked) - Number(b.checked) || AISLE_ORDER.indexOf(a.category) - AISLE_ORDER.indexOf(b.category) || a.id - b.id);
  }

  /** Adds items; one that's already unchecked on the list (same name and store) is left as it is. */
  async function addShopping(userId: number, items: Partial<ShoppingItem>[]): Promise<ShoppingItem[]> {
    await ensure();
    const have = await shopping(userId);
    const key = (n: string, s: string | null) => `${n.toLowerCase()}|${(s ?? "").toLowerCase()}`;
    const seen = new Set(have.filter(i => !i.checked).map(i => key(i.name, i.store)));
    const add = [];
    for (const c of items.slice(0, 100).map(cleanShopping)) {
      const k = key(c.name, c.store);
      if (seen.has(k)) continue;
      seen.add(k); add.push(c);
    }
    if (have.length + add.length > SHOPPING_MAX) throw new MealError(`Your list is full (${SHOPPING_MAX} items). Clear some bought items first.`);
    for (const c of add) {
      await db.execute(sql`INSERT INTO "shopping_items" ("user_id", "name", "qty", "category", "store", "price_cents")
        VALUES (${userId}, ${c.name}, ${c.qty}, ${c.category}, ${c.store}, ${c.priceCents})`);
    }
    return shopping(userId);
  }

  async function updateShopping(userId: number, id: number, p: Partial<ShoppingItem>): Promise<ShoppingItem> {
    await ensure();
    const cur = await one(sql`SELECT * FROM "shopping_items" WHERE "id" = ${id} AND "user_id" = ${userId}`);
    if (!cur) throw new MealError("Not found", 404);
    const c = cleanShopping({ ...toShopping(cur), ...p });
    const checked = typeof p.checked === "boolean" ? p.checked : !!cur.checked;
    const r = await one(sql`UPDATE "shopping_items" SET "name" = ${c.name}, "qty" = ${c.qty}, "category" = ${c.category}, "store" = ${c.store},
      "price_cents" = ${c.priceCents}, "checked" = ${checked} WHERE "id" = ${id} AND "user_id" = ${userId} RETURNING *`);
    return toShopping(r);
  }

  async function removeShopping(userId: number, ids: number[]): Promise<void> {
    await ensure();
    const clean = ids.filter(i => Number.isInteger(i) && i > 0).slice(0, SHOPPING_MAX);
    if (!clean.length) return;
    await db.execute(sql`DELETE FROM "shopping_items" WHERE "user_id" = ${userId} AND "id" IN (${sql.join(clean.map(i => sql`${i}`), sql`, `)})`);
  }

  /** Puts what the planned meals need (beyond the pantry) on the list. Meals already eaten are skipped. */
  async function shoppingFromPlan(userId: number, from: string, to: string): Promise<{ added: number; items: ShoppingItem[] }> {
    await ensure();
    if (!DAY_RE.test(from) || !DAY_RE.test(to)) throw new MealError("Pick a valid date range.");
    const rows = rowsOf(await db.execute(sql`SELECT m."servings" AS planned, r."servings" AS recipe_servings, r."ingredients"
      FROM "meal_plan" m JOIN "recipes" r ON r."id" = m."recipe_id"
      WHERE m."user_id" = ${userId} AND m."day" >= ${from}::date AND m."day" <= ${to}::date AND m."logged_at" IS NULL`));
    const names = (await pantry(userId)).map(i => i.name);
    const needs = needsFromPlan(rows.map(r => ({ servingsPlanned: Number(r.planned), recipeServings: Number(r.recipe_servings), ingredients: r.ingredients ?? [] })), names);
    const before = (await shopping(userId)).length;
    const items = await addShopping(userId, needs);
    return { added: items.length - before, items };
  }

  /** Moves ticked items into the pantry and takes them off the list. */
  async function boughtToPantry(userId: number): Promise<{ moved: number; items: ShoppingItem[] }> {
    await ensure();
    const bought = (await shopping(userId)).filter(i => i.checked);
    for (let n = 0; n < bought.length; n += 50) {
      await addPantry(userId, bought.slice(n, n + 50).map(i => ({ name: i.name, category: i.category, qty: i.qty })));
    }
    await removeShopping(userId, bought.map(i => i.id));
    return { moved: bought.length, items: await shopping(userId) };
  }

  return {
    ensure, prefs, setPrefs, pantry, addPantry, updatePantry, removePantry,
    shopping, addShopping, updateShopping, removeShopping, shoppingFromPlan, boughtToPantry,
    createRecipe, updateRecipe, deleteRecipe, recipe, recipes, setSaved, report, photo,
    addToPlan, updatePlan, removeFromPlan, takeForLog, unmarkLogged, week,
  };
}
export type MealOps = ReturnType<typeof mealOps>;
