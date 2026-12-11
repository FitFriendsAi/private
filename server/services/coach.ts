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
  const [lastWeights, allExercises] = await Promise.all([
    storage.getLastWeightsForExercises(userId, loggedIds),
    storage.getExercises(userId),
  ]);
  const nameOf: Record<number, string> = {};
  for (const ex of allExercises) nameOf[ex.id] = ex.name;
  const lifts = loggedIds.filter(id => lastWeights[id] > 0).map(id => `  - ${nameOf[id] ?? `Exercise #${id}`}: ${Math.round(lbs(lastWeights[id]))} lbs`);

  const activeGoals = goals.filter(g => g.isActive);
  const latest = measurements[0];
  const weightLbs = latest ? Math.round(lbs(latest.weightGrams)) : null;
  const heightIn = profile?.heightCm ? Math.round(profile.heightCm / 2.54) : null;
  const age = profile?.birthDate ? getAgeFromBirthDate(profile.birthDate) : null;

  // Weight trend from the two weigh-ins furthest apart (7+ days)
  let trend = "Not enough weigh-ins for a trend (need two at least 7 days apart).";
  if (measurements.length >= 2) {
    const newest = measurements[0], oldest = measurements[measurements.length - 1];
    const days = (new Date(newest.date).getTime() - new Date(oldest.date).getTime()) / 86400000;
    if (days >= 7) {
      const rate = (lbs(newest.weightGrams - oldest.weightGrams) / days) * 7;
      trend = `Actual rate over the last ${Math.round(days)} days: ${rate >= 0 ? "+" : ""}${rate.toFixed(2)} lbs/week.`;
    }
  }

  // Food logging
  const logged = foodSummary.filter(d => d.calories > 0);
  const avg = (k: "calories" | "protein") => logged.length ? Math.round(logged.reduce((s, d) => s + d[k], 0) / logged.length) : null;
  const diet = logged.length === 0
    ? "No food logged in the last 30 days. Do NOT assume they ate nothing."
    : `Logged ${logged.length}/${foodSummary.length} days in the last 30; on logged days avg ${avg("calories")} kcal, ${avg("protein")} g protein.${logged.length < foodSummary.length * 0.5 ? " Logging is patchy, so true intake is likely higher." : ""}`;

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
    return `- [goalId:${g.id}] "${g.label}" (${g.type}), target ${t}, start ${s}, ${g.deadline ? `deadline ${g.deadline} (${left} days left)` : "no deadline"}`;
  }).join("\n");

  const equipment: Record<string, string> = {
    full_gym: "Full gym", dumbbells_cables: "Dumbbells + cables (no barbell)", dumbbells_only: "Dumbbells only", bodyweight: "Bodyweight only",
  };

  const text = `TODAY: ${new Date().toISOString().slice(0, 10)}

PROFILE: age ${age ?? "unknown"}, sex ${profile?.sex ?? "unspecified"}, height ${heightIn ? `${Math.floor(heightIn / 12)}'${heightIn % 12}"` : "unknown"}, weight ${weightLbs ? `${weightLbs} lbs` : "unknown"}, activity ${profile?.activityLevel ?? "moderate"}

WEIGH-INS (newest first):
${measurements.slice(0, 8).map(m => `  ${m.date}: ${lbs(m.weightGrams).toFixed(1)} lbs`).join("\n") || "  None yet."}
${trend}

FOOD (last 30 days): ${diet}

TRAINING: ${training}

TOP LIFTS (latest working weight):
${lifts.join("\n") || "  No strength data yet."}

ACTIVE GOALS:
${goalsText}

