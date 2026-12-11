/**
 * AI coach: one weekly check-in that produces the whole plan (status, this week's actions,
 * nutrition, hydration, training, goal outlook, suggested changes), and "Ask your coach",
 * which answers a question and may propose changes the user approves before anything is applied.
 *
 * Both use forced tool use so the reply always has the expected shape.
 */
import Anthropic from "@anthropic-ai/sdk";
import { storage } from "../storage.js";
import { getAgeFromBirthDate } from "./goal-engine.js";
import { getUserBreak } from "./comeback.js";
import { gapLabel } from "../../shared/comeback.js";

export const COACH_MODEL = "claude-opus-4-8";

export type CoachPreferences = {
  experience?: "beginner" | "intermediate" | "advanced";
  duration?: 30 | 45 | 60 | 90;
  equipment?: "full_gym" | "dumbbells_cables" | "dumbbells_only" | "bodyweight";
  limitations?: string;
};

export class CoachError extends Error {
  constructor(message: string, public status = 500) { super(message); }
}

const LB = 453.592;

// ── Daily limits (each request is a paid call to the model) ──────────────────
export const COACH_LIMITS = { checkIn: 3, ask: 30 } as const;
const usage = new Map<string, number>();
const today = () => new Date().toISOString().slice(0, 10);

/** Throws if the user has hit today's limit; returns a function that records one use. */
function quota(userId: number, kind: keyof typeof COACH_LIMITS) {
  const key = `${userId}:${kind}:${today()}`;
  const used = usage.get(key) ?? 0;
  if (used >= COACH_LIMITS[kind]) {
    throw new CoachError(kind === "checkIn"
      ? `That's ${COACH_LIMITS.checkIn} check-ins today, the daily limit. Your coach can check in again tomorrow.`
      : `That's ${COACH_LIMITS.ask} questions today, the daily limit. You can ask more tomorrow.`, 429);
  }
  return () => {
    if (usage.size > 10_000) for (const k of usage.keys()) if (!k.endsWith(today())) usage.delete(k);
    usage.set(key, (usage.get(key) ?? 0) + 1);
  };
}
const lbs = (g: number) => g / LB;

function client() {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new CoachError("AI service is not configured. Contact support.");
  return new Anthropic({ apiKey });
}

/** Call Claude and make it answer through one tool; returns the tool's input. */
async function callTool<T>(prompt: string, tool: { name: string; description: string; input_schema: any }, maxTokens: number): Promise<T> {
  try {
    const msg = await client().messages.create({
      model: COACH_MODEL,
      max_tokens: maxTokens,
      tools: [tool],
      tool_choice: { type: "tool", name: tool.name },
      messages: [{ role: "user", content: prompt }],
    } as any);
    const block = (msg.content as any[]).find(b => b.type === "tool_use");
    if (!block) throw new CoachError("The coach returned an unexpected reply. Please try again.");
    if (msg.stop_reason === "max_tokens") throw new CoachError("The coach's reply was cut short. Please try again.");
    return block.input as T;
  } catch (err: any) {
    if (err instanceof CoachError) throw err;
    console.error("Coach AI error:", err?.status, err?.message ?? err);
    const status = err?.status;
    throw new CoachError(
      status === 529 ? "The AI service is busy right now. Please try again in a moment."
      : status === 429 ? "Too many requests to the AI service. Please wait a moment and try again."
      : "The coach couldn't respond. Please try again.",
    );
  }
}

// ── Context ──────────────────────────────────────────────────────────────────

