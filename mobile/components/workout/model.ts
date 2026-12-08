/** Types and pure helpers for the live workout screen. */
import { estimate1RM } from "@shared/training";
import { gramsToLbs } from "@/lib/utils";

export interface Exercise { id: number; name: string; primaryMuscle: string; category: string; equipment?: string; }
export interface Session { date: string; setsData: { reps: number; weightGrams: number }[]; }
/** "prev" is any prefill (last time, routine target, copied set); "user" means typed here. */
export type FieldSource = "prev" | "user" | "empty";
export type SetEntry = { reps: string; weight: string; done: boolean; repsSource: FieldSource; weightSource: FieldSource; };

/** Only ticked or typed sets are saved to history. */
export const isLogged = (s: SetEntry) =>
  s.done || (s.weightSource === "user" && s.weight !== "") || (s.repsSource === "user" && s.reps !== "");
export interface ActiveEx {
  uid: string;
  exercise: Exercise;
  sets: SetEntry[];
  templateExerciseId?: number;
  linkNext?: boolean;   // supersetted with the exercise after it
}

export type SetActions = {
  update: (uid: string, si: number, field: "reps" | "weight", val: string) => void;
  toggle: (uid: string, si: number) => void;
  removeSet: (uid: string, si: number) => void;
};

// ── Supersets ──────────────────────────────────────────────────────
/** Consecutive linked exercises form one block. */
export function blocksOf(list: ActiveEx[]): ActiveEx[][] {
  const out: ActiveEx[][] = [];
  list.forEach((ae, i) => {
    if (i > 0 && list[i - 1].linkNext) out[out.length - 1].push(ae);
    else out.push([ae]);
  });
  return out;
}

export function flatten(blocks: ActiveEx[][]): ActiveEx[] {
  return blocks.flatMap(b => b.map((ae, i) => ({ ...ae, linkNext: i < b.length - 1 })));
}

export function groupName(size: number): string {
  return size === 2 ? "Superset" : size === 3 ? "Tri-set" : "Circuit";
}

const linksKey = (templateId: string) => `balunce_links_${templateId}`;

/** Links are remembered per routine on this device. */
export function loadLinks(templateId?: string): [number, number][] {
  try {
    if (!templateId || typeof localStorage === "undefined") return [];
    return JSON.parse(localStorage.getItem(linksKey(templateId)) ?? "[]");
  } catch {
    return [];
  }
}

export function saveLinks(templateId: string | undefined, list: ActiveEx[]) {
  if (!templateId || typeof localStorage === "undefined") return;
  const pairs = list.flatMap((ae, i) =>
    ae.linkNext && list[i + 1] ? [[ae.exercise.id, list[i + 1].exercise.id]] : []
  );
  localStorage.setItem(linksKey(templateId), JSON.stringify(pairs));
}

// ── History and records ────────────────────────────────────────────
export function lastSession(history?: Session[]): Session | undefined {
  return history?.reduce<Session | undefined>((a, s) => (!a || s.date > a.date ? s : a), undefined);
}

type Lift = { weight: number; reps: number };   // weight in lbs

const heavier = (a: Lift | null, b: Lift) =>
  !a || b.weight > a.weight || (b.weight === a.weight && b.reps > a.reps) ? b : a;

const lifts = (sessions: Session[]): Lift[] =>
  sessions.flatMap(s => s.setsData.map(x => ({ weight: gramsToLbs(x.weightGrams), reps: x.reps })));

export function exerciseStats(history: Session[] | undefined, sets: SetEntry[]) {
  const last = lastSession(history);
  const lastTop = last ? lifts([last]).reduce(heavier, null as Lift | null) : null;
  const lastCount = last && lastTop ? lifts([last]).filter(l => l.weight === lastTop.weight).length : 0;

  const since = new Date();
  since.setDate(since.getDate() - 30);
  const from = since.toLocaleDateString("en-CA");
  const best30 = lifts((history ?? []).filter(s => s.date >= from)).reduce(heavier, null as Lift | null);

  // A record is the best estimated 1-rep max across every earlier session
  let record = Math.max(0, ...lifts(history ?? []).map(l => estimate1RM(l.weight, l.reps)));
  let prIndex: number | null = null;
  let doneTop = 0;
  sets.forEach((s, i) => {
    if (!s.done) return;
    const weight = parseFloat(s.weight) || 0;
    const reps = parseInt(s.reps) || 0;
    if (weight <= 0 || reps <= 0) return;
    doneTop = Math.max(doneTop, weight);
    const e1 = estimate1RM(weight, reps);
    if (history?.length && e1 > record) { record = e1; prIndex = i; }
  });
  const gain = lastTop && doneTop > lastTop.weight ? Math.round((doneTop - lastTop.weight) * 10) / 10 : null;

  return { last, lastTop, lastCount, best30, prIndex: prIndex as number | null, gain };
}