CURRENT DAILY TARGETS: ${target ? `${Math.round(target.calories)} kcal, ${Math.round(target.proteinG)} g protein, ${Math.round(target.carbsG)} g carbs, ${Math.round(target.fatG)} g fat, water ${Math.round((target.waterMl ?? 2500) / 29.57)} oz` : "not set"}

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
          actions: { type: "array", items: { type: "string" }, minItems: 3, maxItems: 3, description: "The three most important things to do this week. Short, specific, doable." },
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
  const previous = await storage.getAiCoachPlan(userId);
  const prefs = preferences ?? previous?.preferences ?? null;
  const { text } = await buildContext(userId, prefs);

  const prompt = `You are the user's fitness and nutrition coach doing their weekly check-in. Look at their data, judge how they're doing against their goals, and update their plan.

${text}
${previous?.coach ? `
LAST CHECK-IN (${previous.checkedInAt?.slice(0, 10) ?? "earlier"}): status ${previous.coach.status}; "${previous.coach.headline}"; actions: ${(previous.coach.actions ?? []).join(" | ")}` : ""}

RULES
1. coach.headline: what changed and where they stand, with real numbers from the data. No filler. If there's too little data, say what to log first (status getting_started).
2. coach.actions: exactly three, for this week, specific and doable ("Log food on at least 5 days", "Add 5 lbs to squat on Monday"). Don't repeat last week's actions word for word if they weren't done; adapt them.
3. Goal feasibility, for each active goal with a deadline: safe maximums are 2 lbs/week loss, 1 lb/week gain (0.5 for recomposition); strength ~5 lbs/week on main lifts for beginners, 1-2 for intermediates. If the required rate exceeds that, it's not achievable in time: give the extra days needed and a suggested new deadline (YYYY-MM-DD). No active goals → empty list.
4. progressAdjustment: only if they're measurably behind on a goal. Offer both options (extend the deadline, or adjust nutrition with exact macros) and don't choose for them. Otherwise needed=false and options=[].
5. Nutrition: keep protein ≥ 0.8 g per lb of bodyweight and calories ≥ 1400. Use the target history and adherence: if they consistently missed a target, don't just repeat it; if they're hitting recent targets and progressing, keep them. With no logs, use Mifflin-St Jeor from the profile. Never assume zero intake when logging is missing.
6. Training: 4-6 exercises per training day with sets and rep ranges; rest and active recovery days have none. Fit the count to the session length (30 min 3-4, 45 min 4-5, 60 min 5-6, 90 min 6-8). Respect the equipment strictly and work around stated limitations. Use the top lifts for weight guidance; for beginners give a starting-weight note on each exercise.
7. Be concise everywhere. Plain words, no emoji.`;

  const plan: any = await callTool(prompt, planTool, 8192);
  // Compatibility with screens that read the older fields
  plan.summary = plan.coach.headline;
  plan.priorityActions = plan.coach.actions;
  plan.preferences = prefs ?? undefined;
  plan.checkedInAt = new Date().toISOString();
  await storage.saveAiCoachPlan(userId, plan);
  return plan;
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

export async function askCoach(userId: number, message: string, history: { role: "user" | "coach"; text: string }[]) {
  const [plan, templates, goals] = await Promise.all([
    storage.getAiCoachPlan(userId),
    storage.getTemplates(userId),
    storage.getGoals(userId),
  ]);
  const { text } = await buildContext(userId, plan?.preferences ?? null);
  const routines = await Promise.all(templates.slice(0, 8).map(async t => {
    const exs = await storage.getTemplateExercisesWithDetails(t.id);
    return `- [templateId:${t.id}] "${t.name}": ${exs.map((e: any) => `${e.exerciseName ?? "?"} ${e.targetSets}×${e.targetReps}`).join(", ") || "no exercises"}`;
  }));

  const prompt = `You are the user's fitness and nutrition coach. Answer their message.

${text}

THEIR ROUTINES:
${routines.join("\n") || "None yet."}
${plan?.coach ? `
CURRENT PLAN: ${plan.coach.headline} Split: ${plan.training?.split ?? "—"}. This week: ${(plan.coach.actions ?? []).join(" | ")}` : ""}
${history.length ? `
EARLIER IN THIS CONVERSATION:
${history.slice(-6).map(h => `${h.role === "user" ? "User" : "Coach"}: ${h.text}`).join("\n")}` : ""}

USER: ${message}

RULES
- Answer directly and briefly in plain words. No emoji.
- Propose changes only when they asked for one or it's clearly needed. Nothing is applied until they approve.
- nutrition: give all four numbers (protein ≥ 0.8 g/lb bodyweight, calories ≥ 1400).
- deadline: use a goalId from ACTIVE GOALS.
- routine: use a templateId from THEIR ROUTINES and list the FULL updated routine, marking each exercise keep/modified/added/removed. Respect injuries and equipment.
- For pain beyond normal soreness, suggest seeing a professional and don't program through it.`;

  const out = await callTool<{ reply: string; proposals: any[] }>(prompt, askTool, 3000);

  // Keep only proposals that point at the user's own goals and routines and are complete
  const goalIds = new Set(goals.filter(g => g.isActive).map(g => g.id));
  const templateIds = new Set(templates.map(t => t.id));
  const proposals = (out.proposals ?? []).filter(p =>
    p.kind === "nutrition" ? [p.calories, p.proteinG, p.carbsG, p.fatG].every(v => Number.isFinite(v) && v > 0) && p.calories >= 1200
    : p.kind === "deadline" ? goalIds.has(p.goalId) && /^\d{4}-\d{2}-\d{2}$/.test(p.newDeadline ?? "")
    : p.kind === "routine" ? templateIds.has(p.templateId) && Array.isArray(p.exercises) && p.exercises.some((e: any) => e.action !== "removed")
    : false,
  ).map(p => p.kind === "routine" ? { ...p, templateName: templates.find(t => t.id === p.templateId)?.name } : p);

  return { reply: out.reply, proposals };
}
