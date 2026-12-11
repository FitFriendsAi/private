/**
 * Tests for the equipment-aware Hevy name matcher.
 * Run: npx tsx shared/exercise-match.test.ts
 */
import assert from "node:assert/strict";
import { SEED_EXERCISES } from "../server/services/exercises-seed.js";
import { createExerciseMatcher, parseExerciseName, type MatchCandidate } from "./exercise-match.js";

let failures = 0;
let passes = 0;
function test(label: string, fn: () => void) {
  try { fn(); passes++; }
  catch (err: any) { failures++; console.error(`FAIL ${label}\n  ${err?.message ?? err}`); }
}

type Ex = MatchCandidate & { id: number };
let nextId = 1;
const ex = (name: string, equipment: string | null): Ex => ({ id: nextId++, name, equipment });

// The real catalog, plus the legacy plain names some databases carry.
const catalog: Ex[] = [
  ...SEED_EXERCISES.map(e => ex(e.name, e.equipment ?? null)),
  ex("Bench Press", "barbell"),
  ex("Incline Bench Press", "barbell"),
];

function expectMatch(cands: Ex[], hevy: string, want: string | undefined) {
  test(`${hevy} → ${want ?? "(new exercise)"}`, () => {
    const got = createExerciseMatcher(cands).match(hevy);
    assert.equal(got?.name, want);
  });
}

// ── Parsing ─────────────────────────────────────────────────────────────────
test("parse: trailing equipment", () => {
  assert.deepEqual(parseExerciseName("Bench Press (Dumbbell)"), { equipment: "dumbbell", qualifiers: [], base: "bench press" });
});
test("parse: incline + leading equipment", () => {
  assert.deepEqual(parseExerciseName("Incline Dumbbell Bench Press"), { equipment: "dumbbell", qualifiers: ["incline"], base: "bench press" });
});
test("parse: smith machine beats machine", () => {
  assert.equal(parseExerciseName("Bench Press (Smith Machine)").equipment, "smith");
});
test("parse: dashed close-grip suffix", () => {
  assert.deepEqual(parseExerciseName("Bench Press - Close Grip (Barbell)"), { equipment: "barbell", qualifiers: ["close-grip"], base: "bench press" });
});
test("parse: non-equipment parenthetical stays in base", () => {
  assert.equal(parseExerciseName("Cable Crossover (High to Low)").base, "crossover high to low");
});

// ── Bench ───────────────────────────────────────────────────────────────────
expectMatch(catalog, "Bench Press (Barbell)", "Barbell Bench Press");
expectMatch(catalog, "Bench Press (Dumbbell)", "Dumbbell Bench Press");
expectMatch(catalog, "Bench Press (Smith Machine)", "Bench Press (Smith Machine)");
expectMatch(catalog, "Bench Press", "Bench Press");
expectMatch(catalog, "Bench Press - Close Grip (Barbell)", "Close-Grip Bench Press");
expectMatch(catalog, "Decline Bench Press (Barbell)", "Decline Barbell Bench Press");
expectMatch(catalog, "Decline Bench Press (Dumbbell)", "Decline Dumbbell Bench Press");

// ── Incline ─────────────────────────────────────────────────────────────────
expectMatch(catalog, "Incline Bench Press (Dumbbell)", "Incline Dumbbell Bench Press");
expectMatch(catalog, "Incline Bench Press (Barbell)", "Incline Barbell Bench Press");
expectMatch(catalog, "Incline Bench Press (Smith Machine)", "Incline Bench Press (Smith Machine)");

// ── Shoulder press ──────────────────────────────────────────────────────────
expectMatch(catalog, "Shoulder Press (Dumbbell)", "Dumbbell Shoulder Press");
expectMatch(catalog, "Shoulder Press (Machine)", "Machine Shoulder Press");
expectMatch(catalog, "Shoulder Press (Smith Machine)", "Shoulder Press (Smith Machine)");
expectMatch(catalog, "Overhead Press (Barbell)", "Overhead Press");
expectMatch(catalog, "Overhead Press (Dumbbell)", undefined); // not the barbell OHP

// ── Rows ────────────────────────────────────────────────────────────────────
expectMatch(catalog, "Bent Over Row (Barbell)", "Barbell Row");
expectMatch(catalog, "Dumbbell Row", "Dumbbell Row");
expectMatch(catalog, "Bent Over Row (Dumbbell)", "Dumbbell Row");
expectMatch(catalog, "Seated Cable Row - V Grip (Cable)", "Seated Cable Row");
expectMatch(catalog, "Bent Over Row (Smith Machine)", "Bent-Over Row (Smith Machine)");
expectMatch(catalog, "Lat Pulldown (Cable)", "Lat Pulldown");

