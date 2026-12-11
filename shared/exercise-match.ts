/**
 * Equipment-aware exercise name matching, used by the Hevy CSV import.
 *
 * Hevy names put the equipment in a trailing parenthetical ("Bench Press
 * (Dumbbell)"), while our catalog mixes conventions ("Dumbbell Bench Press",
 * "Incline Dumbbell Bench Press", "Bench Press (Smith Machine)", plain
 * "Lat Pulldown" with the equipment only in the `equipment` column).
 *
 * The rule that matters: lifts that differ only by equipment, or by an
 * incline / decline / close-grip style qualifier, are never merged. A
 * dumbbell bench press must never land on the barbell bench press.
 *
 * Pure module: no server or DB imports, so the client and a tsx test script
 * can use it too.
 */

/** Canonical equipment keys. `null` means "not stated". */
export type Equipment =
  | "barbell" | "dumbbell" | "cable" | "machine" | "smith" | "kettlebell"
  | "band" | "bodyweight" | "ezbar" | "trapbar" | "weighted" | "assisted" | "plate";

/** Equipment phrases, longest first so "smith machine" wins over "machine". */
const EQUIPMENT_PHRASES: [string, Equipment][] = [
  ["smith machine", "smith"],
  ["ez curl bar", "ezbar"],
  ["ez bar", "ezbar"],
  ["ezbar", "ezbar"],
  ["trap bar", "trapbar"],
  ["hex bar", "trapbar"],
  ["resistance band", "band"],
  ["barbell", "barbell"],
  ["dumbbells", "dumbbell"],
  ["dumbbell", "dumbbell"],
  ["cable", "cable"],
  ["machine", "machine"],
  ["smith", "smith"],
  ["kettlebell", "kettlebell"],
  ["band", "band"],
  ["bands", "band"],
  ["bodyweight", "bodyweight"],
  ["weighted", "weighted"],
  ["assisted", "assisted"],
  ["plate", "plate"],
];

/** Values of the `exercises.equipment` column → canonical key (unknowns → null). */
function columnEquipment(v: string | null | undefined): Equipment | null {
  if (!v) return null;
  const k = v.toLowerCase().replace(/[_-]+/g, " ").trim();
  if (k === "smith machine") return "smith";
  if (k === "ez bar") return "ezbar";
  if (k === "trap bar") return "trapbar";
  const hit = EQUIPMENT_PHRASES.find(([p]) => p === k);
  return hit ? hit[1] : null;
}

/** Qualifiers that make a different lift; they must agree for any match. */
const QUALIFIER_PHRASES: [string, string][] = [
  ["close grip", "close-grip"],
  ["narrow grip", "close-grip"],
  ["wide grip", "wide-grip"],
  ["reverse grip", "reverse-grip"],
  ["underhand grip", "reverse-grip"],
  ["single arm", "single-arm"],
  ["one arm", "single-arm"],
  ["single leg", "single-leg"],
  ["one leg", "single-leg"],
  ["incline", "incline"],
  ["decline", "decline"],
];

/** Same movement, different words. Applied to the base after equipment and qualifiers are removed. */
const BASE_SYNONYMS: [RegExp, string][] = [
  [/\bbiceps? curl\b/g, "curl"],
  [/\bbent over row\b/g, "row"],
  [/\bchest fly\b/g, "fly"],
  [/\bflye?s?\b/g, "fly"],
  [/\btriceps\b/g, "tricep"],
  [/\bbiceps\b/g, "bicep"],
  [/\bpullups?\b/g, "pull up"],
  [/\bpull ups\b/g, "pull up"],
  [/\bchinups?\b/g, "chin up"],
  [/\bchin ups\b/g, "chin up"],
  [/\bpushups?\b/g, "push up"],
  [/\bpush ups\b/g, "push up"],
  [/\bdips\b/g, "dip"],
  [/\blunges\b/g, "lunge"],
  [/\bdead lift\b/g, "deadlift"],
  [/\bpull down\b/g, "pulldown"],
  [/\bpush down\b/g, "pushdown"],
];

export interface ParsedExerciseName {
  /** Equipment written in the name itself (parenthetical or a word in the name). */
  equipment: Equipment | null;
  /** Sorted qualifier keys, e.g. ["incline"]. */
  qualifiers: string[];
  /** Normalized base movement, e.g. "bench press". */
  base: string;
}

