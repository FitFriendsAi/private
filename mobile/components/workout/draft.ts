/**
 * Unfinished workouts. Sets only reach the server on Finish, so until then they are
 * kept in the browser, which lets Home offer Resume and survives a page reload.
 */
import { isLogged, type ActiveEx } from "./model";

export interface Draft {
  workoutId: string;
  templateId?: string;
  exercises: ActiveEx[];
  targetReps: Record<number, string>;
  restDefault: number;
  elapsed: number;   // seconds on the workout timer
  savedAt: number;   // ms
}

const KEY = "balunce_drafts";
const KEEP_MS = 24 * 60 * 60 * 1000;

/** Newest first; anything older than a day is dropped. */
export function loadDrafts(): Draft[] {
  try {
    if (typeof localStorage === "undefined") return [];
    const all: Draft[] = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return all.filter(d => Date.now() - d.savedAt < KEEP_MS).sort((a, b) => b.savedAt - a.savedAt);
  } catch {
    return [];
  }
}

function write(drafts: Draft[]) {
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(KEY, JSON.stringify(drafts));
  } catch {
    // Storage full or blocked: the workout still works, it just can't be resumed
  }
}

export function removeDraft(workoutId: string) {
  write(loadDrafts().filter(d => d.workoutId !== workoutId));
}

/** Kept only once something is ticked or typed, so an accidental Start leaves nothing behind. */
export function saveDraft(draft: Omit<Draft, "savedAt">) {
  if (!draft.exercises.some(a => a.sets.some(isLogged))) return removeDraft(draft.workoutId);
  write([{ ...draft, savedAt: Date.now() }, ...loadDrafts().filter(d => d.workoutId !== draft.workoutId)]);
}

/** Timer value on return. Short breaks count; after half an hour away the gap is left out. */
export function resumedElapsed(draft: Draft): number {
  const away = Math.round((Date.now() - draft.savedAt) / 1000);
  return draft.elapsed + (away < 30 * 60 ? away : 0);
}