// ── Curls ───────────────────────────────────────────────────────────────────
expectMatch(catalog, "Bicep Curl (Barbell)", "Barbell Curl");
expectMatch(catalog, "Bicep Curl (Dumbbell)", "Dumbbell Curl");
expectMatch(catalog, "Bicep Curl (Cable)", "Cable Curl");
expectMatch(catalog, "Hammer Curl (Dumbbell)", "Hammer Curl");
expectMatch(catalog, "Hammer Curl (Cable)", "Cable Hammer Curl");
expectMatch(catalog, "EZ Bar Biceps Curl", "EZ-Bar Curl");
expectMatch(catalog, "Incline Dumbbell Curl", "Incline Dumbbell Curl");

// ── Other common Hevy names ─────────────────────────────────────────────────
expectMatch(catalog, "Lateral Raise (Dumbbell)", "Lateral Raise");
expectMatch(catalog, "Lateral Raise (Cable)", "Cable Lateral Raise");
expectMatch(catalog, "Squat (Barbell)", "Barbell Squat");
expectMatch(catalog, "Squat (Smith Machine)", "Squat (Smith Machine)");
expectMatch(catalog, "Deadlift (Barbell)", "Barbell Deadlift");
expectMatch(catalog, "Romanian Deadlift (Barbell)", "Romanian Deadlift");
expectMatch(catalog, "Romanian Deadlift (Dumbbell)", undefined);
expectMatch(catalog, "Leg Press (Machine)", "Leg Press");
expectMatch(catalog, "Triceps Pushdown", "Tricep Pushdown");
expectMatch(catalog, "Pull Up", "Pull-Up");
expectMatch(catalog, "Chest Fly (Dumbbell)", "Dumbbell Fly");
expectMatch(catalog, "Reverse Fly (Dumbbell)", "Reverse Fly (Dumbbell)");

// ── "Flat" is the default angle; incline never lands on flat ────────────────
expectMatch(catalog, "Flat Bench Press (Dumbbell)", "Dumbbell Bench Press");
expectMatch(catalog, "Flat Chest Press (Machine)", "Machine Chest Press");
expectMatch(catalog, "Incline Chest Press (Machine)", undefined);
{
  const small: Ex[] = [ex("Flat Chest Press (Machine)", "other"), ex("Incline Chest Press (Machine)", "other")];
  expectMatch(small, "Flat Chest Press (Machine)", "Flat Chest Press (Machine)");
  expectMatch(small, "Chest Press (Machine)", "Flat Chest Press (Machine)");
  expectMatch(small, "Incline Chest Press (Machine)", "Incline Chest Press (Machine)");
}

// ── Never cross equipment or qualifiers ─────────────────────────────────────
{
  const small: Ex[] = [
    ex("Bench Press", "barbell"),
    ex("Incline Bench Press", "barbell"),
  ];
  expectMatch(small, "Bench Press (Dumbbell)", undefined);
  expectMatch(small, "Incline Bench Press (Dumbbell)", undefined);
  expectMatch(small, "Bench Press (Barbell)", "Bench Press");
  expectMatch(small, "Incline Bench Press (Barbell)", "Incline Bench Press");
  expectMatch(small, "Decline Bench Press (Barbell)", undefined);
  expectMatch(small, "Bench Press - Close Grip (Barbell)", undefined);
}
{
  // The old fuzzy fallback scored "incline bench press" vs "dumbbell bench press" at 0.67.
  const small: Ex[] = [ex("Dumbbell Bench Press", "dumbbell")];
  expectMatch(small, "Incline Bench Press", undefined);
  expectMatch(small, "Incline Bench Press (Dumbbell)", undefined);
  expectMatch(small, "Bench Press (Barbell)", undefined);
  expectMatch(small, "Bench Press", undefined);
}
{
  // Custom exercises left by an earlier import have equipment "other".
  const small: Ex[] = [ex("Bench Press (Dumbbell)", "other"), ex("Bench Press", "other")];
  expectMatch(small, "Bench Press (Dumbbell)", "Bench Press (Dumbbell)");
  expectMatch(small, "Bench Press (Barbell)", "Bench Press");
  expectMatch(small, "Dumbbell Bench Press", "Bench Press (Dumbbell)");
}
{
  const small: Ex[] = [ex("Bicep Curl (Barbell)", "other")];
  expectMatch(small, "Bicep Curl (Dumbbell)", undefined);
  expectMatch(small, "Bicep Curl (Cable)", undefined);
}
test("add() makes newly created exercises matchable", () => {
  const m = createExerciseMatcher<Ex>([ex("Bench Press", "barbell")]);
  assert.equal(m.match("Bench Press (Dumbbell)"), undefined);
  m.add(ex("Bench Press (Dumbbell)", "other"));
  assert.equal(m.match("Bench Press (Dumbbell)")?.name, "Bench Press (Dumbbell)");
});

// No two different equipment variants from the seed should collapse onto one exercise.
test("every seed exercise matches itself", () => {
  const m = createExerciseMatcher(catalog);
  for (const c of catalog) assert.equal(m.match(c.name)?.id, c.id, c.name);
});

console.log(`${passes} passed, ${failures} failed`);
if (failures) process.exit(1);
