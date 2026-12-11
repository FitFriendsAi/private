/**
 * Send a shopping list to Instacart, which returns a page where the shopper
 * picks a store, adds the matching products to a cart and checks out.
 * Reference: Instacart Developer Platform, POST /idp/v1/products/products_link.
 *
 * Only the item names and amounts are sent, never anything about the person.
 * Needs INSTACART_API_KEY; without it the feature is simply off.
 */
import { createHash } from "crypto";

export class InstacartError extends Error {
  constructor(message: string, public status = 502) { super(message); }
}

export interface ListItem { name: string; qty: string | null }
interface LineItem { name: string; display_text: string; line_item_measurements: { quantity: number; unit: string }[] }

// Units Instacart accepts (its "Units of measurement" page); anything else would break quantity matching.
const UNITS: Record<string, string> = {
  g: "gram", gs: "gram", gram: "gram", grams: "gram",
  kg: "kilogram", kgs: "kilogram", kilogram: "kilogram", kilograms: "kilogram",
  lb: "pound", lbs: "pound", pound: "pound", pounds: "pound",
  oz: "ounce", ounce: "ounce", ounces: "ounce",
  ml: "milliliter", mls: "milliliter", milliliter: "milliliter", milliliters: "milliliter",
  l: "liter", liter: "liter", liters: "liter", litre: "liter", litres: "liter",
  c: "cup", cup: "cup", cups: "cup",
  tbsp: "tablespoon", tbs: "tablespoon", tb: "tablespoon", tablespoon: "tablespoon", tablespoons: "tablespoon",
  tsp: "teaspoon", ts: "teaspoon", teaspoon: "teaspoon", teaspoons: "teaspoon",
  gal: "gallon", gals: "gallon", gallon: "gallon", gallons: "gallon",
  pt: "pint", pts: "pint", pint: "pint", pints: "pint",
  qt: "quart", qts: "quart", quart: "quart", quarts: "quart",
  package: "package", packages: "package", pack: "package", packs: "package",
  can: "can", cans: "can", bunch: "bunch", bunches: "bunch", head: "head", heads: "head",
};

/** "550 g" → 550 gram, "2" → 2 each, "1 bag" → 1 each, "1/2 cup" → 0.5 cup, no amount → 1 each. */
export function parseAmount(qty: string | null): { quantity: number; unit: string } {
  const m = String(qty ?? "").trim().toLowerCase().match(/^(\d+\s*\/\s*\d+|\d+(?:\.\d+)?)\s*([a-z.]*)/);
  if (!m) return { quantity: 1, unit: "each" };
  let n: number;
  if (m[1].includes("/")) { const [a, b] = m[1].split("/").map(x => Number(x.trim())); n = b ? a / b : 1; }
  else n = Number(m[1]);
  if (!(n > 0) || n > 10_000) n = 1;
  return { quantity: Math.round(n * 100) / 100, unit: UNITS[m[2].replace(/\./g, "")] ?? "each" };
}

export function toLineItems(items: ListItem[]): LineItem[] {
  const seen = new Set<string>();
  const out: LineItem[] = [];
  for (const i of items.slice(0, 100)) {
    const name = String(i.name ?? "").trim().slice(0, 80);
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push({ name, display_text: name, line_item_measurements: [parseAmount(i.qty)] });
  }
  return out;
}

const cache = new Map<string, { url: string; at: number }>();
const CACHE_MS = 6 * 60 * 60_000;

/** Returns the Instacart page URL for this list. Reuses the last URL while the list is unchanged. */
export async function createInstacartList(items: ListItem[], opts: {
  apiKey?: string; baseUrl?: string; fetchFn?: typeof fetch; now?: () => number;
} = {}): Promise<string> {
  const apiKey = opts.apiKey ?? process.env.INSTACART_API_KEY;
  if (!apiKey) throw new InstacartError("Instacart isn't set up yet.", 503);
  const line_items = toLineItems(items);
  if (!line_items.length) throw new InstacartError("There's nothing on your list to send.", 400);

  const now = opts.now ?? Date.now;
  const key = createHash("sha256").update(JSON.stringify(line_items)).digest("hex");
  const hit = cache.get(key);
  if (hit && now() - hit.at < CACHE_MS) return hit.url;

  const base = (opts.baseUrl ?? process.env.INSTACART_API_BASE ?? "https://connect.instacart.com").replace(/\/$/, "");
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15_000);
  try {
    const res = await (opts.fetchFn ?? fetch)(`${base}/idp/v1/products/products_link`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ title: "My Balunce shopping list", link_type: "shopping_list", expires_in: 30, line_items }),
      signal: ctl.signal,
    });
    if (!res.ok) {
      console.error("Instacart refused the list:", res.status, (await res.text().catch(() => "")).slice(0, 300));
      throw new InstacartError("Instacart couldn't create the list. Please try again.");
    }
    const url = (await res.json().catch(() => null))?.products_link_url;
    if (typeof url !== "string" || !/^https:\/\//i.test(url)) throw new InstacartError("Instacart gave an unexpected answer. Please try again.");
    if (cache.size > 500) cache.clear();
    cache.set(key, { url, at: now() });
    return url;
  } catch (err: any) {
    if (err instanceof InstacartError) throw err;
    console.error("Instacart request failed:", err?.message);
    throw new InstacartError(err?.name === "AbortError" ? "Instacart took too long. Please try again." : "Couldn't reach Instacart. Please try again.");
  } finally {
    clearTimeout(timer);
  }
}

export const instacartConfigured = () => !!process.env.INSTACART_API_KEY;