/** Everything the coach knows about the user, as plain text with hard numbers. */
async function buildContext(userId: number, preferences: CoachPreferences | null): Promise<{ text: string; hasWeightGoal: boolean }> {
  const [profile, goals, measurements, target, foodSummary, targetHistory, adherence, sessions] = await Promise.all([
    storage.getProfile(userId),
    storage.getGoals(userId),
    storage.getMeasurements(userId, 30),
    storage.getNutritionTarget(userId),
    storage.getFoodLogSummary(userId, "1M"),
    storage.getNutritionTargetHistory(userId, 6),
    storage.getNutritionAdherence(userId, 14),
    storage.getTrainingSessions(userId),
  ]);

  // Top lifts
  const loggedIds = (await storage.getLoggedExerciseIds(userId)).slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);
  const [lastLifts, allExercises, brk] = await Promise.all([
    storage.getLastLifts(userId, loggedIds),
    storage.getExercises(userId),
    getUserBreak(userId, today),
  ]);
  const nameOf: Record<number, string> = {};
  for (const ex of allExercises) nameOf[ex.id] = ex.name;
  const lifts = loggedIds.filter(id => lastLifts[id]?.grams > 0)
    .map(id => `  - ${nameOf[id] ?? `Exercise #${id}`}: ${Math.round(lbs(lastLifts[id].grams))} lbs (${lastLifts[id].date})`);
  // After a break, only weigh-ins since coming back describe them now
  const trendWeighIns = brk.status === "none" ? measurements : measurements.filter(m => String(m.date) >= brk.returnedOn!);
  const breakText = brk.status === "none" ? "" : `
RETURNING AFTER A BREAK: no workouts, food or weigh-ins between ${brk.lastActive} and ${brk.returnedOn} (${gapLabel(brk.gapDays)})${brk.status === "away" ? "; they're just coming back now" : ""}.
  - Treat the lifts dated before ${brk.returnedOn} as pre-break: start back at about 80-90% of them for the first 1-2 weeks with moderate volume, then build back up. Say so in weight notes.
  - Don't treat the gap as failure or missed logging, and don't use pre-break weigh-ins for their current trend.
  - Goals whose deadlines passed during the break: ask whether they still want them and suggest new deadlines instead of calling them failed.
`;

  const activeGoals = goals.filter(g => g.isActive);
  const bestByExercise = new Map((await storage.getBestWeights(userId)).map(b => [b.exerciseId, b.bestGrams]));
  const latest = measurements[0];
  const weightLbs = latest ? Math.round(lbs(latest.weightGrams)) : null;
  const heightIn = profile?.heightCm ? Math.round(profile.heightCm / 2.54) : null;
  const age = profile?.birthDate ? getAgeFromBirthDate(profile.birthDate) : null;

  // Weight trend from the two weigh-ins furthest apart (7+ days)
  let trend = "Not enough weigh-ins for a trend (need two at least 7 days apart).";
  if (trendWeighIns.length >= 2) {
    const newest = trendWeighIns[0], oldest = trendWeighIns[trendWeighIns.length - 1];
    const days = (new Date(newest.date).getTime() - new Date(oldest.date).getTime()) / 86400000;
    if (days >= 7) {
      const rate = (lbs(newest.weightGrams - oldest.weightGrams) / days) * 7;
      trend = `Actual rate over the last ${Math.round(days)} days: ${rate >= 0 ? "+" : ""}${rate.toFixed(2)} lbs/week.`;
    }
  }

  // Food logging
  const logged = foodSummary.filter(d => d.logged); // includes days marked "didn't eat" (0 kcal)
  const fastedDays = logged.filter(d => d.calories === 0).length;
  const avg = (k: "calories" | "protein") => logged.length ? Math.round(logged.reduce((s, d) => s + d[k], 0) / logged.length) : null;
  const diet = logged.length === 0
    ? "No food logged in the last 30 days. Do NOT assume they ate nothing."
    : `Logged ${logged.length}/${foodSummary.length} days in the last 30${fastedDays ? ` (${fastedDays} marked by the user as days they didn't eat)` : ""}; on logged days avg ${avg("calories")} kcal, ${avg("protein")} g protein. Days with nothing logged are missed logging, not fasting: ignore them.${logged.length < foodSummary.length * 0.5 ? " Logging is patchy." : ""}`;

  // Training: last 4 weeks
  const since = new Date(Date.now() - 28 * 86400000).toISOString().slice(0, 10);
  const recent = sessions.filter(s => s.date >= since);
  const training = recent.length === 0
    ? "No finished workouts in the last 4 weeks."
    : `${recent.length} workouts in the last 4 weeks (${(recent.length / 4).toFixed(1)}/week), avg ${Math.round(recent.reduce((s, w) => s + w.minutes, 0) / recent.length)} min, total volume ${Math.round(lbs(recent.reduce((s, w) => s + w.volumeGrams, 0))).toLocaleString()} lbs. Recent: ${recent.slice(-6).map(w => `${w.date} ${w.name}`).join("; ")}.`;

  const goalsText = activeGoals.length === 0 ? "No active goals." : activeGoals.map(g => {
    const t = g.unit === "lbs" && g.targetValue ? `${lbs(g.targetValue).toFixed(1)} lbs` : `${g.targetValue} ${g.unit}`;
    const s = g.unit === "lbs" && g.startValue ? `${lbs(g.startValue).toFixed(1)} lbs` : (g.startValue ?? "unknown");
    const left = g.deadline ? Math.ceil((new Date(g.deadline).getTime() - Date.now()) / 86400000) : null;
    const best = g.type === "strength" && g.exerciseId ? bestByExercise.get(g.exerciseId) : undefined;
    const lift = g.type === "strength" ? (g.exerciseId ? `, exercise ${nameOf[g.exerciseId] ?? "?"}, current best ${best ? `${Math.round(lbs(best))} lbs` : "none logged"}` : ", no exercise linked") : "";
    return `- [goalId:${g.id}] "${g.label}" (${g.type}${lift}), target ${t}, start ${s}, ${g.deadline ? `deadline ${g.deadline} (${left} days left)` : "no deadline"}`;
  }).join("\n");

  const equipment: Record<string, string> = {
    full_gym: "Full gym", dumbbells_cables: "Dumbbells + cables (no barbell)", dumbbells_only: "Dumbbells only", bodyweight: "Bodyweight only",
  };

  const text = `TODAY: ${today}
${breakText}
PROFILE: age ${age ?? "unknown"}, sex ${profile?.sex ?? "unspecified"}, height ${heightIn ? `${Math.floor(heightIn / 12)}'${heightIn % 12}"` : "unknown"}, weight ${weightLbs ? `${weightLbs} lbs` : "unknown"}, activity ${profile?.activityLevel ?? "moderate"}

WEIGH-INS (newest first):
${measurements.slice(0, 8).map(m => `  ${m.date}: ${lbs(m.weightGrams).toFixed(1)} lbs`).join("\n") || "  None yet."}
${trend}

FOOD (last 30 days): ${diet}

TRAINING: ${training}

TOP LIFTS (latest working weight, with the date it was lifted):
${lifts.join("\n") || "  No strength data yet."}

ACTIVE GOALS:
${goalsText}

CURRENT DAILY TARGETS: ${target ? `${Math.round(target.calories)} kcal, ${Math.round(target.proteinG)} g protein, ${Math.round(target.carbsG)} g carbs, ${Math.round(target.fatG)} g fat, water ${Math.round((target.waterMl ?? 2500) / 29.57)} oz (${target.source === "auto_calc" ? "calculated automatically" : target.source === "coach" ? "approved from an earlier coach suggestion" : "set by the user themselves; only suggest changes with a clear reason, they must approve them"})` : "not set"}

TARGET HISTORY (newest first):
${targetHistory.length > 1 ? targetHistory.map(t => `  ${t.effectiveDate}: ${Math.round(t.calories)} kcal (${t.source ?? "auto"}${t.reason ? ` — ${t.reason}` : ""})`).join("\n") : "  No earlier changes."}

TARGET ADHERENCE (last 14 days):
${adherence.periods.length ? adherence.periods.map(p => `  ${p.startDate}–${p.endDate} (target ${Math.round(p.calories)} kcal): logged ${p.daysLogged} days, within ±10% on ${p.daysHit}, avg ${p.avgCalories} kcal, ${p.avgProtein} g protein`).join("\n") : "  No data."}
${preferences ? `
PREFERENCES: experience ${preferences.experience ?? "unspecified"}, sessions ${preferences.duration ? `${preferences.duration} min` : "unspecified"}, equipment ${equipment[preferences.equipment ?? ""] ?? "unspecified"}, limitations/injuries: ${preferences.limitations?.trim() || "none stated"}` : ""}`;

  return { text, hasWeightGoal: activeGoals.some(g => g.type === "weight_loss" || g.type === "weight_gain") };
}

// ── Weekly check-in (the whole plan) ─────────────────────────────────────────

const exerciseSchema = {
  type: "object",
  properties: {
    name: { type: "string" }, sets: { type: "integer" }, reps: { type: "string" },
    weightNote: { type: ["string", "null"], description: "Starting-weight or progression guidance; null if none" },
  },
  required: ["name", "sets", "reps"],
};

const planTool = {
  name: "save_coach_plan",
  description: "Save the user's coaching plan.",
  input_schema: {
    type: "object",
    properties: {
      coach: {
        type: "object",
        properties: {
          status: { type: "string", enum: ["on_track", "behind", "ahead", "getting_started"], description: "getting_started when there isn't enough data yet to judge progress" },
          headline: { type: "string", description: "1-2 short sentences with concrete numbers, e.g. 'Down 1.8 lbs this week — on pace for 170 by March.'" },
          actions: {
            type: "array", minItems: 3, maxItems: 3,
            description: "The three most important things to do this week. Short, specific, doable.",
            items: {
              type: "object",
              properties: {
                text: { type: "string", description: "e.g. 'Hit 170 g protein on at least 5 days'" },
                metric: {
                  type: "string", enum: ["workouts", "protein_days", "calorie_days", "food_log_days", "weigh_ins", "water_days", "none"],
                  description: "What the app can count to track it: finished workouts, days at the protein target, days within 10% of the calorie target, days with food logged, weigh-ins, days at the water target. 'none' if it can't be counted.",
                },
                target: { type: "integer", minimum: 1, maximum: 7, description: "How many this week (ignored for 'none')" },
              },
              required: ["text", "metric", "target"],
            },
          },
        },
        required: ["status", "headline", "actions"],
      },
      nutrition: {
        type: "object",
        properties: {
          calories: { type: "integer" }, proteinG: { type: "integer" }, carbsG: { type: "integer" }, fatG: { type: "integer" },
          reasoning: { type: "string", description: "1-2 sentences" },
          tips: { type: "array", items: { type: "string" }, maxItems: 3 },
        },
        required: ["calories", "proteinG", "carbsG", "fatG", "reasoning", "tips"],
      },
      hydration: {
        type: "object",
        properties: { dailyOz: { type: "integer" }, reasoning: { type: "string" }, tips: { type: "array", items: { type: "string" }, maxItems: 2 } },
        required: ["dailyOz", "reasoning", "tips"],
      },
      training: {
        type: "object",
        properties: {
          daysPerWeek: { type: "integer" }, restDays: { type: "integer" }, split: { type: "string" },
          schedule: {
            type: "array", minItems: 7, maxItems: 7,
            items: {
              type: "object",
              properties: {
                day: { type: "string", enum: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] },
                focus: { type: "string" },
                type: { type: "string", enum: ["strength", "cardio", "rest", "active_recovery"] },
                exercises: { type: "array", items: exerciseSchema, description: "4-6 for training days; empty for rest and active recovery" },
              },
              required: ["day", "focus", "type", "exercises"],
            },
          },
          reasoning: { type: "string" },
          tips: { type: "array", items: { type: "string" }, maxItems: 3 },
        },
        required: ["daysPerWeek", "restDays", "split", "schedule", "reasoning", "tips"],
      },
      goalFeasibility: {
        type: "array",
        items: {
          type: "object",
          properties: {
            goalId: { type: "integer" }, goalLabel: { type: "string" },
            status: { type: "string", enum: ["on_track", "achievable", "tight", "not_achievable", "no_deadline"] },
            requiredRatePerWeek: { type: ["string", "null"] }, safeMaxRate: { type: ["string", "null"] }, currentRate: { type: ["string", "null"] },
            assessment: { type: "string", description: "1-2 sentences" },
            recommendedAdditionalDays: { type: ["integer", "null"] },
            suggestedDeadline: { type: ["string", "null"], description: "YYYY-MM-DD or null" },
          },
          required: ["goalId", "goalLabel", "status", "assessment"],
        },
      },
      progressAdjustment: {
        type: "object",
        properties: {
          needed: { type: "boolean" },
          observation: { type: "string" },
          options: {
            type: "array",
            items: {
              type: "object",
              properties: {
                type: { type: "string", enum: ["extend_deadline", "adjust_nutrition"] },
                label: { type: "string" }, description: { type: "string" },
                goalId: { type: "integer" }, newDeadline: { type: "string" },
                newCalories: { type: "integer" }, newProteinG: { type: "integer" }, newCarbsG: { type: "integer" }, newFatG: { type: "integer" },
              },
              required: ["type", "label", "description"],
            },
          },
        },
        required: ["needed", "options"],
      },
    },
    required: ["coach", "nutrition", "hydration", "training", "goalFeasibility", "progressAdjustment"],
  },
};

export async function runCheckIn(userId: number, preferences: CoachPreferences | null) {
  const use = quota(userId, "checkIn");
  const previous = await storage.getAiCoachPlan(userId);
  const prefs = preferences ?? previous?.preferences ?? null;
  const { text } = await buildContext(userId, prefs);

  const prompt = `You are the user's fitness and nutrition coach doing their weekly check-in. Look at their data, judge how they're doing against their goals, and update their plan.

${text}
${previous?.coach ? `
LAST CHECK-IN (${previous.checkedInAt?.slice(0, 10) ?? "earlier"}): status ${previous.coach.status}; "${previous.coach.headline}"; actions: ${(previous.coach.actions ?? []).map(actionText).join(" | ")}` : ""}

RULES
1. coach.headline: what changed and where they stand, with real numbers from the data. No filler. If there's too little data, say what to log first (status getting_started).
2. coach.actions: exactly three, for this week, specific and doable ("Log food on at least 5 days", "Add 5 lbs to squat on Monday"). Prefer actions the app can count (metric) and make the target match the text. Don't repeat last week's actions word for word if they weren't done; adapt them.
3. Goal feasibility, for each active goal with a deadline: safe maximums are 2 lbs/week loss, 1 lb/week gain (0.5 for recomposition); strength ~5 lbs/week on main lifts for beginners, 1-2 for intermediates. If the required rate exceeds that, it's not achievable in time: give the extra days needed and a suggested new deadline (YYYY-MM-DD). No active goals → empty list.
4. progressAdjustment: only if they're measurably behind on a goal. Offer both options (extend the deadline, or adjust nutrition with exact macros) and don't choose for them. Otherwise needed=false and options=[].
5. Nutrition: keep protein ≥ 0.8 g per lb of bodyweight and calories ≥ 1400. Use the target history and adherence: if they consistently missed a target, don't just repeat it; if they're hitting recent targets and progressing, keep them. With no logs, use Mifflin-St Jeor from the profile. Never assume zero intake when logging is missing.
6. Training: 4-6 exercises per training day with sets and rep ranges; rest and active recovery days have none. Fit the count to the session length (30 min 3-4, 45 min 4-5, 60 min 5-6, 90 min 6-8). Respect the equipment strictly and work around stated limitations. Use the top lifts for weight guidance; for beginners give a starting-weight note on each exercise.
7. Be concise everywhere. Plain words, no emoji.`;

  const plan: any = await callTool(prompt, planTool, 8192);
  use();
  // Compatibility with screens that read the older fields
  plan.summary = plan.coach.headline;
  plan.priorityActions = plan.coach.actions.map(actionText);
  plan.preferences = prefs ?? undefined;
  plan.checkedInAt = new Date().toISOString();
  plan.changesSinceLast = previous?.coach || previous?.summary ? summarizeChanges(previous, plan) : [];
  // Kept across check-ins
  plan.conversation = previous?.conversation ?? [];
  plan.history = previous?.history ?? [];
  plan.resolved = previous?.resolved ?? {};
  await storage.saveAiCoachPlan(userId, plan);
  return plan;
}

const actionText = (a: any) => typeof a === "string" ? a : a?.text ?? "";
const STATUS_LABEL: Record<string, string> = { on_track: "On track", ahead: "Ahead of plan", behind: "Behind plan", getting_started: "Getting started" };

/** Plain-language list of what moved between two plans. */
function summarizeChanges(prev: any, next: any): string[] {
  const out: string[] = [];
  const num = (n: number) => Math.round(n).toLocaleString("en-US");
  const a = prev.nutrition, b = next.nutrition;
  if (a && b) {
    if (Math.abs(a.calories - b.calories) >= 25) out.push(`Calories ${num(a.calories)} → ${num(b.calories)}`);
    if (Math.abs(a.proteinG - b.proteinG) >= 5) out.push(`Protein ${num(a.proteinG)} g → ${num(b.proteinG)} g`);
    if (Math.abs(a.carbsG - b.carbsG) >= 10) out.push(`Carbs ${num(a.carbsG)} g → ${num(b.carbsG)} g`);
    if (Math.abs(a.fatG - b.fatG) >= 5) out.push(`Fat ${num(a.fatG)} g → ${num(b.fatG)} g`);
  }
  const ta = prev.training, tb = next.training;
  if (ta && tb) {
    if (ta.daysPerWeek !== tb.daysPerWeek) out.push(`Training ${ta.daysPerWeek} → ${tb.daysPerWeek} days a week`);
    if (ta.split && tb.split && ta.split.toLowerCase() !== tb.split.toLowerCase()) out.push(`Split: ${ta.split} → ${tb.split}`);
  }
  if (prev.hydration && next.hydration && Math.abs(prev.hydration.dailyOz - next.hydration.dailyOz) >= 8) {
    out.push(`Water ${prev.hydration.dailyOz} → ${next.hydration.dailyOz} oz a day`);
  }
  const sa = prev.coach?.status, sb = next.coach?.status;
  if (sa && sb && sa !== sb) out.push(`Status: ${STATUS_LABEL[sa] ?? sa} → ${STATUS_LABEL[sb] ?? sb}`);
  return out.length ? out : ["No changes to your targets or training"];
}

// ── Ask your coach ───────────────────────────────────────────────────────────

const askTool = {
  name: "coach_reply",
  description: "Reply to the user and, only if they asked for a change or one is clearly needed, propose changes for them to approve.",
  input_schema: {
    type: "object",
    properties: {
      reply: { type: "string", description: "A short, direct answer (2-5 sentences)." },
      proposals: {
        type: "array", maxItems: 3,
        items: {
          type: "object",
          properties: {
            kind: { type: "string", enum: ["nutrition", "deadline", "routine"] },
            title: { type: "string", description: "e.g. 'Lower calories to 2,100'" },
            reason: { type: "string", description: "1 sentence" },
            calories: { type: "integer" }, proteinG: { type: "integer" }, carbsG: { type: "integer" }, fatG: { type: "integer" },
            goalId: { type: "integer" }, newDeadline: { type: "string", description: "YYYY-MM-DD" },
            templateId: { type: "integer" },
            exercises: {
              type: "array",
              description: "For routine changes: the FULL updated routine, every exercise including unchanged ones",
              items: {
                type: "object",
                properties: {
                  name: { type: "string" }, sets: { type: "integer" }, reps: { type: "string" }, muscle: { type: "string" },
                  action: { type: "string", enum: ["keep", "modified", "added", "removed"] },
                },
                required: ["name", "sets", "reps", "action"],
              },
            },
          },
          required: ["kind", "title", "reason"],
        },
      },
    },
    required: ["reply", "proposals"],
  },
};

type Turn = { id: string; role: "user" | "coach"; text: string; at: string; proposals?: any[] };
const MAX_TURNS = 40;

export async function askCoach(userId: number, message: string) {
  const use = quota(userId, "ask");
  const [plan, templates, goals] = await Promise.all([
    storage.getAiCoachPlan(userId),
    storage.getTemplates(userId),
    storage.getGoals(userId),
  ]);
  const history: Turn[] = plan?.conversation ?? [];
  const { text } = await buildContext(userId, plan?.preferences ?? null);
  const routineExercises = new Map<number, { name: string; sets: number; reps: string }[]>();
  const routines = await Promise.all(templates.slice(0, 8).map(async t => {
    const exs = await storage.getTemplateExercisesWithDetails(t.id);
    routineExercises.set(t.id, exs.map((e: any) => ({ name: e.exerciseName ?? "?", sets: e.targetSets, reps: e.targetReps })));
    return `- [templateId:${t.id}] "${t.name}": ${exs.map((e: any) => `${e.exerciseName ?? "?"} ${e.targetSets}×${e.targetReps}`).join(", ") || "no exercises"}`;
  }));

  const prompt = `You are the user's fitness and nutrition coach. Answer their message.

${text}

THEIR ROUTINES:
${routines.join("\n") || "None yet."}
${plan?.coach ? `
CURRENT PLAN: ${plan.coach.headline} Split: ${plan.training?.split ?? "—"}. This week: ${(plan.coach.actions ?? []).map(actionText).join(" | ")}` : ""}
${history.length ? `
EARLIER IN THIS CONVERSATION:
${history.slice(-8).map(h => `${h.role === "user" ? "User" : "Coach"}: ${h.text}`).join("\n")}` : ""}

USER: ${message}

RULES
- Answer directly and briefly in plain words. No emoji.
- Propose changes only when they asked for one or it's clearly needed. Nothing is applied until they approve.
- nutrition: give all four numbers (protein ≥ 0.8 g/lb bodyweight, calories ≥ 1400).
- deadline: use a goalId from ACTIVE GOALS.
- routine: use a templateId from THEIR ROUTINES and list the FULL updated routine, marking each exercise keep/modified/added/removed. Respect injuries and equipment.
- For pain beyond normal soreness, suggest seeing a professional and don't program through it.`;

  const out = await callTool<{ reply: string; proposals: any[] }>(prompt, askTool, 3000);
  use();

  // Keep only proposals that point at the user's own goals and routines and are complete
  const goalIds = new Set(goals.filter(g => g.isActive).map(g => g.id));
  const templateIds = new Set(templates.map(t => t.id));
  const proposals = (out.proposals ?? []).filter(p =>
    p.kind === "nutrition" ? [p.calories, p.proteinG, p.carbsG, p.fatG].every(v => Number.isFinite(v) && v > 0) && p.calories >= 1200
    : p.kind === "deadline" ? goalIds.has(p.goalId) && /^\d{4}-\d{2}-\d{2}$/.test(p.newDeadline ?? "")
    : p.kind === "routine" ? templateIds.has(p.templateId) && Array.isArray(p.exercises) && p.exercises.some((e: any) => e.action !== "removed")
    : false,
  ).map(p => p.kind === "routine"
    ? { ...p, templateName: templates.find(t => t.id === p.templateId)?.name, before: routineExercises.get(p.templateId) ?? [] }
    : p);

  const now = new Date().toISOString();
  const stamp = Date.now().toString(36);
  const turns: Turn[] = [
    { id: `u${stamp}`, role: "user", text: message, at: now },
    { id: `c${stamp}`, role: "coach", text: out.reply, at: now, proposals },
  ];
  const saved = await storage.updateAiCoachPlan(userId, p => ({ ...p, conversation: [...(p.conversation ?? []), ...turns].slice(-MAX_TURNS) }));
  return { reply: out.reply, proposals, conversation: saved.conversation };
}

export async function clearConversation(userId: number) {
  await storage.updateAiCoachPlan(userId, p => ({ ...p, conversation: [] }));
}

// ── Approvals: remember what was approved or dismissed, and what can be undone ─

export type HistoryEntry = { id: string; at: string; label: string; detail?: string; undo?: any; undone?: boolean };

export async function resolveSuggestion(userId: number, key: string, status: "approved" | "dismissed", entry?: { label: string; detail?: string; undo?: any }) {
  const saved = await storage.updateAiCoachPlan(userId, p => {
    const resolved = { ...(p.resolved ?? {}), [key]: status };
    const keys = Object.keys(resolved);
    for (const k of keys.slice(0, Math.max(0, keys.length - 300))) delete resolved[k];
    const history: HistoryEntry[] = p.history ?? [];
    const next = status === "approved" && entry
      ? [{ id: Date.now().toString(36), at: new Date().toISOString(), ...entry }, ...history].slice(0, 50)
      : history;
    return { ...p, resolved, history: next };
  });
  return { resolved: saved.resolved, history: saved.history };
}

export async function markUndone(userId: number, id: string) {
  const saved = await storage.updateAiCoachPlan(userId, p => ({
    ...p, history: (p.history ?? []).map((h: HistoryEntry) => h.id === id ? { ...h, undone: true } : h),
  }));
  return { history: saved.history };
}

// ── This week's progress on the coach's actions ───────────────────────────────

const addDays = (d: string, n: number) => { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

/** Counts for each trackable metric over the 7 days starting at `since` (the user's local check-in date). */
export async function weekProgress(userId: number, since: string) {
  const until = addDays(since, 6);
  const inWeek = (d: string) => d >= since && d <= until;
  const [target, sessions, food, measurements, water] = await Promise.all([
    storage.getNutritionTarget(userId),
    storage.getTrainingSessions(userId),
    storage.getDailyFoodTotals(userId, since, until),
    storage.getMeasurements(userId, 30),
    storage.getWaterHistory(userId, 15),
  ]);
  const logged = food; // every returned day has entries, including "didn't eat" days
  const dateStr = (d: any) => d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10);
  return {
    since, until,
    counts: {
      workouts: sessions.filter(s => inWeek(s.date)).length,
      food_log_days: logged.length,
      protein_days: target ? logged.filter(d => d.protein >= target.proteinG * 0.95).length : 0,
      calorie_days: target ? logged.filter(d => Math.abs(d.calories - target.calories) <= target.calories * 0.1).length : 0,
      weigh_ins: new Set(measurements.map(m => dateStr(m.date)).filter(inWeek)).size,
      water_days: water.filter(w => inWeek(dateStr(w.date)) && Number(w.totalMl) >= (target?.waterMl ?? 2500) * 0.95).length,
    },
  };
}