/** Lowercase, unify dashes/punctuation to spaces, collapse whitespace. */
function clean(s: string): string {
  return s
    .toLowerCase()
    .replace(/[‐-―]/g, "-")
    .replace(/[^a-z0-9()\s-]/g, " ")
    .replace(/-/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function removePhrase(s: string, phrase: string): { s: string; found: boolean } {
  const re = new RegExp(`(^|\\s)${phrase.replace(/ /g, "\\s+")}(?=\\s|$)`);
  if (!re.test(s)) return { s, found: false };
  return { s: s.replace(re, " ").replace(/\s+/g, " ").trim(), found: true };
}

/** Split a name into equipment, qualifiers and the base movement. */
export function parseExerciseName(name: string): ParsedExerciseName {
  let s = clean(name);
  let equipment: Equipment | null = null;

  // Trailing/inner parentheticals: equipment ones are pulled out, others
  // ("(High to Low)") stay as part of the base.
  s = s.replace(/\(([^)]*)\)/g, (_m, inner: string) => {
    const t = inner.trim();
    const hit = EQUIPMENT_PHRASES.find(([p]) => p === t);
    if (hit) {
      if (!equipment) equipment = hit[1];
      return " ";
    }
    return ` ${t} `;
  }).replace(/\s+/g, " ").trim();

  // Equipment words anywhere in the name ("Dumbbell Bench Press", "Seated Cable Row").
  for (const [phrase, key] of EQUIPMENT_PHRASES) {
    const r = removePhrase(s, phrase);
    if (r.found) {
      s = r.s;
      if (!equipment) equipment = key;
    }
  }

  const qualifiers = new Set<string>();
  for (const [phrase, key] of QUALIFIER_PHRASES) {
    let r = removePhrase(s, phrase);
    while (r.found) { qualifiers.add(key); s = r.s; r = removePhrase(s, phrase); }
  }

  // "Flat" is the default bench angle: "Flat Bench Press" is the bench press.
  let base = removePhrase(s, "flat").s;
  for (const [re, to] of BASE_SYNONYMS) base = base.replace(re, to);
  base = base.replace(/\s+/g, " ").trim();

  return { equipment, qualifiers: [...qualifiers].sort(), base };
}

export interface MatchCandidate {
  name: string;
  /** The `exercises.equipment` column, if any. */
  equipment?: string | null;
}

interface Indexed<T> {
  ex: T;
  lower: string;
  parsed: ParsedExerciseName;
  /** Name equipment, else the column's. */
  effectiveEquipment: Equipment | null;
  quals: string;
  words: Set<string>;
}

function wordSet(base: string): Set<string> {
  return new Set(base.split(" ").filter(w => w.length > 2));
}

/**
 * Whether a source lift (from Hevy) may be filed under a candidate exercise.
 * - Same equipment: yes.
 * - Equipment not stated on one side, barbell on the other: yes (barbell is the default).
 * - Source states no equipment and the candidate only has it in its column
 *   (not its name): yes, the column is just a hint.
 * - Anything else: no.
 */
function equipmentCompatible(src: Equipment | null, cand: Indexed<unknown>): boolean {
  const c = cand.effectiveEquipment;
  if (src === c) return true;
  if (src === null && c === "barbell") return true;
  if (c === null && src === "barbell") return true;
  if (src === null && cand.parsed.equipment === null) return true;
  return false;
}

/** Word-overlap fuzzy threshold for the last-resort match. */
export const FUZZY_THRESHOLD = 0.6;

export interface ExerciseMatcher<T extends MatchCandidate> {
  /** The best exercise for a Hevy name, or undefined when a new one should be created. */
  match(name: string): T | undefined;
  /** Register an exercise created mid-import so later lookups find it. */
  add(ex: T): void;
}

/**
 * Build a matcher over the user's visible exercises. Order of attempts:
 *  1. exact name (case-insensitive);
 *  2. same base movement, same qualifiers, same equipment ("Bench Press
 *     (Dumbbell)" → "Dumbbell Bench Press"; "Incline Bench Press (Dumbbell)"
 *     → "Incline Dumbbell Bench Press");
 *  3. same base and qualifiers with compatible equipment (barbell/unstated
 *     lift → plain "Bench Press"; "Lat Pulldown (Cable)" → "Lat Pulldown"
 *     whose column says cable);
 *  4. word overlap ≥ 0.6 on the base, but only among exercises with the
 *     same qualifiers and compatible equipment.
 */
export function createExerciseMatcher<T extends MatchCandidate>(exercises: Iterable<T>): ExerciseMatcher<T> {
  const byLower = new Map<string, Indexed<T>>();
  const all: Indexed<T>[] = [];

  function add(ex: T) {
    const lower = ex.name.toLowerCase().trim();
    const parsed = parseExerciseName(ex.name);
    const item: Indexed<T> = {
      ex, lower, parsed,
      effectiveEquipment: parsed.equipment ?? columnEquipment(ex.equipment),
      quals: parsed.qualifiers.join(","),
      words: wordSet(parsed.base),
    };
    if (!byLower.has(lower)) byLower.set(lower, item);
    all.push(item);
  }
  for (const ex of exercises) add(ex);

  function match(name: string): T | undefined {
    const exact = byLower.get(name.toLowerCase().trim());
    if (exact) return exact.ex;

    const src = parseExerciseName(name);
    const quals = src.qualifiers.join(",");
    const sameShape = all.filter(c => c.quals === quals);

    // 2. Same base, same equipment (explicit equipment named in the candidate preferred).
    const sameBase = sameShape.filter(c => c.parsed.base === src.base);
    const sameEquip = sameBase.filter(c => c.effectiveEquipment === src.equipment);
    const named = sameEquip.find(c => c.parsed.equipment !== null);
    if (named) return named.ex;
    if (sameEquip.length) return sameEquip[0].ex;

    // 3. Same base, compatible equipment.
    const compatible = sameBase.find(c => equipmentCompatible(src.equipment, c));
    if (compatible) return compatible.ex;

    // 4. Fuzzy word overlap, never across equipment or qualifiers.
    const words = wordSet(src.base);
    if (words.size === 0) return undefined;
    let best: Indexed<T> | undefined;
    let bestScore = 0;
    for (const c of sameShape) {
      if (!equipmentCompatible(src.equipment, c)) continue;
      let common = 0;
      for (const w of words) if (c.words.has(w)) common++;
      const denom = Math.max(words.size, c.words.size);
      const score = denom > 0 ? common / denom : 0;
      if (score >= FUZZY_THRESHOLD && score > bestScore) { bestScore = score; best = c; }
    }
    return best?.ex;
  }

  return { match, add };
}
