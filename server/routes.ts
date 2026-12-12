import type { Express, Request, Response } from "express";
import Anthropic from "@anthropic-ai/sdk";
import jwt from "jsonwebtoken";
import { storage, FASTED_MEAL } from "./storage.js";
import { hashPassword, verifyPassword } from "./auth.js";
import { passport } from "./auth.js";
import { lookupBarcode, lookupBarcodeFS, autocompleteFatSecret, searchFoodByName, searchOFF, searchUSDA, searchFatSecret, searchCalorieNinjas, searchBrandOFF, enrichMissingNutrition } from "./services/food-lookup.js";
import { parseNutritionLabel, parseMealText, parseMealPhoto, type ParsedMealItem } from "./services/vision.js";
import { calculateMacroTargets, getAgeFromBirthDate, estimateAdaptiveTDEE, calculateBMR, calculateTDEE, type AdaptiveTDEEResult, type ActivityLevel, type Sex } from "./services/goal-engine.js";
import { wilksScore, sessionBests, currentBests, avgProgressPct, avgProgressAbsKg, streakFromDates } from "./services/scoring.js";
import { fetchExerciseGif } from "./services/exercise-gif.js";
import { sendInviteEmail, sendInviteSms, sendPasswordResetEmail, emailConfigured, sendModerationEmail } from "./services/notifications.js";
import { rollForward, completeCurrentDay, buildDaysFromSchedule, type ActiveRoutineState } from "./services/active-routine.js";
import { ALL_EQUIPMENT, EQUIPMENT_LABEL, FOCUS_MUSCLES, exerciseRange, WEEK_PATTERNS, WEEKDAYS } from "../shared/routine-options.js";
import type { RoutineDay } from "../shared/schema.js";
import { generateAdaptiveProposals } from "./services/training-coach.js";
import { checkAndAwardBadges, computeBadgeMetrics, badgeProgress } from "./services/badges.js";
import { BADGE_CATALOG } from "../shared/badges.js";
import {
  insertUserSchema, insertUserProfileSchema, insertGoalSchema, insertBodyMeasurementSchema,
  insertProgressPhotoSchema,
  insertFoodItemSchema, insertFoodLogSchema, insertWaterLogSchema, insertSupplementLogSchema,
  insertExerciseSchema, insertWorkoutTemplateSchema, insertTemplateExerciseSchema,
  insertWorkoutSchema, insertWorkoutSetSchema, insertHeartRateLogSchema,
  insertSavedMealSchema, insertMealIngredientSchema,
  type InsertWorkoutSet, type Friendship,
} from "../shared/schema.js";
import { getStrengthStandard, computeThresholds, getLevelIndex, levelsForSex, LEVEL_NAMES } from "../shared/strength-standards.js";
import { runCheckIn, askCoach, clearConversation, resolveSuggestion, markUndone, weekProgress, CoachError } from "./services/coach.js";
import { clientToday, getUserBreak } from "./services/comeback.js";
import { ChallengeError, type MemberRow } from "./services/challenges.js";
import { PostError } from "./services/posts.js";
import { MealError } from "./services/meals.js";
import { generateRecipes, analyzeIngredients, RecipeAiError } from "./services/recipe-ai.js";
import { importFromImages } from "./services/recipe-import.js";
import { scanPantry } from "./services/pantry-scan.js";
import { loginGuard, waitMessage } from "./services/login-guard.js";
import { createInstacartList, instacartConfigured, InstacartError } from "./services/instacart.js";
import { SLOTS, weekStart as mealWeekStart, type Slot } from "../shared/meals.js";
import { isAudience, REPORT_REASONS, REPORT_HIDE_AT, reasonLabel } from "../shared/posts.js";
import { mentionsIn, NUDGE_EVERY_HOURS, MAX_NUDGE_TEXT, type NoticeKind } from "../shared/notifications.js";
import type { BadgeDef } from "../shared/badges.js";
import { validateChallenge, summarize as summarizeChallenge, MAX_DAYS as MAX_CHALLENGE_DAYS, shiftYmd, challengeStatus, daysBetween, standings as challengeStandings, metricLabel, fmtValue as fmtChallengeValue, metricUnit as challengeMetricUnit, type ChallengeDetail, type ChallengeMember } from "../shared/challenges.js";
import { z } from "zod";
import { createExerciseMatcher } from "../shared/exercise-match.js";

/**
 * Accepts either session auth (web) or Bearer JWT (mobile).
 * Sets req.user if valid, returns true. Otherwise sends 401 and returns false.
 *
 * NOTE: reads SESSION_SECRET at call-time (not module-load-time) so that
 * dotenv has already populated process.env before the secret is resolved.
 */
function requireAuth(req: Request, res: Response): boolean {
  // Session-based (web)
  if (req.isAuthenticated()) return true;
  // JWT-based (mobile)
  const auth = req.headers.authorization;
  if (auth?.startsWith("Bearer ")) {
    try {
      const secret = process.env.SESSION_SECRET ?? "fitcore-jwt-secret";
      const payload = jwt.verify(auth.slice(7), secret) as { userId: number };
      (req as any).user = { id: payload.userId };
      return true;
    } catch { /* invalid / expired token — fall through to 401 */ }
  }
  res.sendStatus(401);
  return false;
}

async function recalculateTargets(userId: number, opts: { force?: boolean } = {}) {
  // Targets the user set themselves or approved from the coach stay until they change them.
  // Only automatic targets follow weigh-ins and profile changes (force = "use automatic targets").
  const current = await storage.getNutritionTarget(userId);
  if (current && current.source !== "auto_calc" && !opts.force) return;
  const profile = await storage.getProfile(userId);
  const [activeGoal] = (await storage.getGoals(userId)).filter(g => g.isActive && (g.type === "weight_loss" || g.type === "weight_gain" || g.type === "maintain"));
  const latestMeasurement = await storage.getLatestMeasurement(userId);

  if (!profile || !latestMeasurement || !profile.birthDate || !profile.heightCm) return;

  const weightKg = latestMeasurement.weightGrams / 1000;
  const heightCm = profile.heightCm;
  const ageYears = getAgeFromBirthDate(profile.birthDate);
  const sex = (profile.sex as "male" | "female" | "other") ?? "male";
  const activityLevel = (profile.activityLevel as any) ?? "moderate";

  let goalType: "weight_loss" | "weight_gain" | "maintain" | "strength" | "body_comp" = "maintain";
  let targetWeightKg: number | undefined;
  let deadlineDays: number | undefined;

  if (activeGoal) {
    goalType = activeGoal.type as any;
    if (activeGoal.targetValue) targetWeightKg = activeGoal.targetValue / 1000;
    if (activeGoal.deadline) {
      const days = Math.ceil((new Date(activeGoal.deadline).getTime() - Date.now()) / 86400000);
      deadlineDays = Math.max(days, 1);
    }
  }

  // ── Adaptive TDEE ──────────────────────────────────────────────────────────
  // Back-solve real maintenance calories from logged intake + weight trend.
  // When we have enough data we trust the measured number over the formula and
  // persist it so the dashboard can show it; otherwise fall back to the formula.
  const [intake, weightRows] = await Promise.all([
    storage.getDailyCalorieTotals(userId, 28),
    storage.getMeasurements(userId, 60),
  ]);
  const adaptive = estimateAdaptiveTDEE({
    intake,
    weights: weightRows.map(w => ({ date: String(w.date).slice(0, 10), weightKg: w.weightGrams / 1000 })),
  });
  let blendedTdee: number | undefined;
  if (adaptive) {
    await storage.upsertProfile(userId, { estimatedTdee: adaptive.tdee, tdeeUpdatedAt: new Date() });
    const formulaBmr = calculateBMR(weightKg, heightCm, ageYears, sex);
    const formulaTdee = calculateTDEE(formulaBmr, activityLevel);
    const w = adaptive.confidence === "high" ? 1.0
            : adaptive.confidence === "medium" ? 0.6
            : 0.3;
    blendedTdee = Math.round(formulaTdee * (1 - w) + adaptive.tdee * w);
  }

  const targets = calculateMacroTargets({
    weightKg, heightCm, ageYears, sex, activityLevel, goalType, targetWeightKg, deadlineDays,
    overrideTdee: blendedTdee,
  });
  await storage.upsertNutritionTarget(userId, { effectiveDate: new Date().toISOString().slice(0, 10), ...targets, source: "auto_calc", reason: blendedTdee ? `blended TDEE (${adaptive!.confidence} confidence)` : null });
  return true;
}

/** Address of a user's photo; the v= part changes whenever the photo does, so it can be cached forever. */
function avatarUrl(u: { id: number; avatarUpdatedAt?: Date | null }): string | null {
  return u.avatarUpdatedAt ? `/api/users/${u.id}/avatar?v=${new Date(u.avatarUpdatedAt).getTime().toString(36)}` : null;
}
function coverUrl(u: { id: number; coverUpdatedAt?: Date | null }): string | null {
  return u.coverUpdatedAt ? `/api/users/${u.id}/cover?v=${new Date(u.coverUpdatedAt).getTime().toString(36)}` : null;
}

/** People who review reports: ADMIN_EMAILS, comma-separated, set on the server. */
const adminEmails = () => (process.env.ADMIN_EMAILS ?? "").split(",").map(e => e.trim().toLowerCase()).filter(Boolean);
const isAdmin = (u: { email?: string | null } | null | undefined) => !!u?.email && adminEmails().includes(u.email.toLowerCase());

function publicMe(u: { id: number; email: string; name: string; bio?: string | null; username?: string | null; website?: string | null; avatarUpdatedAt?: Date | null; coverUpdatedAt?: Date | null }) {
  return {
    id: u.id, email: u.email, name: u.name, username: u.username ?? null, bio: u.bio ?? null, website: u.website ?? null,
    avatarUrl: avatarUrl(u), coverUrl: coverUrl(u), isAdmin: isAdmin(u),
  };
}

const USERNAME_RE = /^[a-z0-9._]{3,20}$/;
const RESERVED_USERNAMES = new Set(["admin", "balunce", "support", "help", "settings", "api", "me", "null", "undefined"]);
/** Explain what's wrong with a username, or null if it's fine (not counting whether it's taken). */
function usernameProblem(u: string): string | null {
  if (u.length < 3) return "Usernames need at least 3 characters";
  if (u.length > 20) return "Usernames can be at most 20 characters";
  if (!USERNAME_RE.test(u)) return "Use only letters, numbers, dots and underscores";
  if (/^[._]|[._]$/.test(u) || u.includes("..")) return "Usernames can't start or end with a dot or underscore";
  if (RESERVED_USERNAMES.has(u)) return "That username isn't available";
  return null;
}

/** "example.com/me" → "https://example.com/me"; anything that isn't a plain web address → null */
function normalizeWebsite(raw: string): string | null {
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (!url.hostname.includes(".") || url.username || url.password) return null;
    return url.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
}

export function registerRoutes(app: Express) {
  // ── Auth ────────────────────────────────────────────────────────────────────
  app.post("/api/auth/register", async (req, res) => {
    try {
      const { email, password, name } = insertUserSchema.extend({ password: z.string().min(8) }).omit({ passwordHash: true }).parse(req.body);
      const existing = await storage.getUserByEmail(email);
      if (existing) return res.status(409).json({ message: "Email already in use" });
      const passwordHash = await hashPassword(password);
      const user = await storage.createUser({ email, name, passwordHash });
      req.login(user, (err) => {
        if (err) return res.sendStatus(500);
        res.json(publicMe(user));
      });
    } catch (err: any) {
      res.status(400).json({ message: err.message });
    }
  });

  // After 5 wrong passwords for an email address, sign-in is refused for 15 minutes
  const signIns = loginGuard();

  app.post("/api/auth/login", (req, res, next) => {
    const who = String(req.body?.email ?? "");
    const wait = signIns.wait(who);
    if (wait) return res.status(429).json({ message: waitMessage(wait) });
    passport.authenticate("local", (err: any, user: any, info: any) => {
      if (err) return next(err);
      if (!user) {
        if (info?.message === "Invalid email or password") signIns.fail(who);
        return res.status(401).json({ message: info?.message || "Invalid credentials" });
      }
      signIns.ok(who);
      req.login(user, (err) => {
        if (err) return next(err);
        res.json(publicMe(user));
      });
    })(req, res, next);
  });

  /** POST /api/account/email { email, password } — change the sign-in email (needs the current password) */
  app.post("/api/account/email", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const id = (req.user as any).id as number;
    const key = `email:${id}`;
    const wait = signIns.wait(key);
    if (wait) return res.status(429).json({ message: waitMessage(wait) });
    try {
      const parsed = z.object({
        email: z.string().trim().toLowerCase().max(254).email(),
        password: z.string(),
      }).safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: "Enter a valid email address." });
      const { email, password } = parsed.data;
      const user = await storage.getUserById(id);
      if (!user) return res.status(404).json({ message: "Account not found." });
      if (!password || !(await verifyPassword(password, user.passwordHash))) {
        signIns.fail(key);
        return res.status(401).json({ message: "That password isn't right." });
      }
      signIns.ok(key);
      if (email === user.email.toLowerCase()) return res.status(400).json({ message: "That's already your email." });
      if (await storage.emailTakenByOther(email, id)) return res.status(409).json({ message: "That email is already used by another account." });
      let updated;
      try {
        updated = await storage.setUserEmail(id, email);
      } catch (e: any) {
        if (e?.code === "23505") return res.status(409).json({ message: "That email is already used by another account." });
        throw e;
      }
      if (!updated) return res.status(404).json({ message: "Account not found." });
      res.json(publicMe(updated));
    } catch (err) {
      console.error("Email change failed:", err);
      res.status(500).json({ message: "Couldn't change your email. Nothing was changed. Please try again." });
    }
  });

  /** POST /api/account/delete { password } — permanently deletes the account and all its data */
  app.post("/api/account/delete", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const id = (req.user as any).id as number;
    const key = `delete:${id}`;
    const wait = signIns.wait(key);
    if (wait) return res.status(429).json({ message: waitMessage(wait) });
    try {
      const password = typeof req.body?.password === "string" ? req.body.password : "";
      const user = await storage.getUserById(id);
      if (!user) return res.status(404).json({ message: "Account not found." });
      if (!password || !(await verifyPassword(password, user.passwordHash))) {
        signIns.fail(key);
        return res.status(401).json({ message: "That password isn't right." });
      }
      await storage.deleteAccount(id);
      signIns.ok(key);
      // End any web session; mobile tokens stop working because the account is gone
      const done = () => res.json({ ok: true });
      if (req.isAuthenticated()) req.logout(() => (req.session ? req.session.destroy(() => done()) : done()));
      else done();
    } catch (err) {
      console.error("Account deletion failed:", err);
      res.status(500).json({ message: "Couldn't delete your account. Nothing was changed. Please try again, or contact us." });
    }
  });

  app.post("/api/auth/logout", (req, res) => {
    req.logout(() => res.sendStatus(200));
  });

  app.get("/api/auth/me", (req, res) => {
    if (!req.isAuthenticated()) return res.sendStatus(401);
    const u = req.user as any;
    res.json({ id: u.id, email: u.email, name: u.name });
  });

  // ── Mobile JWT auth ──────────────────────────────────────────────────────────
  const JWT_SECRET = process.env.SESSION_SECRET ?? "fitcore-jwt-secret";

  /** Middleware that accepts Bearer JWT for mobile clients */
  function requireMobileAuth(req: Request, res: Response): { id: number } | null {
    const auth = req.headers.authorization;
    if (!auth?.startsWith("Bearer ")) { res.sendStatus(401); return null; }
    try {
      const payload = jwt.verify(auth.slice(7), JWT_SECRET) as { userId: number };
      return { id: payload.userId };
    } catch {
      res.sendStatus(401);
      return null;
    }
  }

  /** POST /api/auth/login-mobile — returns JWT for mobile clients */
  app.post("/api/auth/login-mobile", async (req, res) => {
    try {
      const { email, password } = z.object({ email: z.string().email(), password: z.string() }).parse(req.body);
      const wait = signIns.wait(email);
      if (wait) return res.status(429).json({ message: waitMessage(wait) });
      const user = await storage.getUserByEmail(email);
      if (!user) { signIns.fail(email); return res.status(401).json({ message: "Invalid credentials" }); }
      const ok = await verifyPassword(password, user.passwordHash);
      if (!ok) { signIns.fail(email); return res.status(401).json({ message: "Invalid credentials" }); }
      signIns.ok(email);
      const token = jwt.sign({ userId: user.id }, JWT_SECRET, { expiresIn: "90d" });
      res.json({ token, user: publicMe(user) });
    } catch (err: any) {
      // Distinguish DB errors from validation errors
      const isDbError = err.code && /^[0-9A-Z]{5}$/.test(err.code);
      const status = isDbError ? 503 : 400;
      const message = isDbError ? "Server error — please try again" : err.message;
      console.error("login-mobile error:", err.message);
      res.status(status).json({ message });
    }
  });

  /** GET /api/auth/me-mobile — verify JWT and return user */
  app.get("/api/auth/me-mobile", async (req, res) => {
    const mobile = requireMobileAuth(req, res);
    if (!mobile) return;
    const user = await storage.getUserById(mobile.id);
    if (!user) return res.sendStatus(404);
    res.json(publicMe(user));
  });

  // ── Password reset ──────────────────────────────────────────────────────────
  // The link carries a token signed with the current password hash, so it stops
  // working as soon as the password changes (single use) and after an hour.
  const resetSecret = (passwordHash: string) => `${JWT_SECRET}:reset:${passwordHash}`;
  const resetAskedAt = new Map<string, number>();

  app.post("/api/auth/forgot-password", async (req, res) => {
    const parsed = z.object({ email: z.string().email() }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Enter a valid email address." });
    if (!emailConfigured()) {
      return res.status(503).json({ message: "Password reset by email isn't set up yet. Ask the app owner to reset it for you." });
    }
    const email = parsed.data.email.trim().toLowerCase();
    // At most one email a minute per address
    if (Date.now() - (resetAskedAt.get(email) ?? 0) > 60_000) {
      resetAskedAt.set(email, Date.now());
      try {
        const user = await storage.getUserByEmail(email);
        if (user) {
          const token = jwt.sign({ userId: user.id, purpose: "reset" }, resetSecret(user.passwordHash), { expiresIn: "1h" });
          await sendPasswordResetEmail({ toEmail: user.email, name: user.name, token });
        }
      } catch (err: any) {
        console.error("forgot-password failed:", err.message);
      }
    }
    // Same answer whether or not the account exists
    res.json({ ok: true });
  });

  app.post("/api/auth/reset-password", async (req, res) => {
    const parsed = z.object({ token: z.string().min(1), password: z.string().min(8) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Password must be at least 8 characters." });
    const { token, password } = parsed.data;
    const expired = () => res.status(400).json({ message: "This link has expired or was already used. Ask for a new one." });

    const claimed = jwt.decode(token) as { userId?: number } | null;
    const user = claimed?.userId ? await storage.getUserById(claimed.userId) : undefined;
    if (!user) return expired();
    try {
      const payload = jwt.verify(token, resetSecret(user.passwordHash)) as { userId: number; purpose?: string };
      if (payload.purpose !== "reset" || payload.userId !== user.id) return expired();
    } catch {
      return expired();
    }
    await storage.updateUserPassword(user.id, await hashPassword(password));
    const loginToken = jwt.sign({ userId: user.id }, JWT_SECRET, { expiresIn: "90d" });
    res.json({ token: loginToken, user: publicMe(user) });
  });

  // ── Profile ─────────────────────────────────────────────────────────────────
  app.get("/api/profile", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    const profile = await storage.getProfile(userId);
    res.json(profile ?? null);
  });

  app.put("/api/profile", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    try {
      const data = insertUserProfileSchema.omit({ userId: true }).partial().parse(req.body);
      const profile = await storage.upsertProfile(userId, data);
      await recalculateTargets(userId);
      res.json(profile);
    } catch (err: any) {
      res.status(400).json({ message: err.message });
    }
  });

  // ── Goals ───────────────────────────────────────────────────────────────────
  app.get("/api/goals", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    const goals = await storage.getGoals(userId);
    if (!goals.some(g => g.type === "strength" && g.exerciseId)) return res.json(goals);
    const best = new Map((await storage.getBestWeights(userId)).map(b => [b.exerciseId, b.bestGrams]));
    res.json(goals.map(g => g.type === "strength" && g.exerciseId ? { ...g, currentValue: best.get(g.exerciseId) ?? null } : g));
  });

  // Exercises a strength goal can track: everything the user has lifted, most-used first, with their best
  app.get("/api/goals/strength-options", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    const [bests, exercises] = await Promise.all([storage.getBestWeights(userId), storage.getExercises(userId)]);
    const nameOf = new Map(exercises.map(e => [e.id, e.name]));
    res.json(bests
      .filter(b => nameOf.has(b.exerciseId))
      .sort((a, b) => b.sets - a.sets)
      .map(b => ({ exerciseId: b.exerciseId, name: nameOf.get(b.exerciseId)!, bestGrams: b.bestGrams })));
  });

  app.post("/api/goals", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const userId = (req.user as any).id;
      const data = insertGoalSchema.omit({ userId: true }).parse(req.body);
      if (data.type === "strength" && data.exerciseId) {
        const owned = (await storage.getExercises(userId)).some(e => e.id === data.exerciseId);
        if (!owned) return res.status(400).json({ message: "Pick one of your exercises" });
        // Progress starts from the best lift so far
        const best = (await storage.getBestWeights(userId)).find(b => b.exerciseId === data.exerciseId);
        data.startValue = best?.bestGrams ?? 0;
      }
      const goal = await storage.createGoal({ ...data, userId });
      await recalculateTargets(userId);
      res.status(201).json(goal);
    } catch (err: any) {
      res.status(400).json({ message: err.message });
    }
  });

  app.patch("/api/goals/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    // Only these fields can be changed (never userId)
    const allowed = ["label", "targetValue", "unit", "deadline", "isActive", "notes", "exerciseId", "startValue"] as const;
    const patch: Record<string, unknown> = {};
    for (const k of allowed) if (k in (req.body ?? {})) patch[k] = req.body[k];
    if (patch.exerciseId != null) {
      const owned = (await storage.getExercises(userId)).some(e => e.id === Number(patch.exerciseId));
      if (!owned) return res.status(400).json({ message: "Pick one of your exercises" });
      const best = (await storage.getBestWeights(userId)).find(b => b.exerciseId === Number(patch.exerciseId));
      if (!("startValue" in patch)) patch.startValue = best?.bestGrams ?? 0;
    }
    const goal = await storage.updateGoal(Number(req.params.id), userId, patch as any);
    if (!goal) return res.sendStatus(404);
    await recalculateTargets(userId);
    res.json(goal);
  });

  app.delete("/api/goals/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    await storage.deleteGoal(Number(req.params.id), (req.user as any).id);
    res.sendStatus(204);
  });

  // ── AI coach ──────────────────────────────────────────────────────────────
  // Weekly check-in: rebuilds the whole plan (status, this week's actions, nutrition, training…)
  const coachCheckIn = async (req: Request, res: Response) => {
    if (!requireAuth(req, res)) return;
    try {
      const p = req.body?.preferences;
      const preferences = p && typeof p === "object" ? {
        experience:  ["beginner", "intermediate", "advanced"].includes(p.experience) ? p.experience : undefined,
        duration:    [30, 45, 60, 90].includes(Number(p.duration)) ? Number(p.duration) as 30 | 45 | 60 | 90 : undefined,
        equipment:   ["full_gym", "dumbbells_cables", "dumbbells_only", "bodyweight"].includes(p.equipment) ? p.equipment : undefined,
        limitations: typeof p.limitations === "string" ? p.limitations.slice(0, 500) : undefined,
      } : null;
      res.json(await runCheckIn((req.user as any).id, preferences));
    } catch (err: any) {
      if (!(err instanceof CoachError)) console.error("Coach check-in error:", err);
      res.status(err instanceof CoachError ? err.status : 500).json({ message: err instanceof CoachError ? err.message : "The coach couldn't finish the check-in. Please try again." });
    }
  };
  app.post("/api/coach/check-in", coachCheckIn);
  app.post("/api/goals/ai-analysis", coachCheckIn); // older app versions

  // Ask your coach: a reply plus optional changes, applied only when the user approves them
  app.post("/api/coach/ask", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const message = typeof req.body?.message === "string" ? req.body.message.trim().slice(0, 1000) : "";
    if (!message) return res.status(400).json({ message: "Type a question for your coach." });
    try {
      res.json(await askCoach((req.user as any).id, message));
    } catch (err: any) {
      if (!(err instanceof CoachError)) console.error("Coach ask error:", err);
      res.status(err instanceof CoachError ? err.status : 500).json({ message: err instanceof CoachError ? err.message : "The coach couldn't answer. Please try again." });
    }
  });

  app.delete("/api/coach/conversation", async (req, res) => {
    if (!requireAuth(req, res)) return;
    await clearConversation((req.user as any).id);
    res.sendStatus(204);
  });

  // Remember an approved or dismissed suggestion; approved ones go into the change history
  // with what's needed to undo them (the client performs the undo through the normal endpoints).
  app.post("/api/coach/resolve", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const { key, status, entry } = req.body ?? {};
    if (typeof key !== "string" || !key || key.length > 120 || (status !== "approved" && status !== "dismissed")) {
      return res.status(400).json({ message: "Invalid suggestion" });
    }
    let clean: { label: string; detail?: string; undo?: any } | undefined;
    if (entry && typeof entry.label === "string") {
      const undo = entry.undo && typeof entry.undo === "object" && JSON.stringify(entry.undo).length <= 20_000 ? entry.undo : undefined;
      clean = { label: entry.label.slice(0, 200), detail: typeof entry.detail === "string" ? entry.detail.slice(0, 300) : undefined, undo };
    }
    res.json(await resolveSuggestion((req.user as any).id, key, status, clean));
  });

  app.post("/api/coach/history/:id/undone", async (req, res) => {
    if (!requireAuth(req, res)) return;
    res.json(await markUndone((req.user as any).id, String(req.params.id).slice(0, 40)));
  });

  // Counts for this week's coach actions; `since` is the user's local check-in date
  app.get("/api/coach/progress", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const since = typeof req.query.since === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.since)
      ? req.query.since : new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);
    res.json(await weekProgress((req.user as any).id, since));
  });

  /**
   * GET /api/goals/ai-plan
   * Returns the last persisted AI coach plan for the user, or null.
   */
  app.get("/api/goals/ai-plan", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const plan = await storage.getAiCoachPlan((req.user as any).id);
    res.json(plan);
  });

  /**
   * POST /api/goals/ai-checkin
   * Lightweight quick check-in: returns a short status assessment.
   */
  app.post("/api/goals/ai-checkin", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;

    try {
      const [goals, measurements, foodSummary, currentTargets, targetHistory, adherence] = await Promise.all([
        storage.getGoals(userId),
        storage.getMeasurements(userId, 14),
        storage.getFoodLogSummary(userId, "1W"),
        storage.getNutritionTarget(userId),
        storage.getNutritionTargetHistory(userId, 10),
        storage.getNutritionAdherence(userId, 14),
      ]);

      const activeGoals = goals.filter(g => g.isActive);
      const today = new Date().toISOString().slice(0, 10);

      // Compute recent weight trend
      let trendText = "Insufficient data for trend.";
      if (measurements.length >= 2) {
        const newest = measurements[0];
        const oldest = measurements[measurements.length - 1];
        const days = (new Date(newest.date).getTime() - new Date(oldest.date).getTime()) / 86400000;
        if (days >= 7) {
          const changeLbs = (newest.weightGrams - oldest.weightGrams) / 453.592;
          const rate = (changeLbs / days) * 7;
          trendText = `Weight trend: ${rate >= 0 ? "+" : ""}${rate.toFixed(2)} lbs/week over ${Math.round(days)} days`;
        }
      }

      const loggedDays = foodSummary.filter(d => d.logged);
      const avgCal = loggedDays.length > 0
        ? Math.round(loggedDays.reduce((s, d) => s + d.calories, 0) / loggedDays.length)
        : null;

      const goalsText = activeGoals.length === 0
        ? "No active goals."
        : activeGoals.map(g => {
            const targetLbs = g.unit === "lbs" && g.targetValue ? (g.targetValue / 453.592).toFixed(1) : null;
            const deadline = g.deadline ? `deadline ${g.deadline}` : "no deadline";
            return `- "${g.label}" (${g.type}), target: ${targetLbs ? targetLbs + " lbs" : g.targetValue + " " + g.unit}, ${deadline}`;
          }).join("\n");

      const targetsText = currentTargets
        ? `Current daily targets: ${Math.round(currentTargets.calories)} kcal, ${Math.round(currentTargets.proteinG ?? 0)}g protein, ${Math.round(currentTargets.carbsG ?? 0)}g carbs, ${Math.round(currentTargets.fatG ?? 0)}g fat (source: ${currentTargets.source ?? "auto_calc"})`
        : "No nutrition targets set.";

      const historyText = targetHistory.length > 1
        ? "TARGET HISTORY (most recent first):\n" + targetHistory.map(t =>
            `  ${t.effectiveDate}: ${Math.round(t.calories)} kcal, ${Math.round(t.proteinG)}g P / ${Math.round(t.carbsG)}g C / ${Math.round(t.fatG)}g F (${t.source ?? "auto_calc"}${t.reason ? " — " + t.reason : ""})`
          ).join("\n")
        : "No prior target changes on record.";

      const adherenceText = adherence.periods.length > 0
        ? "TARGET ADHERENCE (last 14 days):\n" + adherence.periods.map(p =>
            `  ${p.startDate} to ${p.endDate} (target: ${Math.round(p.calories)} kcal): logged ${p.daysLogged} days, hit target (±10%) ${p.daysHit}/${p.daysLogged} days, avg intake ${p.avgCalories} kcal, ${p.avgProtein}g P / ${p.avgCarbs}g C / ${p.avgFat}g F`
          ).join("\n")
        : "No adherence data available.";

      const hasWeightGoal = activeGoals.some(g => g.type === "weight_loss" || g.type === "weight_gain");

      const checkinPrompt = `You are a fitness coach giving a brief weekly check-in. Today is ${today}.

ACTIVE GOALS:
${goalsText}

RECENT MEASUREMENTS:
${measurements.slice(0, 5).map(m => `  ${m.date}: ${(m.weightGrams / 453.592).toFixed(1)} lbs`).join("\n") || "  None"}

${trendText}

DIET (last 7 days): logged ${loggedDays.length}/7 days${avgCal ? `, avg ${avgCal} kcal/day` : ", no data"}.

${targetsText}

${historyText}

${adherenceText}

IMPORTANT CONTEXT FOR ADJUSTMENTS:
- Review the target history to understand what has already been tried.
- Check adherence data: if the user consistently missed a previous target, don't just set the same number again. If they hit their targets, the plan is working — only adjust if progress has stalled or the goal requires it.
- Consider the user's goal timeline (deadline) and current progress rate when deciding how aggressively to adjust.
- A user who was recently given new targets and IS hitting them does NOT need another adjustment — acknowledge their progress instead.

Return ONLY valid JSON (no markdown):
{
  "status": "on_track|behind|ahead",
  "headline": "1 sentence assessment",
  "observations": ["observation1", "observation2", "observation3"],
  "topAction": "Single most important thing to do this week"${hasWeightGoal ? `,
  "nutritionAdjustment": {
    "calories": <integer>,
    "proteinG": <integer grams>,
    "carbsG": <integer grams>,
    "fatG": <integer grams>,
    "reasoning": "1 sentence explaining adjustment — reference what changed vs previous targets and why"
  }` : ""}
}
${hasWeightGoal ? 'Include "nutritionAdjustment" only if the current targets need meaningful adjustment based on the goal, trend, AND adherence history. Omit the field entirely if targets are already appropriate or were recently adjusted and the user is complying.' : 'Do not include a nutritionAdjustment field.'}`;

      const apiKey2 = process.env.ANTHROPIC_API_KEY;
      if (!apiKey2) return res.status(500).json({ message: "AI service is not configured." });
      const client = new Anthropic({ apiKey: apiKey2 });
      const msg = await client.messages.create({
        model: "claude-sonnet-4-5",
        max_tokens: 800,
        messages: [{ role: "user", content: checkinPrompt }],
      });

      const rawText = (msg.content[0] as any).text ?? "";
      const stripped = rawText.replace(/```json\n?/g, "").replace(/```\n?/g, "").trim();
      const jsonStart = stripped.indexOf("{");
      const jsonEnd   = stripped.lastIndexOf("}");
      if (jsonStart === -1 || jsonEnd === -1) {
        return res.status(500).json({ message: "AI returned an unexpected response format." });
      }
      const checkin = JSON.parse(stripped.slice(jsonStart, jsonEnd + 1));
      res.json(checkin);
    } catch (err: any) {
      console.error("AI checkin error:", err?.message ?? err);
      res.status(500).json({ message: "Failed to generate check-in. Please try again." });
    }
  });

  // ── Measurements ────────────────────────────────────────────────────────────
  app.get("/api/measurements", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const limit = req.query.limit ? Number(req.query.limit) : 90;
    res.json(await storage.getMeasurements((req.user as any).id, limit));
  });

  app.post("/api/measurements", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const userId = (req.user as any).id;
      const data = insertBodyMeasurementSchema.omit({ userId: true }).parse(req.body);
      const m = await storage.createMeasurement({ ...data, userId });
      await recalculateTargets(userId);
      res.status(201).json(m);
    } catch (err: any) {
      res.status(400).json({ message: err.message });
    }
  });

  app.patch("/api/measurements/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const userId = (req.user as any).id;
      const data = insertBodyMeasurementSchema.omit({ userId: true }).partial().parse(req.body);
      const m = await storage.updateMeasurement(Number(req.params.id), userId, data);
      if (!m) return res.status(404).json({ message: "Measurement not found" });
      await recalculateTargets(userId);
      res.json(m);
    } catch (err: any) {
      res.status(400).json({ message: err.message });
    }
  });

  app.delete("/api/measurements/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    await storage.deleteMeasurement(Number(req.params.id), userId);
    await recalculateTargets(userId);
    res.sendStatus(204);
  });

  // ── Progress Photos ──────────────────────────────────────────────────────────
  const MAX_PROGRESS_PHOTO_BYTES = 5 * 1024 * 1024;
  // A photo's date: a real calendar day, not in the future (a day's slack for time zones)
  const photoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(d => {
    const t = Date.parse(d + "T00:00:00Z");
    return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === d
      && d >= "1950-01-01" && t <= Date.now() + 36 * 3600_000;
  }, "Pick a date that isn't in the future");

  app.get("/api/progress-photos", async (req, res) => {
    if (!requireAuth(req, res)) return;
    res.json(await storage.getProgressPhotos((req.user as any).id));
  });

  app.post("/api/progress-photos", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const userId = (req.user as any).id;
      const data = insertProgressPhotoSchema.omit({ userId: true }).extend({ date: photoDate }).parse(req.body);
      if (data.imageData.length > MAX_PROGRESS_PHOTO_BYTES) {
        return res.status(413).json({ message: "Image too large" });
      }
      const p = await storage.createProgressPhoto({ ...data, userId });
      res.status(201).json(p);
    } catch (err: any) {
      res.status(400).json({ message: err.message });
    }
  });

  /** PATCH /api/progress-photos/:id { date } — set the day the photo was taken. */
  app.patch("/api/progress-photos/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const parsed = z.object({ date: photoDate }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? "Invalid date" });
    const p = await storage.updateProgressPhotoDate(Number(req.params.id), (req.user as any).id, parsed.data.date);
    if (!p) return res.sendStatus(404);
    res.json(p);
  });

  app.delete("/api/progress-photos/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    await storage.deleteProgressPhoto(Number(req.params.id), userId);
    res.sendStatus(204);
  });

  // ── Food Search / Barcode / Vision ──────────────────────────────────────────
  app.get("/api/food/search", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const q = req.query.q as string;
    // FatSecret is primary; USDA + OFF fill gaps when results are thin
    const typeFilter = (req.query.type as string) || "all";
    if (!q || q.length < 2) return res.json([]);

    const ql = q.toLowerCase();

    // Foods this user has logged before — boosted to the top of their results
    // so items they (or others) already added are easy to find again.
    const userFoodIds = await storage.getUserFoodItemIds((req.user as any).id);

    // ── Helpers ──────────────────────────────────────────────────────────────

    /** Strip punctuation, lowercase, collapse spaces */
    function normName(s: string): string {
      return (s || "").toLowerCase().replace(/[^a-z0-9\s]/g, "").replace(/\s+/g, " ").trim();
    }

    /** Words longer than 2 chars from a normalized name */
    function wordSet(s: string): Set<string> {
      return new Set(normName(s).split(" ").filter(w => w.length > 2));
    }

    /** Jaccard-style word overlap — how similar are two item names? (0–1) */
    function nameSimilarity(a: string, b: string): number {
      const wa = wordSet(a);
      const wb = wordSet(b);
      if (!wa.size || !wb.size) return 0;
      let common = 0;
      for (const w of wa) if (wb.has(w)) common++;
      return common / Math.max(wa.size, wb.size);
    }

    /** How many extra nutrition fields does an item have? (0–3) */
    function nutritionScore(item: any): number {
      return (item.fiberG   != null ? 1 : 0)
           + (item.sodiumMg != null ? 1 : 0)
           + (item.sugarG   != null ? 1 : 0);
    }

    /** Patch missing fiber/sodium/sugar from `donor` into `base` */
    function mergeNutrition(base: any, donor: any): any {
      return {
        ...base,
        fiberG:   base.fiberG   ?? donor.fiberG,
        sodiumMg: base.sodiumMg ?? donor.sodiumMg,
        sugarG:   base.sugarG   ?? donor.sugarG,
      };
    }

    /**
     * Fuse a flat list of items from all sources into deduplicated, enriched results.
     * Items that are clearly the same food (same brand + ≥80% word overlap in name)
     * are collapsed into one entry that carries the most complete nutrition data.
     * O(n²) — fine for n ≤ ~150.
     */
    function fuseItems(items: any[]): any[] {
      const used = new Set<number>();
      const results: any[] = [];

      for (let i = 0; i < items.length; i++) {
        if (used.has(i)) continue;
        used.add(i);

        // Start with this item as the group representative
        let best = items[i];

        for (let j = i + 1; j < items.length; j++) {
          if (used.has(j)) continue;
          const other = items[j];

          // Different brands → definitely different foods
          const ba = normName(best.brand  || best.brandOwner  || "");
          const bb = normName(other.brand || other.brandOwner || "");
          if (ba && bb && ba !== bb) continue;

          // Name must overlap ≥ 80% to be considered the same item
          if (nameSimilarity(best.name, other.name) < 0.80) continue;

          // Same item — merge: pick the base with better nutrition, patch gaps from the other
          used.add(j);
          if (nutritionScore(other) > nutritionScore(best)) {
            best = mergeNutrition(other, best); // other has more data, use as base
          } else {
            best = mergeNutrition(best, other); // best has more (or equal) data, keep as base
          }
        }

        results.push(best);
      }
      return results;
    }

    // ── Restaurant brand detection (needed for scoring + API selection) ─────────
    const RESTAURANT_BRANDS: [RegExp, string][] = [
      [/chick[\s-]*fil[\s-]*a/i,   "chick-fil-a"],
      [/mcdonald/i,                "mcdonalds"],
      [/burger\s*king/i,           "burger-king"],
      [/wendy/i,                   "wendys"],
      [/taco\s*bell/i,             "taco-bell"],
      [/\bsubway\b/i,              "subway"],
      [/chipotle/i,                "chipotle"],
      [/panera/i,                  "panera"],
      [/starbucks/i,               "starbucks"],
      [/dunkin/i,                  "dunkin-donuts"],
      [/domino/i,                  "dominos-pizza"],
      [/pizza\s*hut/i,             "pizza-hut"],
      [/little\s*caesars?/i,       "little-caesars"],
      [/\bkfc\b/i,                 "kfc"],
      [/popeyes/i,                 "popeyes"],
      [/five\s*guys/i,             "five-guys"],
      [/shake\s*shack/i,           "shake-shack"],
      [/whataburger/i,             "whataburger"],
      [/in[\s-]*n[\s-]*out/i,      "in-n-out-burger"],
      [/\bsonic\b/i,               "sonic"],
      [/\barby/i,                  "arbys"],
      [/dairy\s*queen/i,           "dairy-queen"],
      [/chili'?s/i,                "chilis"],
      [/applebee'?s/i,             "applebees"],
      [/olive\s*garden/i,          "olive-garden"],
      [/red\s*lobster/i,           "red-lobster"],
      [/raising\s*cane/i,          "raising-canes"],
      [/\bcanes\b/i,               "raising-canes"],
      [/wingstop/i,                "wingstop"],
      [/panda\s*express/i,         "panda-express"],
      [/\bpanerabread\b/i,         "panera"],
      [/jimmy\s*john/i,            "jimmy-johns"],
      [/jersey\s*mike/i,           "jersey-mikes"],
      [/firehouse/i,               "firehouse-subs"],
      [/\bchilis\b/i,              "chilis"],
    ];
    const matchedBrand    = RESTAURANT_BRANDS.find(([rx]) => rx.test(q));
    const isRestaurant    = typeFilter === "restaurant" || !!matchedBrand;
    const brandSlug       = matchedBrand?.[1] ?? q;
    // Normalized brand slug for item-level brand matching (e.g. "chickfila")
    const matchedBrandNorm = matchedBrand ? normName(matchedBrand[1]) : null;

    // For restaurant queries, strip the brand name from the USDA/FatSecret query
    // so "chick-fil-a spicy chicken sandwich" → searches for "spicy chicken sandwich"
    // This prevents USDA tokenizing "chick" and returning "Chick Peas" etc.
    const foodOnlyQuery = matchedBrand
      ? q.replace(matchedBrand[0], "").replace(/\s+/g, " ").trim() || q
      : q;

    // ── Scoring helpers (defined early so they can also rank local-cache results) ─
    const queryWords = wordSet(q);

    /**
     * Relevance score — lower = better (used for sort).
     *
     * Tier -1 (score -1 to 0): item's brand matches the restaurant named in query
     *                           e.g. searching "chick-fil-a sandwich" → Chick-fil-A items first
     * Tier  0 (score  0 to 1): ALL query words found in item brand+name
     * Tier  1 (score  1 to 2): ≥ 67% of query words matched
     * Tier  2 (score  2 to 3): ≥ 50% of query words matched
     * Tier  3 (score  3 to 4): < 50% matched (barely relevant)
     */
    function relevanceScore(item: any): number {
      const brandNorm = normName(item.brand || item.brandOwner || "");
      const nameNorm  = normName(item.name  || "");
      const qNorm     = normName(q);
      const qWords    = wordSet(qNorm);
      const itemWords = new Set([...wordSet(brandNorm), ...wordSet(nameNorm)]);
      const sim       = nameSimilarity(brandNorm + " " + nameNorm, qNorm);

      // Foods the user has eaten before, surface them ahead of equally-relevant
      // items they've never logged — they're the most likely match.
      const ownBoost = item.id && userFoodIds.has(item.id) ? -0.5 : 0;

      // Tier -1: restaurant brand exact match — always first
      if (matchedBrandNorm && brandNorm) {
        if (brandNorm.replace(/\s/g, "").includes(matchedBrandNorm.replace(/\s/g, "")) ||
            matchedBrandNorm.replace(/\s/g, "").includes(brandNorm.replace(/\s/g, ""))) {
          return -1 + (1 - sim) * 0.9 + ownBoost;
        }
      }

      let matches = 0;
      for (const w of qWords) if (itemWords.has(w)) matches++;
      const ratio = qWords.size > 0 ? matches / qWords.size : 0;

      if (ratio >= 1.0)  return 0 + (1 - sim) * 0.9 + ownBoost;
      if (ratio >= 0.67) return 1 + (1 - sim) * 0.9 + ownBoost;
      if (ratio >= 0.5)  return 2 + (1 - sim) * 0.9 + ownBoost;
      return 3 + (1 - ratio) - nutritionScore(item) * 0.01 + ownBoost;
    }

    // For restaurant queries, filter on food-only words (brand stripped out).
    // e.g. "chick-fil-a spicy chicken sandwich" → filterWords = {"spicy","chicken","sandwich"}
    // This stops USDA stemming ("chicken"→"chick") from leaking "Chick Peas" into results.
    const filterWords = (isRestaurant && foodOnlyQuery)
      ? wordSet(foodOnlyQuery)
      : queryWords;

    /**
     * Relevance filter — require ≥ 50% of filterWords to appear in item name+brand.
     * Restaurant-brand items (e.g. Chick-fil-A) always pass so they are never dropped.
     */
    function isRelevant(item: any): boolean {
      if (filterWords.size < 2) return true;

      // Always keep items from the matched restaurant brand
      if (matchedBrandNorm) {
        const b = normName(item.brand || item.brandOwner || "").replace(/\s/g, "");
        const mn = matchedBrandNorm.replace(/\s/g, "");
        if (b && (b.includes(mn) || mn.includes(b))) return true;
      }

      const nameWords = wordSet(item.name  || "");
      // For relevance, only check the item NAME (not brand) so "Goya — Chick Peas" can't
      // sneak through on a brand word accidentally overlapping a query word.
      let matches = 0;
      for (const w of filterWords) if (nameWords.has(w)) matches++;
      return (matches / filterWords.size) >= 0.5;
    }

    // 1. Local DB cache
    // For restaurant queries always skip early-return and hit external APIs —
    // the local cache may have unrelated items (e.g. "Chick Peas" cached from
    // a previous search for "chick") that would flood the results.
    const local = await storage.searchFoodItems(q, isRestaurant ? foodOnlyQuery : undefined);
    if (!isRestaurant && local.length >= 10) {
      const scored = local
        .filter(isRelevant)
        .sort((a: any, b: any) => relevanceScore(a) - relevanceScore(b));
      return res.json(scored.slice(0, 30));
    }

    // 2. All external APIs in parallel
    // For restaurant queries use foodOnlyQuery (brand name stripped) for USDA/CalorieNinjas
    // to avoid noise like "Chick Peas" when searching "chick-fil-a chicken sandwich".
    // OFF text search always gets the full query because it handles brand+food combos well.
    const apiQuery = isRestaurant ? foodOnlyQuery : q;
    const [usda, fs, cn, off, offBrand] = await Promise.all([
      searchUSDA(apiQuery, isRestaurant ? 40 : 25, isRestaurant),
      searchFatSecret(q, 20),           // FatSecret handles brand names well — keep full query
      searchCalorieNinjas(apiQuery, 15),
      // OFF Meilisearch: always run with full query to fill any gaps in USDA/FatSecret;
      // for restaurants also add a food-only search to catch items not indexed under the brand
      searchOFF(q, isRestaurant ? 30 : 25),
      isRestaurant ? searchBrandOFF(brandSlug, 30) : Promise.resolve([]),
    ]);

    console.log(`[food/search] q="${q}" isRestaurant=${isRestaurant} brandSlug="${brandSlug}" | usda=${usda.length} fs=${fs.length} cn=${cn.length} off=${off.length} offBrand=${offBrand.length} local=${local.length}`);

    // 3. Fuse all sources — full-nutrition sources first so they become the base
    const allExternal = [...usda, ...cn, ...off, ...offBrand, ...fs];
    const fused = fuseItems([...local, ...allExternal]);

    // 4. Filter (≥50% word match) then sort by relevance score
    const relevant = fused
      .filter(isRelevant)
      .sort((a, b) => relevanceScore(a) - relevanceScore(b));

    res.json(relevant.slice(0, 30));
  });

  // FatSecret Premier autocomplete — returns up to 8 name suggestions for the search bar
  app.get("/api/food/autocomplete", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const q = String(req.query.q ?? "").trim();
    if (q.length < 2) return res.json([]);
    const suggestions = await autocompleteFatSecret(q, 8);
    res.json(suggestions);
  });

  app.get("/api/food/barcode/:code", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const code = req.params.code;

    // Check cache
    const cached = await storage.getFoodItemByBarcode(code);
    if (cached) return res.json(cached);

    // Try Open Food Facts first, then FatSecret Premier as fallback
    let data = await lookupBarcode(code);
    let source = "openfoodfacts";
    if (!data) {
      data = await lookupBarcodeFS(code);
      source = "fatsecret";
    }
    if (!data) return res.status(404).json({ message: "Product not found" });

    // Cache it
    const item = await storage.createFoodItem({
      barcode: code,
      name: data.name,
      brand: data.brand,
      servingSizeG: data.servingSizeG,
      servingUnit: data.servingUnit,
      calories: data.calories,
      proteinG: data.proteinG,
      carbsG: data.carbsG,
      fatG: data.fatG,
      fiberG: data.fiberG,
      sodiumMg: data.sodiumMg,
      sugarG: data.sugarG,
      source,
    });
    res.json(item);
  });

  app.post("/api/food/scan-label", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const { imageBase64, mediaType } = req.body;
    if (!imageBase64 || !mediaType) return res.status(400).json({ message: "imageBase64 and mediaType required" });

    const result = await parseNutritionLabel(imageBase64, mediaType);
    if (!result) return res.status(422).json({ message: "Could not parse nutrition label" });
    res.json(result);
  });

  // Natural-language meal logging: "2 eggs, toast with butter, black coffee"
  // → structured food items with estimated macros for the user to review.
  app.post("/api/food/parse-text", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
    if (!text) return res.status(400).json({ message: "text required" });
    if (text.length > 1000) return res.status(400).json({ message: "text too long" });
    const items = await parseMealText(text);
    if (items === null) return res.status(422).json({ message: "Could not understand that meal" });
    res.json({ items });
  });

  // Plated-meal photo → estimated food items (visual portion estimation).
  app.post("/api/food/parse-photo", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const { imageBase64, mediaType } = req.body;
    if (!imageBase64 || !mediaType) return res.status(400).json({ message: "imageBase64 and mediaType required" });
    const items = await parseMealPhoto(imageBase64, mediaType);
    if (items === null) return res.status(422).json({ message: "Could not read that photo" });
    res.json({ items });
  });

  app.get("/api/food/recent", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const items = await storage.getRecentFoodItems((req.user as any).id, 20);
    res.json(items);
  });

  app.get("/api/food/items/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    let item = await storage.getFoodItemById(Number(req.params.id));
    if (!item) return res.sendStatus(404);

    // If any optional nutrition fields are missing, try to enrich from OFF silently.
    // The enriched fields are persisted so subsequent opens are instant.
    if (item.fiberG == null || item.sodiumMg == null || item.sugarG == null ||
        item.saturatedFatG == null || item.cholesterolMg == null || item.potassiumMg == null ||
        item.calciumMg == null || item.ironMg == null) {
      try {
        const patch = await enrichMissingNutrition(item);
        if (Object.keys(patch).length > 0) {
          const updated = await storage.updateFoodItem(item.id, patch);
          if (updated) item = updated;
          console.log(`[food/enrich] id=${item.id} "${item.name}" patched:`, patch);
        }
      } catch (err: any) {
        // Non-fatal — return whatever we have
        console.warn(`[food/enrich] id=${item.id} failed:`, err?.message ?? err);
      }
    }

    res.json(item);
  });

  app.post("/api/food/items", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const data = insertFoodItemSchema.parse(req.body);
      // Pool user-submitted foods into shared records instead of creating
      // near-duplicates every time the same item is scanned/entered again.
      const existing = await storage.findSimilarFoodItem(data.name, data.brand);
      if (existing) return res.json(existing);
      const item = await storage.createFoodItem(data);
      res.status(201).json(item);
    } catch (err: any) {
      res.status(400).json({ message: err.message });
    }
  });

  // ── Saved Meals ─────────────────────────────────────────────────────────────
  app.get("/api/meals", async (req, res) => {
    if (!requireAuth(req, res)) return;
    res.json(await storage.getMeals((req.user as any).id));
  });

  app.post("/api/meals", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const userId = (req.user as any).id;
      const { name, description, ingredients } = req.body;
      if (!name || !Array.isArray(ingredients) || ingredients.length === 0)
        return res.status(400).json({ message: "name and ingredients[] required" });
      const meal = await storage.createMeal({ userId, name, description }, ingredients);
      res.status(201).json(meal);
    } catch (err: any) {
      res.status(400).json({ message: err.message });
    }
  });

  app.get("/api/meals/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const meal = await storage.getMeal(Number(req.params.id), (req.user as any).id);
    if (!meal) return res.sendStatus(404);
    res.json(meal);
  });

  app.patch("/api/meals/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const userId = (req.user as any).id;
      const { name, description, ingredients } = req.body;
      const meal = await storage.updateMeal(Number(req.params.id), userId, { name, description }, ingredients);
      if (!meal) return res.sendStatus(404);
      res.json(meal);
    } catch (err: any) {
      res.status(400).json({ message: err.message });
    }
  });

  app.delete("/api/meals/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    await storage.deleteMeal(Number(req.params.id), (req.user as any).id);
    res.sendStatus(204);
  });

  // Log all ingredients of a saved meal to the food log
  app.post("/api/meals/:id/log", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const userId = (req.user as any).id;
      const mealId = Number(req.params.id);
      const { date, mealType } = req.body;
      if (!date || !mealType) return res.status(400).json({ message: "date and mealType required" });
      const entries = await storage.logMeal(mealId, userId, date, mealType);
      res.status(201).json(entries);
    } catch (err: any) {
      res.status(400).json({ message: err.message });
    }
  });

  // ── Food Log ────────────────────────────────────────────────────────────────
  // Must be before /api/food-log so Express doesn't treat "summary" as an :id
  app.get("/api/food-log/summary", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const period = (req.query.period as string) ?? "1M";
    res.json(await storage.getFoodLogSummary((req.user as any).id, period));
  });

  app.get("/api/food-log", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const date = (req.query.date as string) || new Date().toLocaleDateString("en-CA");
    res.json(await storage.getFoodLog((req.user as any).id, date));
  });

  app.post("/api/food-log", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const userId = (req.user as any).id;
      const data = insertFoodLogSchema.omit({ userId: true }).parse(req.body);
      if (data.mealType === FASTED_MEAL) return res.status(400).json({ message: "Invalid meal type" });
      const entry = await storage.createFoodLogEntry({ ...data, userId });
      res.status(201).json(entry);
    } catch (err: any) {
      res.status(400).json({ message: err.message });
    }
  });

  // Mark (POST) or unmark (DELETE) a day as one the user really didn't eat anything.
  // Without the mark, a day with nothing logged is treated as missed logging.
  app.post("/api/food-log/fasted", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const date = typeof req.body?.date === "string" ? req.body.date : "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ message: "date required (YYYY-MM-DD)" });
    const result = await storage.markFastedDay((req.user as any).id, date);
    if (result === "has_food") return res.status(409).json({ message: "There's food logged on this day. Remove it first." });
    res.json({ date, fasted: true });
  });
  app.delete("/api/food-log/fasted", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const date = typeof req.query.date === "string" ? req.query.date : "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ message: "date required (YYYY-MM-DD)" });
    await storage.clearFastedDay((req.user as any).id, date);
    res.json({ date, fasted: false });
  });

  // Batch-log AI-parsed meal items (from /parse-text or /parse-photo) after the
  // user reviews them. Each item is saved as a cached food (source "ai") and a
  // log entry with servings = 1 (macros already represent the amount eaten).
  app.post("/api/food-log/quick", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const userId = (req.user as any).id;
      const { date, mealType, items } = req.body as { date?: string; mealType?: string; items?: ParsedMealItem[] };
      const MEAL_TYPES = ["breakfast", "lunch", "dinner", "snack"];
      if (!date || !mealType || !MEAL_TYPES.includes(mealType))
        return res.status(400).json({ message: "date and valid mealType required" });
      if (!Array.isArray(items) || items.length === 0)
        return res.status(400).json({ message: "items[] required" });

      const created = [];
      for (const it of items) {
        const calories = Math.round(Number(it.calories) || 0);
        if (!it.name || calories <= 0) continue;
        const num = (v: any) => Math.max(0, Math.round((Number(v) || 0) * 10) / 10);
        const foodItem = await storage.createFoodItem({
          name: String(it.name),
          brand: it.brand || undefined,
          servingSizeG: Math.max(1, Math.round(Number(it.servingSizeG) || 100)),
          servingUnit: it.quantity ? String(it.quantity) : "1 serving",
          calories,
          proteinG: num(it.proteinG),
          carbsG: num(it.carbsG),
          fatG: num(it.fatG),
          fiberG: it.fiberG != null ? num(it.fiberG) : undefined,
          sodiumMg: it.sodiumMg != null ? Math.round(Number(it.sodiumMg) || 0) : undefined,
          sugarG: it.sugarG != null ? num(it.sugarG) : undefined,
          source: "ai",
        });
        const entry = await storage.createFoodLogEntry({
          userId,
          date,
          mealType,
          foodItemId: foodItem.id,
          foodName: foodItem.name,
          servings: 1,
          caloriesActual: calories,
          proteinActual: num(it.proteinG),
          carbsActual: num(it.carbsG),
          fatActual: num(it.fatG),
          fiberActual: it.fiberG != null ? num(it.fiberG) : undefined,
        });
        created.push(entry);
      }
      if (created.length === 0) return res.status(422).json({ message: "No valid items to log" });
      res.status(201).json(created);
    } catch (err: any) {
      res.status(400).json({ message: err.message });
    }
  });

  app.patch("/api/food-log/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const entry = await storage.updateFoodLogEntry(Number(req.params.id), (req.user as any).id, req.body);
    if (!entry) return res.sendStatus(404);
    res.json(entry);
  });

  app.delete("/api/food-log/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    await storage.deleteFoodLogEntry(Number(req.params.id), (req.user as any).id);
    res.sendStatus(204);
  });

  app.get("/api/food-log/history", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    const days = Math.min(Math.max(parseInt(req.query.days as string) || 30, 7), 730);
    const now = new Date();
    // `days` + 1 days: the server's clock (UTC) can be a day ahead of the user's
    const from = new Date(now); from.setDate(from.getDate() - days);
    const totals = new Map((await storage.getDailyFoodTotals(userId, from.toISOString().slice(0, 10), now.toISOString().slice(0, 10))).map(t => [t.date, t]));
    const rows: { date: string; calories: number; protein: number; carbs: number; fat: number; logged: boolean }[] = [];
    for (let i = days; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      const dateStr = d.toISOString().slice(0, 10);
      const t = totals.get(dateStr);
      // `logged` is false when nothing was logged: that day is "missed", not 0 calories
      rows.push({
        date: dateStr,
        calories: Math.round(t?.calories ?? 0),
        protein: Math.round(t?.protein ?? 0),
        carbs: Math.round(t?.carbs ?? 0),
        fat: Math.round(t?.fat ?? 0),
        logged: !!t,
      });
    }
    res.json(rows);
  });

  // ── Targets ─────────────────────────────────────────────────────────────────
  const DEFAULT_CREATINE_G = 5;
  /** Current targets plus the creatine goal and whether they're automatic or set by the user. */
  async function targetsResponse(userId: number) {
    const [target, creatineG] = await Promise.all([storage.getNutritionTarget(userId), storage.getSupplementGoal(userId, "creatine")]);
    if (!target) return null;
    return { ...target, creatineG: creatineG ?? DEFAULT_CREATINE_G, isAuto: target.source === "auto_calc" };
  }

  app.get("/api/targets", async (req, res) => {
    if (!requireAuth(req, res)) return;
    res.json(await targetsResponse((req.user as any).id));
  });

  // "Use automatic targets": recalculate from profile, weight and goal, replacing the user's own numbers
  app.post("/api/targets/recalculate", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    const ok = await recalculateTargets(userId, { force: true });
    if (!ok) return res.status(400).json({ message: "Add your height, birth date and a weigh-in first, so we can calculate targets." });
    res.json(await targetsResponse(userId));
  });

  // Partial update of nutrition targets — used by the dashboard to let the user
  // customize their water goal (and, in the future, any other macro target)
  // without having to recompute via the goal engine.
  app.patch("/api/targets", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const userId = (req.user as any).id;
      const existing = await storage.getNutritionTarget(userId);
      // Sensible upper limits so a typo can't set a 50,000 kcal goal
      const limits = { calories: 10000, proteinG: 1000, carbsG: 1500, fatG: 600, waterMl: 10000 } as const;
      const allowed = Object.keys(limits) as (keyof typeof limits)[];
      const patch: Record<string, number> = {};
      for (const key of allowed) {
        const val = (req.body as Record<string, unknown>)[key];
        if (typeof val === "number" && Number.isFinite(val) && val >= 0) {
          if (val > limits[key]) return res.status(400).json({ message: `${key} is too high` });
          patch[key] = Math.round(val);
        }
      }
      const creatine = (req.body as Record<string, unknown>).creatineG;
      if (creatine !== undefined) {
        if (typeof creatine !== "number" || !Number.isFinite(creatine) || creatine < 0 || creatine > 50)
          return res.status(400).json({ message: "Creatine goal must be between 0 and 50 g" });
        await storage.setSupplementGoal(userId, "creatine", Math.round(creatine * 10) / 10);
        // Only the creatine goal changed: leave nutrition targets (and whether they're automatic) alone
        if (Object.keys(patch).length === 0 && existing) return res.json(await targetsResponse(userId));
      }
      const source = req.body.__source === "coach" ? "coach" : "manual";
      const reason = typeof req.body.__reason === "string" ? req.body.__reason.slice(0, 300) : undefined;
      const merged = {
        effectiveDate: new Date().toISOString().slice(0, 10),
        calories: existing?.calories ?? 2200,
        proteinG: existing?.proteinG ?? 150,
        carbsG:   existing?.carbsG   ?? 220,
        fatG:     existing?.fatG     ?? 70,
        waterMl:  existing?.waterMl  ?? 2500,
        ...patch,
        source,
        reason: reason ?? null,
      };
      await storage.upsertNutritionTarget(userId, merged);
      res.json(await targetsResponse(userId));
    } catch (err: any) {
      res.status(400).json({ message: err.message });
    }
  });

  app.get("/api/targets/history", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const userId = (req.user as any).id;
      const history = await storage.getNutritionTargetHistory(userId, 20);
      res.json(history);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // ── Adaptive TDEE ─────────────────────────────────────────────────────────
  // Live energy-expenditure breakdown for the dashboard: the measured TDEE
  // (back-solved from intake + weight trend) alongside the formula estimate,
  // plus which one is currently driving the user's calorie target.
  async function computeTdee(userId: number) {
    const [profile, latest, intake, weightRows] = await Promise.all([
      storage.getProfile(userId),
      storage.getLatestMeasurement(userId),
      storage.getDailyCalorieTotals(userId, 28),
      storage.getMeasurements(userId, 60),
    ]);

    // Formula estimate (needs profile + a weight)
    let formulaTdee: number | null = null;
    let bmr: number | null = null;
    const activityLevel = (profile?.activityLevel as ActivityLevel) ?? "moderate";
    const sex = (profile?.sex as Sex) ?? "male";
    if (profile?.birthDate && profile?.heightCm && latest) {
      const age = getAgeFromBirthDate(profile.birthDate);
      bmr = Math.round(calculateBMR(
        latest.weightGrams / 1000,
        profile.heightCm,
        age,
        sex,
      ));
      formulaTdee = calculateTDEE(bmr, activityLevel);
    }

    const adaptive: AdaptiveTDEEResult | null = estimateAdaptiveTDEE({
      intake,
      weights: weightRows.map(w => ({ date: String(w.date).slice(0, 10), weightKg: w.weightGrams / 1000 })),
    });

    let tdee: number | null = formulaTdee;
    let method: "formula" | "adaptive" | "blended" = "formula";
    let blendWeight: number | null = null;

    if (adaptive && formulaTdee) {
      const w = adaptive.confidence === "high" ? 1.0
              : adaptive.confidence === "medium" ? 0.6
              : 0.3;
      tdee = Math.round(formulaTdee * (1 - w) + adaptive.tdee * w);
      method = w === 1.0 ? "adaptive" : "blended";
      blendWeight = w;
    } else if (adaptive) {
      tdee = adaptive.tdee;
      method = "adaptive";
    }

    return {
      method,
      tdee,
      formulaTdee,
      bmr,
      activityLevel,
      sex,
      adaptive,
      blendWeight,
      updatedAt: profile?.tdeeUpdatedAt ?? null,
    };
  }
  app.get("/api/tdee", async (req, res) => {
    if (!requireAuth(req, res)) return;
    res.json(await computeTdee((req.user as any).id));
  });

  // ── Water ───────────────────────────────────────────────────────────────────
  app.get("/api/water/history", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const days = Math.min(Math.max(parseInt(req.query.days as string) || 30, 7), 365);
    res.json(await storage.getWaterHistory((req.user as any).id, days));
  });

  app.get("/api/water", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const date = (req.query.date as string) || new Date().toLocaleDateString("en-CA");
    res.json(await storage.getWaterLog((req.user as any).id, date));
  });

  app.post("/api/water", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const userId = (req.user as any).id;
      const data = insertWaterLogSchema.omit({ userId: true }).parse(req.body);
      const entry = await storage.createWaterEntry({ ...data, userId });
      res.status(201).json(entry);
    } catch (err: any) {
      res.status(400).json({ message: err.message });
    }
  });

  app.patch("/api/water/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const { loggedAt } = req.body;
    const patch: { loggedAt?: Date } = {};
    if (loggedAt) patch.loggedAt = new Date(loggedAt);
    const entry = await storage.updateWaterEntry(Number(req.params.id), (req.user as any).id, patch);
    if (!entry) return res.sendStatus(404);
    res.json(entry);
  });

  app.delete("/api/water/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    await storage.deleteWaterEntry(Number(req.params.id), (req.user as any).id);
    res.sendStatus(204);
  });

  // ── Supplements ─────────────────────────────────────────────────────────────
  app.get("/api/supplements", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const date = (req.query.date as string) || new Date().toLocaleDateString("en-CA");
    res.json(await storage.getSupplementLog((req.user as any).id, date));
  });

  app.post("/api/supplements", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const userId = (req.user as any).id;
      const data = insertSupplementLogSchema.omit({ userId: true }).parse(req.body);
      if (data.supplement.startsWith("goal:")) return res.status(400).json({ message: "Invalid supplement" });
      const entry = await storage.createSupplementEntry({ ...data, userId });
      res.status(201).json(entry);
    } catch (err: any) {
      res.status(400).json({ message: err.message });
    }
  });

  app.delete("/api/supplements/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    await storage.deleteSupplementEntry(Number(req.params.id), (req.user as any).id);
    res.sendStatus(204);
  });

  app.get("/api/supplements/history", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const days = Math.min(Math.max(parseInt(req.query.days as string) || 30, 7), 365);
    const sup  = (req.query.supplement as string) || "creatine";
    res.json(await storage.getSupplementHistory((req.user as any).id, days, sup));
  });

  // ── Exercises ───────────────────────────────────────────────────────────────
  app.get("/api/exercises", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const { muscle, search } = req.query as Record<string, string>;
    res.json(await storage.getExercises((req.user as any).id, muscle, search));
  });

  app.post("/api/exercises", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const userId = (req.user as any).id;
      const data = insertExerciseSchema.parse({ ...req.body, userId, isCustom: true });
      const exercise = await storage.createExercise(data);
      res.status(201).json(exercise);
    } catch (err: any) {
      res.status(400).json({ message: err.message });
    }
  });

  // ── Exercises with logged data (must be before /:id to avoid route conflict) ──
  app.get("/api/exercises/logged-ids", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const ids = await storage.getLoggedExerciseIds((req.user as any).id);
    res.json(ids);
  });

  // Bulk last-weight lookup — ?ids=1,2,3
  app.get("/api/exercises/last-weights", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const raw = String(req.query.ids ?? "");
    const ids = raw.split(",").map(Number).filter(n => n > 0);
    const weights = await storage.getLastWeightsForExercises((req.user as any).id, ids);
    res.json(weights);
  });

  app.get("/api/exercises/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const exercise = await storage.getExerciseById(Number(req.params.id));
    if (!exercise) return res.sendStatus(404);
    res.json(exercise);
  });

  app.get("/api/exercises/:id/previous-sets", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const sets = await storage.getPreviousWorkoutSets((req.user as any).id, Number(req.params.id));
    res.json(sets);
  });

  // WorkoutX GIFs require an X-WorkoutX-Key header to fetch the image bytes,
  // which an <Image> tag can't attach (and the key must never reach the client).
  // Any cached URL on this domain is routed through our own proxy instead.
  const WORKOUTX_GIF_BASE = "https://api.workoutxapp.com";

  // Return cached gifUrl + instructions, or fetch-and-cache if missing
  app.get("/api/exercises/:id/gif", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const id = Number(req.params.id);
    const exercise = await storage.getExerciseById(id);
    if (!exercise) return res.sendStatus(404);

    const toClientUrl = (url: string) =>
      url.startsWith(WORKOUTX_GIF_BASE) ? `/api/exercises/${id}/gif-image` : url;

    // Serve from cache
    if (exercise.gifUrl) {
      return res.json({ gifUrl: toClientUrl(exercise.gifUrl), instructions: exercise.instructions ?? [] });
    }

    // Lazy-fetch (exercises-gifs repo → WorkoutX → free-exercise-db), then cache
    const media = await fetchExerciseGif(exercise.name, exercise.equipment);
    if (media) {
      await storage.updateExerciseGifUrl(id, media.gifUrl, media.instructions);
      return res.json({ gifUrl: toClientUrl(media.gifUrl), instructions: media.instructions });
    }

    res.json({ gifUrl: null, instructions: [] });
  });

  // Proxies WorkoutX GIF bytes server-side (auth header never reaches the client).
  // No requireAuth: exercise GIFs are generic, non-sensitive media, same as the
  // previously-public free-exercise-db URLs this replaces for <Image> tags.
  app.get("/api/exercises/:id/gif-image", async (req, res) => {
    const id = Number(req.params.id);
    const exercise = await storage.getExerciseById(id);
    if (!exercise?.gifUrl) return res.sendStatus(404);

    if (!exercise.gifUrl.startsWith(WORKOUTX_GIF_BASE)) {
      return res.redirect(exercise.gifUrl);
    }

    const apiKey = process.env.WORKOUTX_API_KEY;
    if (!apiKey) return res.sendStatus(404);

    try {
      const upstream = await fetch(exercise.gifUrl, { headers: { "X-WorkoutX-Key": apiKey } });
      if (!upstream.ok || !upstream.body) return res.sendStatus(502);
      res.setHeader("Content-Type", upstream.headers.get("content-type") ?? "image/gif");
      res.setHeader("Cache-Control", "public, max-age=604800, immutable");
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.send(buf);
    } catch (err) {
      console.warn("[exercise gif-image] proxy failed:", err);
      res.sendStatus(502);
    }
  });

  // ── Templates ───────────────────────────────────────────────────────────────
  app.get("/api/templates", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const templates = await storage.getTemplates((req.user as any).id);
    // Include exercises for each
    const result = await Promise.all(templates.map(async t => ({
      ...t,
      exercises: await storage.getTemplateExercises(t.id),
    })));
    res.json(result);
  });

  app.get("/api/templates/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId     = (req.user as any).id;
    const templateId = Number(req.params.id);
    const templates  = await storage.getTemplates(userId);
    const template   = templates.find(t => t.id === templateId);
    if (!template) return res.sendStatus(404);
    const rawEx      = await storage.getTemplateExercises(templateId);
    const exercises  = await storage.getTemplateExercisesWithDetails(templateId);
    console.log(`[template/${templateId}] raw=${rawEx.length} joined=${exercises.length} ids=${rawEx.map(e => e.exerciseId).join(",")}`);
    // Fallback: if JOIN drops rows (exercise IDs not in exercises table), surface raw rows
    const result = exercises.length > 0 ? exercises : rawEx.map(te => ({
      ...te, exerciseName: `Exercise ${te.exerciseId}`, primaryMuscle: "", category: "",
    }));
    res.json({ ...template, exercises: result });
  });

  app.post("/api/templates", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const userId = (req.user as any).id;
      const data = insertWorkoutTemplateSchema.omit({ userId: true }).parse(req.body);
      const template = await storage.createTemplate({ ...data, userId });
      res.status(201).json(template);
    } catch (err: any) {
      res.status(400).json({ message: err.message });
    }
  });

  app.patch("/api/templates/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const t = await storage.updateTemplate(Number(req.params.id), (req.user as any).id, req.body);
    if (!t) return res.sendStatus(404);
    res.json(t);
  });

  app.delete("/api/templates/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    await storage.deleteTemplate(Number(req.params.id), (req.user as any).id);
    res.sendStatus(204);
  });

  app.post("/api/templates/:id/share", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    const templateId = Number(req.params.id);
    const { friendUserId } = req.body as { friendUserId: number };
    if (!friendUserId) return res.status(400).json({ message: "friendUserId is required" });

    try {
      if (!(await storage.canInteract(userId, friendUserId))) {
        return res.status(403).json({ message: "You can only share routines with people you follow or who follow you" });
      }

      const userTemplates = await storage.getTemplates(userId);
      const srcTemplate = userTemplates.find(t => t.id === templateId);
      if (!srcTemplate) return res.status(404).json({ message: "Routine not found" });

      const srcExercises = await storage.getTemplateExercises(templateId);

      const newTemplate = await storage.createTemplate({ userId: friendUserId, name: srcTemplate.name, description: srcTemplate.description });

      for (const ex of srcExercises) {
        await storage.addTemplateExercise({
          templateId: newTemplate.id,
          exerciseId: ex.exerciseId,
          orderIndex: ex.orderIndex,
          targetSets: ex.targetSets,
          targetReps: ex.targetReps,
          targetWeightGrams: ex.targetWeightGrams,
        });
      }

      const sender = await storage.getUserById(userId);
      res.status(201).json({ templateId: newTemplate.id, sharedTo: friendUserId, name: newTemplate.name, sharedBy: sender?.name ?? "a friend" });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/templates/:id/exercises", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const data = insertTemplateExerciseSchema.omit({ templateId: true }).parse(req.body);
      const te = await storage.addTemplateExercise({ ...data, templateId: Number(req.params.id) });
      res.status(201).json(te);
    } catch (err: any) {
      res.status(400).json({ message: err.message });
    }
  });

  app.patch("/api/template-exercises/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const { targetSets, targetReps, targetWeightGrams, orderIndex } = req.body;
    const data: Record<string, any> = {};
    if (targetSets    !== undefined) data.targetSets    = Number(targetSets);
    if (targetReps    !== undefined) data.targetReps    = String(targetReps);
    if (targetWeightGrams !== undefined)
      data.targetWeightGrams = targetWeightGrams === null ? null : Number(targetWeightGrams);
    if (orderIndex    !== undefined) data.orderIndex    = Number(orderIndex);
    const te = await storage.updateTemplateExercise(Number(req.params.id), data);
    if (!te) return res.sendStatus(404);
    res.json(te);
  });

  app.delete("/api/template-exercises/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    await storage.removeTemplateExercise(Number(req.params.id));
    res.sendStatus(204);
  });

  app.get("/api/exercises/:id/history", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const history = await storage.getExerciseHistory(
      Number(req.params.id),
      (req.user as any).id
    );
    res.json(history);
  });

  /**
   * POST /api/exercises/:id/move-sets — move the user's own sets of this
   * exercise onto another one (fixes sets an earlier import filed under the
   * wrong lift). Body: { toExerciseId, scope: "all" | "range" | "workout",
   * fromDate?, toDate?, workoutId?, importedOnly? }.
   */
  const moveSetsBody = z.object({
    toExerciseId: z.number().int().positive(),
    scope: z.enum(["all", "range", "workout"]),
    fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    workoutId: z.number().int().positive().optional(),
    importedOnly: z.boolean().optional(),
  });
  app.post("/api/exercises/:id/move-sets", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    const fromExerciseId = Number(req.params.id);
    const parsed = moveSetsBody.safeParse(req.body);
    if (!Number.isInteger(fromExerciseId) || fromExerciseId <= 0 || !parsed.success) {
      return res.status(400).json({ message: "Invalid request" });
    }
    const { toExerciseId, scope, fromDate, toDate, workoutId, importedOnly } = parsed.data;
    if (toExerciseId === fromExerciseId) return res.status(400).json({ message: "Pick a different exercise." });
    if (scope === "range" && !fromDate && !toDate) return res.status(400).json({ message: "Pick a date range." });
    if (scope === "range" && fromDate && toDate && fromDate > toDate) return res.status(400).json({ message: "The start date is after the end date." });
    if (scope === "workout" && !workoutId) return res.status(400).json({ message: "Pick a workout." });

    // The target must be an exercise this user can see: a global one or their own.
    const target = await storage.getExerciseById(toExerciseId);
    if (!target || (target.userId != null && target.userId !== userId)) return res.status(404).json({ message: "Exercise not found" });

    try {
      const moved = await storage.moveWorkoutSets(userId, fromExerciseId, toExerciseId, {
        workoutId: scope === "workout" ? workoutId : undefined,
        fromDate: scope === "range" ? fromDate : undefined,
        toDate: scope === "range" ? toDate : undefined,
        importedOnly: importedOnly === true,
      });
      res.json({ moved, toExerciseId, toExerciseName: target.name });
    } catch (err: any) {
      console.error("[move-sets] failed:", err?.message ?? err);
      res.status(500).json({ message: "Couldn't move the sets. Nothing was changed." });
    }
  });

  app.get("/api/exercises/:id/strength-standard", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    const exercise = await storage.getExerciseById(Number(req.params.id));
    if (!exercise) return res.sendStatus(404);

    const standard = getStrengthStandard(exercise.name);
    if (!standard) return res.json({ hasStandard: false });

    const [measurement, profile] = await Promise.all([
      storage.getLatestMeasurement(userId),
      storage.getProfile(userId),
    ]);

    if (!measurement?.weightGrams) return res.json({ hasStandard: false });

    const multipliers = levelsForSex(standard, profile?.sex);
    const thresholds = computeThresholds(multipliers, measurement.weightGrams);

    const history = await storage.getExerciseHistory(Number(req.params.id), userId);
    const bestE1rmGrams = history.length > 0
      ? Math.max(...history.map((h: any) => h.e1rmGrams ?? 0))
      : 0;

    const levelIndex = getLevelIndex(bestE1rmGrams, measurement.weightGrams, multipliers);

    const nextIdx = levelIndex < LEVEL_NAMES.length - 1 ? levelIndex + 1 : null;
    const nextLevelGrams = nextIdx !== null && nextIdx >= 1 ? thresholds[nextIdx - 1] : null;

    res.json({
      hasStandard: true,
      perArm: standard.perArm ?? false,
      thresholds: {
        beginner:     thresholds[0],
        novice:       thresholds[1],
        intermediate: thresholds[2],
        advanced:     thresholds[3],
        elite:        thresholds[4],
      },
      bestE1rmGrams,
      levelIndex,
      levelName: LEVEL_NAMES[levelIndex],
      nextLevelName: nextIdx !== null ? LEVEL_NAMES[nextIdx] : null,
      nextLevelGrams,
      bodyweightGrams: measurement.weightGrams,
    });
  });

  /**
   * GET /api/muscle-volume?days=7|30|90|365
   * Aggregates training volume per muscle region for the heatmap.
   * Effective sets: primary muscle = 1.0 per set, secondary = 0.5.
   * lastTrained is computed over the past 365 days regardless of the window.
   */
  app.get("/api/muscle-volume", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    const days = Math.min(Math.max(Number(req.query.days) || 7, 1), 365);

    const toDateStr = (d: Date) => d.toISOString().slice(0, 10);
    const since    = new Date(); since.setDate(since.getDate() - days);
    const yearAgo  = new Date(); yearAgo.setDate(yearAgo.getDate() - 365);

    // One query over the full year; the window aggregation filters in JS
    const rows = await storage.getSetsWithMuscles(userId, toDateStr(yearAgo));
    const sinceStr = toDateStr(since);

    // Canonical heatmap regions
    type Region =
      | "chest" | "back" | "traps" | "shoulders" | "biceps" | "triceps"
      | "forearms" | "core" | "glutes" | "quads" | "hamstrings" | "calves";

    // Muscle-name → [region, weightFactor] contributions
    const contributions = (muscle: string): [Region, number][] => {
      const m = muscle.toLowerCase();
      if (m.includes("chest") || m.includes("pec"))            return [["chest", 1]];
      if (m.includes("trap"))                                  return [["traps", 1]];
      if (m.includes("lat") || m === "back")                   return [["back", 1]];
      if (m.includes("delt") || m.includes("shoulder") || m.includes("rotator")) return [["shoulders", 1]];
      if (m.includes("bicep") || m.includes("brachialis"))     return [["biceps", 1]];
      if (m.includes("tricep"))                                return [["triceps", 1]];
      if (m.includes("forearm"))                               return [["forearms", 1]];
      if (m.includes("core") || m.includes("abs") || m.includes("oblique") || m.includes("hip flexor")) return [["core", 1]];
      if (m.includes("glute") || m.includes("abductor"))       return [["glutes", 1]];
      if (m.includes("quad") || m.includes("adductor"))        return [["quads", 1]];
      if (m.includes("hamstring"))                             return [["hamstrings", 1]];
      if (m.includes("calf") || m.includes("calves"))          return [["calves", 1]];
      if (m.includes("leg"))                                   return [["quads", 0.5], ["hamstrings", 0.5]];
      if (m.includes("arm"))                                   return [["biceps", 0.5], ["triceps", 0.5]];
      return []; // cardio / unknown — not mapped
    };

    const REGIONS: Region[] = [
      "chest", "back", "traps", "shoulders", "biceps", "triceps",
      "forearms", "core", "glutes", "quads", "hamstrings", "calves",
    ];
    const agg: Record<Region, { sets: number; volumeGrams: number; lastTrained: string | null }> =
      Object.fromEntries(REGIONS.map(r => [r, { sets: 0, volumeGrams: 0, lastTrained: null }])) as any;

    for (const row of rows) {
      const setVolume = (row.weightGrams ?? 0) * (row.reps ?? 0);
      const contribs: [Region, number][] = [];
      for (const [region, f] of contributions(row.primaryMuscle)) contribs.push([region, f]);
      for (const sec of row.secondaryMuscles) {
        for (const [region, f] of contributions(sec)) contribs.push([region, f * 0.5]);
      }
      for (const [region, factor] of contribs) {
        const a = agg[region];
        // lastTrained over the full year window
        if (!a.lastTrained || row.date > a.lastTrained) a.lastTrained = row.date;
        // sets/volume only within the requested window
        if (row.date >= sinceStr) {
          a.sets        += factor;
          a.volumeGrams += setVolume * factor;
        }
      }
    }

    // Round effective sets to 1 decimal
    for (const r of REGIONS) agg[r].sets = Math.round(agg[r].sets * 10) / 10;

    res.json({ days, muscles: agg });
  });

  // ── Workouts ────────────────────────────────────────────────────────────────
  app.get("/api/workouts", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const limit = req.query.limit ? Number(req.query.limit) : 20;
    const list = await storage.getWorkouts((req.user as any).id, limit);
    res.json(list);
  });

  app.post("/api/workouts", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const userId = (req.user as any).id;
      const data = insertWorkoutSchema.omit({ userId: true }).parse(req.body);
      const w = await storage.createWorkout({ ...data, userId });
      res.status(201).json(w);
    } catch (err: any) {
      res.status(400).json({ message: err.message });
    }
  });

  // ── Training progress (Progress page) ─────────────────────────────────────
  // Every finished workout with its duration, volume, reps and sets; the app groups them by period.
  app.get("/api/training/sessions", async (req, res) => {
    if (!requireAuth(req, res)) return;
    res.json(await storage.getTrainingSessions((req.user as any).id));
  });

  // One month's report: totals, the month before for comparison, and new personal records.
  // A PR is a best this month that beats every earlier session of that exercise
  // (exercises done for the first time don't count). Only lifts actually done count, so no
  // estimated 1RM: heaviest weight, most reps (bodyweight sets) and biggest single set (weight × reps).
  app.get("/api/training/report", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    const month = String(req.query.month ?? "");
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return res.status(400).json({ message: "month must be YYYY-MM" });
    const [y, m] = month.split("-").map(Number);
    const ym = (yy: number, mm: number) => `${yy}-${String(mm).padStart(2, "0")}`;
    const start = `${month}-01`;
    const end = `${month}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}`;
    const prevMonth = m === 1 ? ym(y - 1, 12) : ym(y, m - 1);

    const sessions = await storage.getTrainingSessions(userId);
    const sum = (list: typeof sessions) => ({
      workouts: list.length,
      minutes: list.reduce((s, w) => s + w.minutes, 0),
      volumeGrams: list.reduce((s, w) => s + w.volumeGrams, 0),
      reps: list.reduce((s, w) => s + w.reps, 0),
      sets: list.reduce((s, w) => s + w.sets, 0),
      activeDays: new Set(list.map(w => w.date)).size,
    });
    const inMonth = sessions.filter(w => w.date >= start && w.date <= end);
    const inPrev  = sessions.filter(w => w.date.startsWith(prevMonth));

    type Best = { weight: number; reps: number; volume: number };
    const empty = (): Best => ({ weight: 0, reps: 0, volume: 0 });
    const before = new Map<number, Best>(), during = new Map<number, Best>();
    const info = new Map<number, { name: string; gifUrl: string | null }>();
    for (const s of await storage.getWorkingSetsUntil(userId, end)) {
      if (s.reps <= 0) continue;
      const map = s.date < start ? before : during;
      const b = map.get(s.exerciseId) ?? empty();
      if (s.weightGrams > 0) {
        b.weight = Math.max(b.weight, s.weightGrams);
        b.volume = Math.max(b.volume, s.weightGrams * s.reps);
      } else {
        b.reps = Math.max(b.reps, s.reps); // most reps counts for bodyweight sets only
      }
      map.set(s.exerciseId, b);
      if (s.date >= start) info.set(s.exerciseId, { name: s.exerciseName, gifUrl: s.gifUrl });
    }
    const kinds = ["weight", "reps", "volume"] as const;
    const prs = [...during.entries()].flatMap(([exerciseId, now]) => {
      const was = before.get(exerciseId);
      if (!was) return [];
      const records = kinds.filter(k => now[k] > 0 && was[k] > 0 && now[k] > was[k]).map(k => ({ kind: k, value: now[k] }));
      return records.length ? [{ exerciseId, ...info.get(exerciseId)!, records }] : [];
    }).sort((a, b) => b.records.length - a.records.length || a.name.localeCompare(b.name));

    res.json({
      month, ...sum(inMonth), previous: sum(inPrev), prs,
      firstMonth: sessions.length ? sessions[0].date.slice(0, 7) : month,
    });
  });

  app.get("/api/workouts/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const w = await storage.getWorkoutById(Number(req.params.id), (req.user as any).id);
    if (!w) return res.sendStatus(404);
    const sets = await storage.getWorkoutSets(w.id);
    res.json({ ...w, sets });
  });

  app.patch("/api/workouts/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const userId = (req.user as any).id;

      // Drizzle's timestamp columns expect Date instances (it calls
      // .toISOString() on the value) — clients send ISO strings over JSON,
      // so convert here or the update query throws.
      const data = { ...req.body };
      if (typeof data.completedAt === "string") data.completedAt = new Date(data.completedAt);
      if (typeof data.startedAt === "string") data.startedAt = new Date(data.startedAt);

      const w = await storage.updateWorkout(Number(req.params.id), userId, data);
      if (!w) return res.sendStatus(404);
      // Share the finished workout to the feed (once; in the background)
      // (not old workouts edited from history)
      if (req.body?.completedAt && String(w.date) >= shiftYmd(new Date().toISOString().slice(0, 10), -2)) {
        void posts.postWorkout(userId, w.id).catch(err => console.warn("[posts] workout post failed:", err?.message ?? err));
        void notifyPassed(userId, String(w.date)).catch(err => console.warn("[notify] passed failed:", err?.message ?? err));
      }

      // If this workout was just completed and matches the active routine's
      // "next up" day, advance the routine to the following day.
      if (req.body?.completedAt && w.templateId != null) {
        const routine = await storage.getActiveRoutine(userId);
        if (routine) {
          const today = new Date().toISOString().slice(0, 10);
          const state: ActiveRoutineState = { days: routine.days, currentIndex: routine.currentIndex, lastCheckedDate: routine.lastCheckedDate };
          const rolled = rollForward(state, today);
          if (rolled.days[rolled.currentIndex]?.templateId === w.templateId) {
            const advanced = completeCurrentDay(rolled, today);
            await storage.updateActiveRoutineState(routine.id, advanced.currentIndex, advanced.lastCheckedDate);
          } else if (rolled.currentIndex !== state.currentIndex || rolled.lastCheckedDate !== state.lastCheckedDate) {
            await storage.updateActiveRoutineState(routine.id, rolled.currentIndex, rolled.lastCheckedDate);
          }
        }
      }

      res.json(w);
    } catch (err: any) {
      console.error("PATCH /api/workouts/:id failed:", err);
      res.status(400).json({ message: err.message });
    }
  });

  app.delete("/api/workouts/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    await storage.deleteWorkout(Number(req.params.id), (req.user as any).id);
    res.sendStatus(204);
  });

  // ── Workout Sets ────────────────────────────────────────────────────────────
  app.get("/api/workouts/:id/sets", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const sets = await storage.getWorkoutSets(Number(req.params.id));
    res.json(sets);
  });

  app.post("/api/workouts/:id/sets", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const data = insertWorkoutSetSchema.omit({ workoutId: true }).parse(req.body);
      const s = await storage.createWorkoutSet({ ...data, workoutId: Number(req.params.id) });
      res.status(201).json(s);
    } catch (err: any) {
      res.status(400).json({ message: err.message });
    }
  });

  app.patch("/api/sets/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const s = await storage.updateWorkoutSet(Number(req.params.id), req.body);
    if (!s) return res.sendStatus(404);
    res.json(s);
  });

  app.delete("/api/sets/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    await storage.deleteWorkoutSet(Number(req.params.id));
    res.sendStatus(204);
  });

  // ── CSV Import (Hevy format) ─────────────────────────────────────────────────
  app.post("/api/workouts/import-csv", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    const { csv } = req.body as { csv: string };
    if (!csv) return res.status(400).json({ message: "No CSV provided" });

    try {
      const lines = csv.split("\n").map((l: string) => l.trim()).filter(Boolean);
      const header = lines[0];
      const rows = lines.slice(1);

      function parseCSVRow(line: string): string[] {
        const result: string[] = [];
        let current = "";
        let inQuote = false;
        for (let i = 0; i < line.length; i++) {
          const ch = line[i];
          if (ch === '"') { inQuote = !inQuote; continue; }
          if (ch === "," && !inQuote) { result.push(current); current = ""; continue; }
          current += ch;
        }
        result.push(current);
        return result;
      }

      // Parse Hevy date: "18 May 2026, 11:12" → ISO date string
      function parseHevyDate(s: string): { date: string; iso: string } {
        const months: Record<string, number> = { Jan:0,Feb:1,Mar:2,Apr:3,May:4,Jun:5,Jul:6,Aug:7,Sep:8,Oct:9,Nov:10,Dec:11 };
        const m = s.match(/(\d+)\s+(\w+)\s+(\d{4}),\s+(\d+):(\d+)/);
        if (!m) return { date: new Date().toISOString().slice(0, 10), iso: new Date().toISOString() };
        const [, day, mon, year, hour, min] = m;
        const d = new Date(parseInt(year), months[mon], parseInt(day), parseInt(hour), parseInt(min));
        return { date: d.toISOString().slice(0, 10), iso: d.toISOString() };
      }

      // Group rows by (title + start_time) = one workout session
      const sessions = new Map<string, { title: string; startTime: string; endTime: string; rows: string[][] }>();
      for (const line of rows) {
        if (!line) continue;
        const cols = parseCSVRow(line);
        const [title, startTime, endTime] = cols;
        const key = `${title}|||${startTime}`;
        if (!sessions.has(key)) sessions.set(key, { title, startTime, endTime, rows: [] });
        sessions.get(key)!.rows.push(cols);
      }

      // Equipment-aware matcher over the user's visible exercises (see
      // shared/exercise-match.ts). "Bench Press (Dumbbell)" goes to "Dumbbell
      // Bench Press", never to the barbell lift.
      const allExercises = await storage.getExercises(userId);
      const exerciseMatcher = createExerciseMatcher(allExercises);

      // Fetch existing workouts ONCE for duplicate detection
      const existingWorkouts = await storage.getWorkouts(userId, 2000);
      const existingKeys = new Set(existingWorkouts.map(w => `${w.name}|||${w.date}`));

      // Re-run after bulk-create below picks up exercises created earlier in the same import.
      const matchExercise = (exName: string) => exerciseMatcher.match(exName);

      // ── Pass 1: filter to non-duplicate sessions, group each session's rows by exercise ──
      type SetRow = { setIndex: number; weightLbs: number | null; reps: number | null; setType: string };
      type SessionToImport = {
        title: string; date: string; endIso: string; durationMinutes: number;
        exGroups: Map<string, SetRow[]>;
      };
      const toImport: SessionToImport[] = [];
      let skipped = 0;

      for (const [, session] of sessions) {
        const { date, iso: startIso } = parseHevyDate(session.startTime);
        const { iso: endIso } = parseHevyDate(session.endTime);
        const durationMinutes = Math.round((new Date(endIso).getTime() - new Date(startIso).getTime()) / 60000);

        if (existingKeys.has(`${session.title}|||${date}`)) { skipped++; continue; }
        existingKeys.add(`${session.title}|||${date}`);

        const exGroups = new Map<string, SetRow[]>();
        for (const cols of session.rows) {
          const exerciseName = cols[4];
          const setIndex = parseInt(cols[7]) || 0;
          const setType = cols[8] || "normal";
          const weightLbs = cols[9] ? parseFloat(cols[9]) : null;
          const reps = cols[10] ? parseInt(cols[10]) : null;
          if (!exGroups.has(exerciseName)) exGroups.set(exerciseName, []);
          exGroups.get(exerciseName)!.push({ setIndex, weightLbs, reps, setType });
        }

        toImport.push({ title: session.title, date, endIso, durationMinutes, exGroups });
      }

      // ── Pass 2: collect exercise names with no existing match, bulk-create them once ──
      const pendingNewExercises = new Map<string, string>(); // lowercase key -> original-cased name
      for (const s of toImport) {
        for (const exName of s.exGroups.keys()) {
          if (!matchExercise(exName) && !pendingNewExercises.has(exName.toLowerCase())) {
            pendingNewExercises.set(exName.toLowerCase(), exName);
          }
        }
      }
      if (pendingNewExercises.size > 0) {
        const created = await storage.bulkCreateExercises([...pendingNewExercises.values()].map(name => ({
          name, primaryMuscle: "Other", secondaryMuscles: [], category: "compound",
          equipment: "other", isCustom: true, userId,
        })));
        for (const ex of created) exerciseMatcher.add(ex);
      }

      // ── Pass 3: bulk-create all workouts, preserving order to map sets back to IDs ──
      const createdWorkouts = await storage.bulkCreateWorkouts(toImport.map(s => ({
        userId,
        name: s.title,
        date: s.date,
        durationMinutes: s.durationMinutes > 0 ? s.durationMinutes : undefined,
        completedAt: new Date(s.endIso),
      })));

      // ── Pass 4: bulk-create every set across every session in one go ──
      const setRows: InsertWorkoutSet[] = [];
      toImport.forEach((s, i) => {
        const workout = createdWorkouts[i];
        for (const [exName, sets] of s.exGroups) {
          const exercise = matchExercise(exName);
          if (!exercise) throw new Error(`No exercise for "${exName}" after import setup`);
          const sortedSets = [...sets].sort((a, b) => a.setIndex - b.setIndex);
          for (const set of sortedSets) {
            setRows.push({
              workoutId: workout.id,
              exerciseId: exercise.id,
              setNumber: set.setIndex + 1,
              reps: set.reps ?? 0,
              weightGrams: set.weightLbs ? Math.round(set.weightLbs * 453.592) : 0,
              isWarmup: set.setType === "warmup",
            });
          }
        }
      });
      await storage.bulkCreateWorkoutSets(setRows);

      // Retroactively award any badges the imported history now qualifies for.
      // Not surfaced in this response — the user will see them in the trophy
      // case rather than a celebration modal, since there's no single "just
      // finished a workout" moment to hang it on for a bulk import.
      await checkAndAwardBadges(userId).catch(err => console.warn("[import-csv] badge check failed:", err));

      res.json({ imported: toImport.length, skipped, total: sessions.size });
    } catch (err: any) {
      console.error("CSV import error:", err);
      res.status(500).json({ message: err.message });
    }
  });

  // ── Coming back after a break ──────────────────────────────────────────────
  /** GET /api/comeback?today=YYYY-MM-DD — whether the user is back after a break, and what to review. */
  app.get("/api/comeback", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    const today = clientToday(req.query.today);
    const info = await getUserBreak(userId, today);
    if (info.status === "none") return res.json(info);
    const [goals, latest] = await Promise.all([storage.getGoals(userId), storage.getLatestMeasurement(userId)]);
    const expiredGoals = goals.filter(g => g.isActive && g.deadline && String(g.deadline) < today).length;
    const weighedIn = !!latest && !!info.returnedOn && String(latest.date) >= info.returnedOn;
    res.json({ ...info, expiredGoals, weighedIn });
  });

  // ── Fresh start archives ───────────────────────────────────────────────────
  const archiveId = (raw: string) => { const id = Number(raw); return Number.isInteger(id) && id > 0 ? id : null; };

  app.get("/api/archives", async (req, res) => {
    if (!requireAuth(req, res)) return;
    res.json(await storage.listArchives((req.user as any).id));
  });

  /** POST /api/archives { confirm: true, today } — fresh start: moves the history into a new archive. */
  app.post("/api/archives", async (req, res) => {
    if (!requireAuth(req, res)) return;
    if (req.body?.confirm !== true) return res.status(400).json({ message: "Please confirm the fresh start." });
    try {
      const archive = await storage.createFreshStart((req.user as any).id, clientToday(req.body?.today));
      if (!archive) return res.status(400).json({ message: "There's nothing to archive yet." });
      res.json(archive);
    } catch (err: any) {
      console.error("[fresh-start] failed:", err?.message ?? err);
      res.status(500).json({ message: "Couldn't start fresh. Nothing was changed. Please try again." });
    }
  });

  /** GET /api/archives/:id/download — everything in the archive as a JSON file. */
  app.get("/api/archives/:id/download", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const id = archiveId(req.params.id);
    const data = id ? await storage.getArchiveExport((req.user as any).id, id) : null;
    if (!data) return res.sendStatus(404);
    const day = data.archive.createdAt.slice(0, 10);
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="balunce-archive-${day}.json"`);
    res.send(JSON.stringify({ app: "Balunce", archivedAt: data.archive.createdAt, summary: data.archive.summary, exerciseNames: data.exerciseNames, tables: data.tables }, null, 1));
  });

  app.post("/api/archives/:id/restore", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const id = archiveId(req.params.id);
    try {
      if (!id || !(await storage.restoreArchive((req.user as any).id, id))) return res.sendStatus(404);
      res.json({ ok: true });
    } catch (err: any) {
      console.error("[restore-archive] failed:", err?.message ?? err);
      res.status(500).json({ message: "Couldn't restore. Nothing was changed. Please try again." });
    }
  });

  app.delete("/api/archives/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const id = archiveId(req.params.id);
    if (!id || !(await storage.deleteArchive((req.user as any).id, id))) return res.sendStatus(404);
    res.json({ ok: true });
  });

  // ── Badges ─────────────────────────────────────────────────────────────────
  /** GET /api/badges — full catalog with earned status + timestamp for each. */
  app.get("/api/badges", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    // Award anything already reached (e.g. badges added since the last workout), then report progress
    const metrics = await computeBadgeMetrics(userId);
    await checkAndAwardBadges(userId, metrics);
    const earned = await storage.getUserBadges(userId);
    const earnedMap = new Map(earned.map(b => [b.badgeId, b.earnedAt]));
    const badges = BADGE_CATALOG.map(b => ({
      ...b,
      earned: earnedMap.has(b.id),
      earnedAt: earnedMap.get(b.id) ?? null,
      progress: badgeProgress(b.id, metrics),
    }));
    res.json(badges);
  });

  /** POST /api/badges/check — recompute + award, returns newly-earned badges for a celebration UI. */
  app.post("/api/badges/check", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    const newlyAwarded = await checkAndAwardBadges(userId);
    postBadges(userId, newlyAwarded);
    res.json(newlyAwarded);
  });

  // ── AI Routine Generator ────────────────────────────────────────────────────
  // Goal, days per week, session length, focus muscles and the exact equipment
  // the user has. One day makes a single routine; 2+ days make a weekly split
  // (one routine per training day), optionally set as the active routine.
  const LEGACY_EQUIPMENT: Record<string, string[]> = {
    full_gym:         ALL_EQUIPMENT.map(i => i.id),
    dumbbells_cables: ["dumbbells", "flat_bench", "adjustable_bench", "cable_crossover", "lat_pulldown", "cable_row", "cable_station"],
    dumbbells_only:   ["dumbbells", "adjustable_bench"],
    bodyweight:       [],
  };
  const aiRoutineBody = z.object({
    goal: z.string().trim().min(1).max(40),
    equipment: z.string().max(40).optional(),              // older app: one of LEGACY_EQUIPMENT
    equipmentItems: z.array(z.string().max(40)).max(200).optional(),
    focusMuscles: z.array(z.string().max(30)).max(20).optional(),
    sessionMinutes: z.object({ min: z.number().int().min(10).max(180), max: z.number().int().min(10).max(180) }).optional(),
    daysPerWeek: z.number().int().min(1).max(7).optional(),
    makeActive: z.boolean().optional(),
    notes: z.string().max(500).optional(),
  });

  app.post("/api/routines/generate-ai", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    const parsedBody = aiRoutineBody.safeParse(req.body);
    if (!parsedBody.success) return res.status(400).json({ message: "Invalid routine options" });
    try {
      const b = parsedBody.data;
      const goal = b.goal;
      const notes = b.notes?.trim();
      const items = (b.equipmentItems ?? LEGACY_EQUIPMENT[b.equipment ?? "full_gym"] ?? LEGACY_EQUIPMENT.full_gym)
        .filter(id => EQUIPMENT_LABEL[id]);
      const equipLabel = items.length === 0
        ? "Bodyweight only — no equipment at all"
        : items.length === ALL_EQUIPMENT.length
          ? "A fully equipped commercial gym (everything)"
          : items.map(id => EQUIPMENT_LABEL[id]).join(", ") + " (plus bodyweight)";
      const focus = (b.focusMuscles ?? []).filter(m => (FOCUS_MUSCLES as readonly string[]).includes(m));
      const daysPerWeek = b.daysPerWeek ?? 1;
      const mins = b.sessionMinutes && b.sessionMinutes.max >= b.sessionMinutes.min ? b.sessionMinutes : { min: 45, max: 60 };
      const [exMin, exMax] = exerciseRange(mins.min, mins.max);

      // ── Gather user training context ────────────────────────────────────────
      const [rawTemplates, recentWorkouts, loggedExerciseIds, allExercises] = await Promise.all([
        storage.getTemplates(userId),
        storage.getWorkouts(userId, 15),
        storage.getLoggedExerciseIds(userId),
        storage.getExercises(userId),
      ]);

      // Enrich templates with their exercises
      const templates = await Promise.all(rawTemplates.map(async t => {
        const tes = await storage.getTemplateExercisesWithDetails(t.id);
        return { name: t.name, exercises: tes.map((e: any) => e.exerciseName ?? e.name) };
      }));

      // Top lifts: last weight for up to 12 most-logged exercises
      const topExerciseIds = loggedExerciseIds.slice(0, 12);
      const lastLifts = topExerciseIds.length > 0
        ? await storage.getLastLifts(userId, topExerciseIds)
        : {};
      const exerciseNameMap: Record<number, string> = {};
      for (const ex of allExercises) exerciseNameMap[ex.id] = ex.name;

      const topLiftsLines = topExerciseIds
        .filter(id => lastLifts[id]?.grams > 0)
        .map(id => {
          const lbs = Math.round(lastLifts[id].grams / 453.592);
          return `  - ${exerciseNameMap[id] ?? `Exercise #${id}`}: ${lbs} lbs most recent (${lastLifts[id].date})`;
        });

      // Recent workout frequency
      const thirtyDaysAgo = new Date(Date.now() - 30 * 86400000);
      const recentCount = recentWorkouts.filter((w: any) => new Date(w.date) >= thirtyDaysAgo).length;
      const recentNames = recentWorkouts.slice(0, 8).map((w: any) => `  - ${w.date}: ${w.name}`).join("\n");

      // Build context block
      const existingRoutinesText = templates.length === 0
        ? "No saved routines yet — this will be the user's first."
        : templates.map(t => `  • ${t.name}: ${t.exercises.length > 0 ? t.exercises.join(", ") : "no exercises added yet"}`).join("\n");

      const topLiftsText = topLiftsLines.length > 0
        ? topLiftsLines.join("\n")
        : "  No lift history recorded yet — treat as a new trainee.";

      const apiKey3 = process.env.ANTHROPIC_API_KEY;
      if (!apiKey3) return res.status(500).json({ message: "AI service is not configured." });
      const client = new Anthropic({ apiKey: apiKey3 });

      const prompt = `You are an expert personal trainer reviewing a user's training history to build a new workout ${daysPerWeek > 1 ? "plan" : "routine"}.

━━━ USER'S CURRENT TRAINING CONTEXT ━━━

SAVED ROUTINES (what they already have):
${existingRoutinesText}

RECENT WORKOUTS (last ${recentCount} sessions in 30 days):
${recentNames || "  None logged yet."}

TOP LIFTS (most recent weights):
${topLiftsText}

━━━ NEW ${daysPerWeek > 1 ? "PLAN" : "ROUTINE"} REQUEST ━━━

Goal: ${goal}
Days per week: ${daysPerWeek}${daysPerWeek > 1 ? ` — make ${daysPerWeek} different workouts, one per training day, as a sensible split for ${daysPerWeek} days (e.g. full body, upper/lower, push/pull/legs) so each muscle gets enough rest between sessions` : " — one workout"}
Session length: ${mins.min}–${mins.max} minutes each, not counting warm-up and stretching (about ${exMin}–${exMax} exercises per workout)
Focus muscles: ${focus.length ? `${focus.join(", ")} — give these extra volume and priority (earlier in the workout, more sets), while still training the rest of the body sensibly` : "none in particular — keep it balanced"}
Available equipment (use ONLY these): ${equipLabel}
${notes ? `Additional notes from the user: ${notes}` : ""}

━━━ INSTRUCTIONS ━━━

1. Study the user's existing routines. Identify gaps: undertrained muscle groups, imbalances (e.g. lots of push but no rear-delt or upper-back work), missing movement patterns (no hinge, no unilateral work), or exercises that overlap too much with what they already have.
2. Design it to COMPLEMENT what they already do — don't just duplicate their existing exercises unless asked.
3. Where the user has lift history, reference their actual weights to suggest starting weights in weightNote.
4. Put honest, concrete observations in "coachFeedback" (0–4), e.g. "Your Push Day has no rear-delt work — I've added face pulls here".
5. Every exercise must be doable with the listed equipment only. Name exercises by the equipment used (e.g. "Seated Leg Curl (Machine)", "Dumbbell Bench Press").
6. Fit each workout in the session length. Within a workout, never list the same exercise twice.

Return ONLY valid JSON (no markdown, no explanation):
{
  "name": "Short plan name",
  "days": [
    {
      "focus": "e.g. Upper Body or Push",
      "exercises": [
        { "name": "Exercise name", "sets": 3, "reps": "8-12", "muscle": "primary muscle group", "weightNote": "e.g. 'Based on your 135 lb bench, start at 35 lb dumbbells' or null" }
      ]
    }
  ],
  "coachFeedback": ["Specific observation"]
}
"days" must contain exactly ${daysPerWeek} workout${daysPerWeek > 1 ? "s" : ""}.`;

      const msg = await client.messages.create({
        model: "claude-sonnet-4-5",
        max_tokens: Math.min(1600 + daysPerWeek * 900, 8000),
        messages: [{ role: "user", content: prompt }],
      });

      const rawText = (msg.content[0] as any).text ?? "";
      const stripped = rawText.replace(/```json\n?/g, "").replace(/```\n?/g, "").trim();
      const jsonStart = stripped.indexOf("{");
      const jsonEnd   = stripped.lastIndexOf("}");
      if (jsonStart === -1 || jsonEnd === -1) {
        return res.status(500).json({ message: "AI returned an unexpected format. Please try again." });
      }
      const routine = JSON.parse(stripped.slice(jsonStart, jsonEnd + 1));
      // Older single-routine shape: { name, exercises }
      const aiDays: { focus?: string; exercises?: any[] }[] = Array.isArray(routine.days) && routine.days.length
        ? routine.days.slice(0, daysPerWeek)
        : [{ focus: routine.name, exercises: routine.exercises ?? [] }];
      const planName = String(routine.name || goal).slice(0, 80);

      const muscleToCategory = (muscle: string): "compound" | "isolation" | "cardio" => {
        const m = muscle.toLowerCase();
        if (m === "cardio") return "cardio";
        return ["chest", "back", "quads", "hamstrings", "glutes"].includes(m) ? "compound" : "isolation";
      };

      const norm     = (s: string) => s.toLowerCase().trim();
      const wordsOf  = (s: string) => new Set(norm(s).split(/\s+/).filter(w => w.length > 2));

      // Resolve an AI exercise name to an existing DB exercise: exact name, then
      // substring (either direction), then ≥60% word overlap. Returns undefined if
      // nothing is a confident match — the old "first word" match collapsed distinct
      // movements (e.g. every "Barbell …" onto Barbell Bench Press).
      const resolveExercise = (name: string): any | undefined => {
        const target = norm(name);
        let m = allExercises.find((e: any) => norm(e.name) === target);
        if (m) return m;
        m = allExercises.find((e: any) => { const n = norm(e.name); return n.includes(target) || target.includes(n); });
        if (m) return m;
        const tw = wordsOf(name);
        let best: any = undefined, bestScore = 0;
        for (const e of allExercises) {
          const ew = wordsOf(e.name);
          let common = 0; for (const w of tw) if (ew.has(w)) common++;
          const score = tw.size ? common / Math.max(tw.size, ew.size) : 0;
          if (score > bestScore) { bestScore = score; best = e; }
        }
        return bestScore >= 0.6 ? best : undefined;
      };

      // ── Auto-create one template per workout ───────────────────────────────
      const createdDays: { templateId: number; name: string; focus: string; exercises: any[] }[] = [];
      for (const [di, day] of aiDays.entries()) {
        const dayFocus = String(day.focus || `Day ${di + 1}`).slice(0, 60);
        const template = await storage.createTemplate({
          userId, name: aiDays.length > 1 ? `${planName}: ${dayFocus}` : planName,
        });
        const created: any[]    = [];
        const usedNames = new Set<string>();  // skip exercises the AI listed twice verbatim
        const usedIds   = new Set<number>();  // never add the same DB exercise twice
        let orderIndex  = 0;
        for (const ae of day.exercises ?? []) {
          if (!ae?.name) continue;
          const key = norm(ae.name);
          if (usedNames.has(key)) continue;
          usedNames.add(key);

          let match = resolveExercise(ae.name);
          // If the match collapses onto an exercise already in this workout, treat it
          // as a distinct movement and create it fresh rather than duplicating.
          if (match && usedIds.has(match.id)) match = undefined;
          if (!match) {
            match = await storage.createExercise({
              name: ae.name,
              primaryMuscle: ae.muscle ?? "other",
              secondaryMuscles: [],
              category: muscleToCategory(ae.muscle ?? ""),
              equipment: items.length === 0 ? "bodyweight" : "other",
              isCustom: true,
              userId,
            });
            allExercises.push(match);
          }
          usedIds.add((match as any).id);
          await storage.addTemplateExercise({
            templateId: template.id,
            exerciseId: (match as any).id,
            orderIndex: orderIndex++,
            targetSets: ae.sets ?? 3,
            targetReps: ae.reps ?? "8-12",
            targetWeightGrams: null,
          });
          created.push({ ...ae, exerciseId: (match as any).id });
        }
        createdDays.push({ templateId: template.id, name: template.name, focus: dayFocus, exercises: created });
      }

      // ── Weekly plan: set as the active routine (training days spread over the week) ──
      let activated = false;
      if (b.makeActive && createdDays.length > 1) {
        const pattern = WEEK_PATTERNS[createdDays.length] ?? WEEK_PATTERNS[7];
        let next = 0;
        const days: RoutineDay[] = pattern.map((train, i) => {
          if (!train || next >= createdDays.length) {
            return { dayLabel: WEEKDAYS[i], type: "rest", focus: "Rest", templateId: null, exercises: [] };
          }
          const d = createdDays[next++];
          return {
            dayLabel: WEEKDAYS[i], type: "strength", focus: d.focus, templateId: d.templateId,
            exercises: d.exercises.map((e: any) => ({ name: e.name, sets: e.sets ?? 3, reps: String(e.reps ?? "8-12"), weightNote: e.weightNote ?? undefined })),
          };
        });
        await storage.setActiveRoutine(userId, days, new Date().toISOString().slice(0, 10));
        activated = true;
      }

      res.json({
        templateId:    createdDays[0]?.templateId ?? null,
        name:          createdDays.length > 1 ? planName : createdDays[0]?.name,
        exercises:     createdDays[0]?.exercises ?? [],
        days:          createdDays,
        activated,
        coachFeedback: routine.coachFeedback ?? [],
      });
    } catch (err: any) {
      console.error("AI routine generation error:", err);
      res.status(500).json({ message: "Failed to generate routine. Please try again." });
    }
  });

  // ── AI Routine Adjustment ─────────────────────────────────────────────────
  app.post("/api/routines/adjust-ai", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    try {
      const { templateId, instruction } = req.body as { templateId: number; instruction?: string };
      if (!templateId) return res.status(400).json({ message: "templateId is required" });

      const userTemplates = await storage.getTemplates(userId);
      const template = userTemplates.find(t => t.id === templateId);
      if (!template) return res.status(404).json({ message: "Routine not found" });

      const templateExs = await storage.getTemplateExercisesWithDetails(templateId);
      const allExercises = await storage.getExercises(userId);
      const loggedExerciseIds = await storage.getLoggedExerciseIds(userId);

      const topExerciseIds = loggedExerciseIds.slice(0, 20);
      const lastLifts = topExerciseIds.length > 0
        ? await storage.getLastLifts(userId, topExerciseIds)
        : {};
      const exerciseNameMap: Record<number, string> = {};
      for (const ex of allExercises) exerciseNameMap[ex.id] = ex.name;

      const currentExercises = templateExs.map((te: any) => {
        const last = lastLifts[te.exerciseId];
        const lbs = last?.grams ? Math.round(last.grams / 453.592) : null;
        return `  - ${te.exerciseName ?? exerciseNameMap[te.exerciseId] ?? "?"}: ${te.targetSets}×${te.targetReps}${lbs ? ` (last used: ${lbs} lbs on ${last!.date})` : ""}`;
      }).join("\n");

      const goals = await storage.getGoals(userId);
      const activeGoals = goals.filter(g => g.isActive);
      const goalsText = activeGoals.length > 0
        ? activeGoals.map(g => `  - ${g.label} (${g.type})`).join("\n")
        : "  No active goals set.";

      const apiKey = process.env.ANTHROPIC_API_KEY;
      if (!apiKey) return res.status(500).json({ message: "AI service is not configured." });
      const client = new Anthropic({ apiKey });

      const prompt = `You are an expert personal trainer adjusting an existing workout routine.

━━━ CURRENT ROUTINE: "${template.name}" ━━━
${currentExercises}

━━━ USER'S ACTIVE GOALS ━━━
${goalsText}

━━━ ADJUSTMENT REQUEST ━━━
${instruction || "Review the routine and suggest improvements based on the user's performance data and goals. Consider progressive overload, exercise variety, and muscle balance."}

━━━ INSTRUCTIONS ━━━
Modify the routine by:
- Adjusting weights/reps for progressive overload where lift history shows the user is ready
- Adding exercises to address gaps or imbalances
- Removing or replacing exercises that overlap or are less effective
- Adjusting sets/reps to match the user's goals (strength = lower reps, hypertrophy = 8-12, endurance = 15+)

Return ONLY valid JSON:
{
  "name": "${template.name}",
  "exercises": [
    {
      "name": "Exercise name",
      "sets": 3,
      "reps": "8-12",
      "muscle": "primary muscle group",
      "weightNote": "explanation of any change — e.g. 'Increased from 3 to 4 sets based on your progress' or null",
      "action": "keep|modified|added|removed"
    }
  ],
  "changes": [
    "Summary of each change made and why"
  ]
}

Include ALL exercises in the final list (kept, modified, and added). Mark removed exercises with "action": "removed" — they won't be added to the updated routine. Every exercise must be DISTINCT.`;

      const msg = await client.messages.create({
        model: "claude-sonnet-4-5",
        max_tokens: 2000,
        messages: [{ role: "user", content: prompt }],
      });

      const rawText = (msg.content[0] as any).text ?? "";
      const stripped = rawText.replace(/```json\n?/g, "").replace(/```\n?/g, "").trim();
      const jsonStart = stripped.indexOf("{");
      const jsonEnd   = stripped.lastIndexOf("}");
      if (jsonStart === -1 || jsonEnd === -1) {
        return res.status(500).json({ message: "AI returned an unexpected format. Please try again." });
      }
      const result = JSON.parse(stripped.slice(jsonStart, jsonEnd + 1));

      res.json({
        templateId,
        templateName: template.name,
        proposedExercises: result.exercises ?? [],
        changes: result.changes ?? [],
      });
    } catch (err: any) {
      console.error("AI routine adjustment error:", err);
      res.status(500).json({ message: "Failed to adjust routine. Please try again." });
    }
  });

  app.post("/api/routines/apply-adjustment", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    try {
      const { templateId, exercises } = req.body as { templateId: number; exercises: any[] };
      if (!templateId || !exercises) return res.status(400).json({ message: "templateId and exercises required" });

      const userTemplates = await storage.getTemplates(userId);
      if (!userTemplates.find(t => t.id === templateId)) return res.status(404).json({ message: "Routine not found" });

      const allExercises = await storage.getExercises(userId);
      const norm = (s: string) => s.toLowerCase().trim();
      const wordsOf = (s: string) => new Set(norm(s).split(/\s+/).filter(w => w.length > 2));
      const resolveExercise = (name: string): any | undefined => {
        const target = norm(name);
        let m = allExercises.find((e: any) => norm(e.name) === target);
        if (m) return m;
        m = allExercises.find((e: any) => { const n = norm(e.name); return n.includes(target) || target.includes(n); });
        if (m) return m;
        const tw = wordsOf(name);
        let best: any = undefined, bestScore = 0;
        for (const e of allExercises) {
          const ew = wordsOf(e.name);
          let common = 0; for (const w of tw) if (ew.has(w)) common++;
          const score = tw.size ? common / Math.max(tw.size, ew.size) : 0;
          if (score > bestScore) { bestScore = score; best = e; }
        }
        return bestScore >= 0.6 ? best : undefined;
      };

      const existingTes = await storage.getTemplateExercises(templateId);
      for (const te of existingTes) await storage.removeTemplateExercise(te.id);

      const kept = exercises.filter((e: any) => e.action !== "removed");
      const usedIds = new Set<number>();
      let orderIndex = 0;
      for (const ae of kept) {
        if (!ae?.name) continue;
        let match = resolveExercise(ae.name);
        if (match && usedIds.has(match.id)) match = undefined;
        if (!match) {
          match = await storage.createExercise({
            name: ae.name,
            primaryMuscle: ae.muscle ?? "other",
            secondaryMuscles: [],
            category: "compound",
            equipment: "other",
            isCustom: true,
            userId,
          });
        }
        usedIds.add(match.id);
        await storage.addTemplateExercise({
          templateId,
          exerciseId: match.id,
          orderIndex: orderIndex++,
          targetSets: ae.sets ?? 3,
          targetReps: ae.reps ?? "8-12",
          targetWeightGrams: null,
        });
      }

      res.json({ templateId, exerciseCount: orderIndex });
    } catch (err: any) {
      console.error("Apply adjustment error:", err);
      res.status(500).json({ message: err.message });
    }
  });

  // ── Active Routine (applied AI weekly plan) ─────────────────────────────────

  /**
   * POST /api/routine/apply
   * Turns the user's latest AI Coach Plan weekly schedule into an Active Routine:
   * creates a workout template for each training/cardio day and starts a
   * rotating sequence at day 0.
   */
  app.post("/api/routine/apply", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    try {
      const plan = await storage.getAiCoachPlan(userId);
      if (!plan?.training?.schedule) {
        return res.status(400).json({ message: "No AI Coach Plan found. Generate one from the Goals page first." });
      }

      const allExercises = await storage.getExercises(userId);

      const norm    = (s: string) => s.toLowerCase().trim();
      const wordsOf = (s: string) => new Set(norm(s).split(/\s+/).filter(w => w.length > 2));
      const resolveExercise = (name: string): any | undefined => {
        const target = norm(name);
        let m = allExercises.find((e: any) => norm(e.name) === target);
        if (m) return m;
        m = allExercises.find((e: any) => { const n = norm(e.name); return n.includes(target) || target.includes(n); });
        if (m) return m;
        const tw = wordsOf(name);
        let best: any = undefined, bestScore = 0;
        for (const e of allExercises) {
          const ew = wordsOf(e.name);
          let common = 0; for (const w of tw) if (ew.has(w)) common++;
          const score = tw.size ? common / Math.max(tw.size, ew.size) : 0;
          if (score > bestScore) { bestScore = score; best = e; }
        }
        return bestScore >= 0.6 ? best : undefined;
      };

      const days = buildDaysFromSchedule(plan.training.schedule);

      for (const day of days) {
        if (day.type === "rest" || day.type === "active_recovery" || day.exercises.length === 0) continue;

        const template = await storage.createTemplate({ userId, name: `${day.dayLabel}: ${day.focus}` });
        const usedIds = new Set<number>();
        let orderIndex = 0;
        for (const ex of day.exercises) {
          let match = resolveExercise(ex.name);
          if (match && usedIds.has(match.id)) match = undefined;
          if (!match) {
            match = await storage.createExercise({
              name: ex.name,
              primaryMuscle: "other",
              secondaryMuscles: [],
              category: "isolation",
              equipment: "other",
              isCustom: true,
              userId,
            });
            allExercises.push(match);
          }
          usedIds.add(match.id);
          await storage.addTemplateExercise({
            templateId: template.id,
            exerciseId: match.id,
            orderIndex: orderIndex++,
            targetSets: ex.sets ?? 3,
            targetReps: ex.reps ?? "8-12",
            targetWeightGrams: null,
          });
        }
        day.templateId = template.id;
      }

      const today = new Date().toISOString().slice(0, 10);
      const routine = await storage.setActiveRoutine(userId, days, today);
      res.json(routine);
    } catch (err: any) {
      console.error("Apply routine error:", err);
      res.status(500).json({ message: "Failed to apply routine. Please try again." });
    }
  });

  /**
   * GET /api/routine/active
   * Returns the user's active routine rolled forward to today, plus the
   * "next up" day. Returns null if no routine is active.
   */
  // ── Schedule: tasks + workouts by day ──────────────────────────────────────
  const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
  const taskTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Time must be HH:MM");
  const taskCreate = z.object({
    date: z.string().regex(ISO_DATE),
    title: z.string().trim().min(1, "Add a task name").max(200),
    time: taskTime.nullable().optional(),
  });
  const taskPatch = z.object({
    date: z.string().regex(ISO_DATE).optional(),
    title: z.string().trim().min(1).max(200).optional(),
    time: taskTime.nullable().optional(),
    done: z.boolean().optional(),
  }).strict();

  /**
   * GET /api/schedule?start=YYYY-MM-DD&end=YYYY-MM-DD  (at most 62 days)
   * Tasks and logged workouts for each date in the range.
   */
  app.get("/api/schedule", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const start = String(req.query.start ?? ""), end = String(req.query.end ?? "");
    if (!ISO_DATE.test(start) || !ISO_DATE.test(end) || end < start) return res.status(400).json({ message: "Invalid date range" });
    if ((Date.parse(end) - Date.parse(start)) / 86_400_000 > 62) return res.status(400).json({ message: "Range too long" });
    const userId = (req.user as any).id;
    try {
      const [taskRows, workoutRows] = await Promise.all([
        storage.getTasks(userId, start, end),
        storage.getWorkoutsBetween(userId, start, end),
      ]);
      res.json({
        tasks: taskRows.map(t => ({ id: t.id, date: t.date, title: t.title, time: t.time, done: t.done })),
        workouts: workoutRows.map(w => ({
          id: w.id, date: w.date, name: w.name, durationMinutes: w.durationMinutes,
          startedAt: w.startedAt, completed: !!w.completedAt,
        })),
      });
    } catch (err) {
      console.error("schedule error:", (err as Error).message);
      res.status(500).json({ message: "Couldn't load your schedule" });
    }
  });

  app.post("/api/tasks", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const parsed = taskCreate.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? "Invalid task" });
    res.status(201).json(await storage.createTask((req.user as any).id, parsed.data));
  });

  app.patch("/api/tasks/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const id = Number(req.params.id);
    const parsed = taskPatch.safeParse(req.body);
    if (!Number.isInteger(id) || !parsed.success) return res.status(400).json({ message: "Invalid task" });
    const row = await storage.updateTask((req.user as any).id, id, parsed.data);
    if (!row) return res.sendStatus(404);
    res.json(row);
  });

  app.delete("/api/tasks/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.sendStatus(400);
    res.sendStatus((await storage.deleteTask((req.user as any).id, id)) ? 204 : 404);
  });

  app.get("/api/routine/active", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    const routine = await storage.getActiveRoutine(userId);
    if (!routine) return res.json(null);

    const today = new Date().toISOString().slice(0, 10);
    const state: ActiveRoutineState = { days: routine.days, currentIndex: routine.currentIndex, lastCheckedDate: routine.lastCheckedDate };
    const rolled = rollForward(state, today);
    if (rolled.currentIndex !== state.currentIndex || rolled.lastCheckedDate !== state.lastCheckedDate) {
      await storage.updateActiveRoutineState(routine.id, rolled.currentIndex, rolled.lastCheckedDate);
    }

    res.json({
      ...routine,
      currentIndex: rolled.currentIndex,
      lastCheckedDate: rolled.lastCheckedDate,
      currentDay: rolled.days[rolled.currentIndex] ?? null,
    });
  });

  /**
   * DELETE /api/routine/active
   * Stops following the active routine.
   */
  app.delete("/api/routine/active", async (req, res) => {
    if (!requireAuth(req, res)) return;
    await storage.clearActiveRoutine((req.user as any).id);
    res.sendStatus(204);
  });

  /**
   * GET /api/routine/adapt-proposals
   * Approval-gated suggestions to bump target weights on the active routine's
   * template exercises, based on recent performance. Nothing is applied here —
   * the client must PATCH /api/template-exercises/:id per approved item.
   */
  app.get("/api/routine/adapt-proposals", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const result = await generateAdaptiveProposals((req.user as any).id);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // ── Heart Rate Log ──────────────────────────────────────────────────────────

  /**
   * POST /api/heart-rate
   * Body: { readings: { ts: number; bpm: number }[] }
   * Accepts a batch of readings from the client flush (every 30s).
   * `ts` is epoch-ms from Date.now() on the client.
   */
  app.post("/api/heart-rate", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    const schema = z.object({
      readings: z.array(z.object({ ts: z.number(), bpm: z.number().int().positive() })).min(1).max(500),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid readings" });

    const entries = parsed.data.readings.map(r => ({
      userId,
      ts: new Date(r.ts),
      bpm: r.bpm,
    }));
    await storage.bulkInsertHeartRate(entries);
    res.json({ saved: entries.length });
  });

  /**
   * GET /api/heart-rate?date=YYYY-MM-DD
   * Returns one data-point per minute for that date (for charting history).
   */
  app.get("/api/heart-rate", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    const date = (req.query.date as string) || new Date().toLocaleDateString("en-CA");
    const summary = await storage.getHeartRateSummary(userId, date);
    res.json(summary.map(r => ({ ts: r.ts.getTime(), bpm: r.bpm })));
  });

  // ── Challenges ─────────────────────────────────────────────────────────────
  // Scores come from logged workouts, sets, steps and runs (see shared/challenges.ts).
  const challengeIdOf = (raw: string) => { const id = Number(raw); return Number.isInteger(id) && id > 0 ? id : null; };
  const toChallengeMember = (m: MemberRow): ChallengeMember => ({
    id: m.id, name: m.name, username: m.username, avatarUrl: avatarUrl(m),
    initials: (m.name[0] ?? "?").toUpperCase(), color: friendColor(m.id), duoId: m.duoId, joinedAt: m.joinedAt,
  });
  const duoChoice = z.union([
    z.object({ mode: z.literal("new"), name: z.string().max(30).nullish() }),
    z.object({ mode: z.literal("join"), duoId: z.number().int().positive() }),
  ]);
  const challengeFail = (res: Response, err: unknown, fallback: string) => {
    if (err instanceof ChallengeError) return res.status(err.status).json({ message: err.message });
    console.error(fallback, err);
    res.status(500).json({ message: fallback });
  };
  async function challengeDetail(id: number, userId: number, today: string, markSeen: boolean): Promise<ChallengeDetail | null> {
    const r = await storage.challenges.detail(id, userId, today, markSeen);
    if (!r) return null;
    const { memberRows, ...rest } = r.detail;
    return { ...rest, members: memberRows.map(toChallengeMember) };
  }

  /** GET /api/challenges?today= — my challenges with my standing in each. */
  app.get("/api/challenges", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    const today = clientToday(req.query.today);
    try {
      const ids = await storage.challenges.listIds(userId);
      const details = (await Promise.all(ids.map(id => challengeDetail(id, userId, today, false)))).filter(Boolean) as ChallengeDetail[];
      postChallengeWins(userId, details);
      res.json(details.map(d => summarizeChallenge(d)));
    } catch (err) { challengeFail(res, err, "Couldn't load your challenges."); }
  });

  /** POST /api/challenges { name, description, format, startDate, endDate, metrics, duoName, today } */
  app.post("/api/challenges", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const today = clientToday(req.body?.today);
    const input = validateChallenge(req.body, today);
    if (typeof input === "string") return res.status(400).json({ message: input });
    try {
      res.json(await storage.challenges.create((req.user as any).id, input));
    } catch (err) { challengeFail(res, err, "Couldn't create the challenge."); }
  });

  /** GET /api/challenges/code/:code — what you'd be joining. */
  app.get("/api/challenges/code/:code", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const code = String(req.params.code ?? "").trim().toUpperCase();
    if (!/^[A-Z0-9]{5}$/.test(code)) return res.status(400).json({ message: "Codes are 5 letters and numbers." });
    try {
      const p = await storage.challenges.preview(code);
      if (!p) return res.status(404).json({ message: "No challenge has that code." });
      const members = p.memberRows.map(toChallengeMember);
      const userId = (req.user as any).id;
      res.json({
        challenge: p.challenge, ownerName: p.ownerName, memberCount: members.length,
        faces: members.slice(0, 8).map(({ id, name, avatarUrl, initials, color }) => ({ id, name, avatarUrl, initials, color })),
        // Pairs with a free spot, for duos challenges
        openDuos: p.duos.filter(d => d.memberIds.length === 1).map(d => ({
          id: d.id, name: d.name, members: d.memberIds.map(id => members.find(m => m.id === id)!).filter(Boolean),
        })),
        alreadyIn: members.some(m => m.id === userId),
      });
    } catch (err) { challengeFail(res, err, "Couldn't look up that code."); }
  });

  /** POST /api/challenges/join { code, duo?, today } */
  app.post("/api/challenges/join", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const code = String(req.body?.code ?? "").trim().toUpperCase();
    if (!/^[A-Z0-9]{5}$/.test(code)) return res.status(400).json({ message: "Codes are 5 letters and numbers." });
    const duo = req.body?.duo == null ? null : duoChoice.safeParse(req.body.duo);
    if (duo && !duo.success) return res.status(400).json({ message: "Pick a pair to join." });
    try {
      const me = (req.user as any).id;
      const c = await storage.challenges.join(code, me, duo ? duo.data : null, clientToday(req.body?.today));
      res.json(c);
      for (const other of await storage.challenges.memberIds(c.id)) {
        notify(other, me, "challenge_joined", { challengeId: c.id, data: { challenge: c.name }, ref: `joined:${c.id}:${me}` });
      }
    } catch (err) { challengeFail(res, err, "Couldn't join the challenge."); }
  });

  /** GET /api/challenges/:id?today= — members, pairs and everyone's daily values. */
  app.get("/api/challenges/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const id = challengeIdOf(req.params.id);
    if (!id) return res.status(400).json({ message: "Invalid challenge" });
    try {
      const d = await challengeDetail(id, (req.user as any).id, clientToday(req.query.today), true);
      if (!d) return res.status(404).json({ message: "Challenge not found" });
      res.json(d);
    } catch (err) { challengeFail(res, err, "Couldn't load the challenge."); }
  });

  /** PATCH /api/challenges/:id { name?, description?, endDate? } — owner only. */
  app.patch("/api/challenges/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const id = challengeIdOf(req.params.id);
    if (!id) return res.status(400).json({ message: "Invalid challenge" });
    const body = z.object({
      name: z.string().trim().min(1).max(40).optional(),
      description: z.string().trim().max(200).nullable().optional(),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }).safeParse(req.body);
    if (!body.success) return res.status(400).json({ message: "Check the name and dates." });
    try {
      const c = await storage.challenges.getChallenge(id);
      if (!c || !(await storage.challenges.isMember(id, (req.user as any).id))) return res.status(404).json({ message: "Challenge not found" });
      const endDate = body.data.endDate;
      if (endDate && (endDate < c.startDate || shiftYmd(c.startDate, MAX_CHALLENGE_DAYS - 1) < endDate)) {
        return res.status(400).json({ message: "The end date has to be after the start and within a year." });
      }
      await storage.challenges.update(id, (req.user as any).id, { ...body.data, description: body.data.description === "" ? null : body.data.description });
      res.json({ ok: true });
    } catch (err) { challengeFail(res, err, "Couldn't update the challenge."); }
  });

  app.delete("/api/challenges/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const id = challengeIdOf(req.params.id);
    if (!id) return res.status(400).json({ message: "Invalid challenge" });
    try {
      await storage.challenges.remove(id, (req.user as any).id);
      res.json({ ok: true });
    } catch (err) { challengeFail(res, err, "Couldn't delete the challenge."); }
  });

  app.post("/api/challenges/:id/leave", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const id = challengeIdOf(req.params.id);
    if (!id) return res.status(400).json({ message: "Invalid challenge" });
    try {
      await storage.challenges.leave(id, (req.user as any).id);
      res.json({ ok: true });
    } catch (err) { challengeFail(res, err, "Couldn't leave the challenge."); }
  });

  /** DELETE /api/challenges/:id/members/:userId — the owner takes someone out. */
  app.delete("/api/challenges/:id/members/:userId", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const id = challengeIdOf(req.params.id);
    const member = Number(req.params.userId);
    if (!id || !Number.isInteger(member)) return res.status(400).json({ message: "Invalid request" });
    try {
      await storage.challenges.removeMember(id, (req.user as any).id, member);
      res.json({ ok: true });
    } catch (err) { challengeFail(res, err, "Couldn't remove them."); }
  });

  /** POST /api/challenges/:id/duo { duo } — move to a new or open pair. */
  app.post("/api/challenges/:id/duo", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const id = challengeIdOf(req.params.id);
    const duo = duoChoice.safeParse(req.body?.duo);
    if (!id || !duo.success) return res.status(400).json({ message: "Pick a pair." });
    try {
      await storage.challenges.switchDuo(id, (req.user as any).id, duo.data);
      res.json({ ok: true });
    } catch (err) { challengeFail(res, err, "Couldn't change pairs."); }
  });

  /** PATCH /api/challenges/:id/duo { name } — rename my pair. */
  app.patch("/api/challenges/:id/duo", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const id = challengeIdOf(req.params.id);
    if (!id) return res.status(400).json({ message: "Invalid challenge" });
    const name = req.body?.name == null ? null : String(req.body.name).trim().slice(0, 30) || null;
    try {
      await storage.challenges.renameDuo(id, (req.user as any).id, name);
      res.json({ ok: true });
    } catch (err) { challengeFail(res, err, "Couldn't rename your pair."); }
  });

  // ── Feed posts ─────────────────────────────────────────────────────────────
  // Text + photos, plus automatic posts for finished workouts, new badges and
  // challenge wins (see shared/posts.ts). Seen by the author and their followers.
  const postAuthor = (u: { id: number; name: string; username: string | null; avatarUpdatedAt: Date | null }) => ({
    id: u.id, name: u.name, username: u.username, avatarUrl: avatarUrl(u),
    initials: (u.name[0] ?? "?").toUpperCase(), color: friendColor(u.id),
  });
  const posts = storage.postsWith(postAuthor);

  // ── Notifications ───────────────────────────────────────────────────────────
  const inbox = storage.inboxWith(postAuthor, () => posts.ensure());
  /** Fire-and-forget: a failed notification never fails the request. */
  const notify = (userId: number, actorId: number | null, kind: NoticeKind, n: Parameters<typeof inbox.notify>[3] = {}) => {
    inbox.notify(userId, actorId, kind, n).catch(err => console.warn("[notify]", kind, err?.message ?? err));
  };
  /** Tells people @mentioned in `text` who can see the post. */
  const notifyMentions = async (actorId: number, postId: number, text: string, skip: number[] = []) => {
    for (const name of mentionsIn(text)) {
      const u = await storage.getUserByUsername(name).catch(() => undefined);
      if (!u || u.id === actorId || skip.includes(u.id)) continue;
      if (!(await posts.get(u.id, postId))) continue;
      notify(u.id, actorId, "mention", { postId, text: text.slice(0, 200) });
    }
  };
  /** After someone logs activity: tell challenge-mates they've been passed. */
  const notifyPassed = async (userId: number, today: string) => {
    for (const cid of await storage.challenges.activeIds(userId, today)) {
      for (const other of await storage.challenges.memberIds(cid)) {
        if (other === userId) continue;
        const r = await storage.challenges.newlyAhead(cid, other, today);
        if (r?.who.length) notify(other, userId, "challenge_passed", { challengeId: cid, data: { challenge: r.challenge.name, who: r.who } });
      }
    }
  };

  app.get("/api/notifications", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try { res.json(await inbox.list((req.user as any).id)); }
    catch (err) { console.error(err); res.status(500).json({ message: "Couldn't load notifications." }); }
  });
  app.get("/api/notifications/unread", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try { res.json({ count: await inbox.unread((req.user as any).id) }); }
    catch (err) { console.error(err); res.status(500).json({ message: "Couldn't load notifications." }); }
  });
  app.post("/api/notifications/read", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try { await inbox.markRead((req.user as any).id); res.json({ ok: true }); }
    catch (err) { console.error(err); res.status(500).json({ message: "Couldn't update notifications." }); }
  });

  // ── Meal planner: preferences, pantry, recipes, plan ───────────────────────
  const meals = storage.mealsWith(postAuthor, () => posts.ensure());
  const mealFail = (res: Response, err: unknown, fallback: string) => {
    if (err instanceof MealError || err instanceof RecipeAiError) return res.status(err.status).json({ message: err.message });
    console.error(fallback, err);
    res.status(500).json({ message: fallback });
  };
  const idOf = (raw: string) => { const id = Number(raw); return Number.isInteger(id) && id > 0 ? id : null; };
  const slotOf = (v: unknown): Slot | null => (SLOTS as readonly string[]).includes(v as string) ? v as Slot : null;
  /** Share of the day's calories and protein a meal of this kind should carry. */
  const SLOT_SHARE: Record<Slot | "any", number> = { breakfast: 0.25, lunch: 0.3, dinner: 0.35, snack: 0.1, any: 0.3 };

  app.get("/api/meal-prefs", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try { res.json(await meals.prefs((req.user as any).id)); } catch (err) { mealFail(res, err, "Couldn't load your food preferences."); }
  });
  app.put("/api/meal-prefs", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try { res.json(await meals.setPrefs((req.user as any).id, req.body ?? {})); } catch (err) { mealFail(res, err, "Couldn't save your food preferences."); }
  });

  app.get("/api/pantry", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try { res.json(await meals.pantry((req.user as any).id)); } catch (err) { mealFail(res, err, "Couldn't load your pantry."); }
  });
  /** POST /api/pantry { items: [{ name, category?, qty?, expiresOn? }] } */
  app.post("/api/pantry", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const items = Array.isArray(req.body?.items) ? req.body.items : [];
      res.status(201).json(await meals.addPantry((req.user as any).id, items));
    } catch (err) { mealFail(res, err, "Couldn't add to your pantry."); }
  });
  app.patch("/api/pantry/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const id = idOf(req.params.id); if (!id) return res.sendStatus(404);
    try { res.json(await meals.updatePantry((req.user as any).id, id, req.body ?? {})); } catch (err) { mealFail(res, err, "Couldn't update that item."); }
  });
  /** POST /api/pantry/remove { ids } (several at once, e.g. after cooking) */
  app.post("/api/pantry/remove", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0).slice(0, 100);
      await meals.removePantry((req.user as any).id, ids);
      res.json(await meals.pantry((req.user as any).id));
    } catch (err) { mealFail(res, err, "Couldn't remove those items."); }
  });

  /** GET /api/recipes?scope=mine|saved|community&q=&tag=&sort=new|popular&before= */
  app.get("/api/recipes", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const scope = req.query.scope === "saved" ? "saved" : req.query.scope === "community" ? "community" : "mine";
    try {
      res.json(await meals.recipes((req.user as any).id, {
        scope, q: typeof req.query.q === "string" ? req.query.q : undefined, tag: typeof req.query.tag === "string" ? req.query.tag : undefined,
        sort: req.query.sort === "popular" ? "popular" : "new", before: Number(req.query.before) || undefined,
      }));
    } catch (err) { mealFail(res, err, "Couldn't load recipes."); }
  });
  /** POST /api/recipes/generate { slot?, request?, usePantry?, today? } → drafts, nothing saved */
  app.post("/api/recipes/generate", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const me = (req.user as any).id;
    try {
      const slot = slotOf(req.body?.slot);
      const usePantry = req.body?.usePantry !== false;
      const [prefs, pantry, target] = await Promise.all([meals.prefs(me), usePantry ? meals.pantry(me) : Promise.resolve([]), storage.getNutritionTarget(me)]);
      const share = SLOT_SHARE[slot ?? "any"];
      const goal = target ? { calories: Math.round(target.calories * share), proteinG: Math.round(target.proteinG * share), carbsG: Math.round(target.carbsG * share), fatG: Math.round(target.fatG * share) } : null;
      const drafts = await generateRecipes(me, {
        prefs, pantry, today: clientToday(req.body?.today), slot, request: typeof req.body?.request === "string" ? req.body.request : "", usePantry, goal,
      });
      res.json({ recipes: drafts, goal });
    } catch (err) { mealFail(res, err, "Couldn't come up with recipes. Please try again."); }
  });
  /** POST /api/recipes/import-photos { images: [dataUrl] } → a draft to review; nothing is saved */
  app.post("/api/recipes/import-photos", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const images = Array.isArray(req.body?.images) ? req.body.images : [];
      res.json({ recipe: await importFromImages((req.user as any).id, images) });
    } catch (err) { mealFail(res, err, "Couldn't read that recipe. Please try again."); }
  });
  // ── Shopping list ──
  app.get("/api/shopping", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try { res.json(await meals.shopping((req.user as any).id)); } catch (err) { mealFail(res, err, "Couldn't load your shopping list."); }
  });
  /** POST /api/shopping { items: [{ name, qty?, category?, store?, priceCents? }] } */
  app.post("/api/shopping", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const items = (Array.isArray(req.body?.items) ? req.body.items : []).filter((i: unknown) => i && typeof i === "object");
      res.json(await meals.addShopping((req.user as any).id, items));
    } catch (err) { mealFail(res, err, "Couldn't add to your list."); }
  });
  /** POST /api/shopping/from-plan { from, to } → adds what the planned meals need beyond the pantry */
  app.post("/api/shopping/from-plan", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try { res.json(await meals.shoppingFromPlan((req.user as any).id, String(req.body?.from ?? ""), String(req.body?.to ?? ""))); }
    catch (err) { mealFail(res, err, "Couldn't build your list from the plan."); }
  });
  /** GET /api/shopping/stores → which store hand-offs are switched on */
  app.get("/api/shopping/stores", (req, res) => {
    if (!requireAuth(req, res)) return;
    res.json({ instacart: instacartConfigured() });
  });
  /** POST /api/shopping/instacart → { url } of an Instacart page holding the unticked items; the shopper picks the store there */
  const instacartSends = loginGuard({ max: 20, windowMs: 60 * 60_000 }); // reused as a plain per-user hourly counter
  app.post("/api/shopping/instacart", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const id = (req.user as any).id as number;
    const key = `instacart:${id}`;
    const wait = instacartSends.wait(key);
    if (wait) return res.status(429).json({ message: "You've sent a lot of lists. Try again in a little while." });
    try {
      const todo = (await meals.shopping(id)).filter(i => !i.checked);
      const url = await createInstacartList(todo.map(i => ({ name: i.name, qty: i.qty })));
      instacartSends.fail(key);
      res.json({ url, count: todo.length });
    } catch (err) {
      if (err instanceof InstacartError) return res.status(err.status).json({ message: err.message });
      mealFail(res, err, "Couldn't send your list to Instacart.");
    }
  });
  /** POST /api/shopping/bought → ticked items move to the pantry */
  app.post("/api/shopping/bought", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try { res.json(await meals.boughtToPantry((req.user as any).id)); } catch (err) { mealFail(res, err, "Couldn't move those to your pantry."); }
  });
  /** POST /api/shopping/remove { ids } */
  app.post("/api/shopping/remove", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number);
      await meals.removeShopping((req.user as any).id, ids);
      res.json(await meals.shopping((req.user as any).id));
    } catch (err) { mealFail(res, err, "Couldn't remove those."); }
  });
  app.patch("/api/shopping/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const id = idOf(req.params.id);
    if (!id) return res.status(400).json({ message: "Bad id" });
    try { res.json(await meals.updateShopping((req.user as any).id, id, req.body ?? {})); } catch (err) { mealFail(res, err, "Couldn't update that item."); }
  });
  /** POST /api/pantry/scan { kind: "receipt"|"shelf", images, today } → items to review; nothing is saved */
  app.post("/api/pantry/scan", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const kind = req.body?.kind === "shelf" ? "shelf" : "receipt";
      res.json({ items: await scanPantry((req.user as any).id, kind, req.body?.images, clientToday(req.body?.today)) });
    } catch (err) { mealFail(res, err, "Couldn't read that photo. Please try again."); }
  });
  /** POST /api/recipes/analyze { lines: ["1 cup rice", …] } → ingredients with grams and macros */
  app.post("/api/recipes/analyze", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const lines = (Array.isArray(req.body?.lines) ? req.body.lines : []).filter((l: unknown) => typeof l === "string");
      res.json({ ingredients: await analyzeIngredients((req.user as any).id, lines) });
    } catch (err) { mealFail(res, err, "Couldn't read those ingredients. Please try again."); }
  });
  app.get("/api/recipes/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const id = idOf(req.params.id); if (!id) return res.sendStatus(404);
    try {
      const r = await meals.recipe((req.user as any).id, id);
      if (!r) return res.status(404).json({ message: "Recipe not found" });
      res.json(r);
    } catch (err) { mealFail(res, err, "Couldn't load that recipe."); }
  });
  app.post("/api/recipes", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const me = (req.user as any).id;
    try {
      const id = await meals.createRecipe(me, req.body ?? {});
      res.status(201).json(await meals.recipe(me, id));
    } catch (err) { mealFail(res, err, "Couldn't save that recipe."); }
  });
  app.patch("/api/recipes/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const me = (req.user as any).id;
    const id = idOf(req.params.id); if (!id) return res.sendStatus(404);
    try {
      await meals.updateRecipe(me, id, req.body ?? {});
      res.json(await meals.recipe(me, id));
    } catch (err) { mealFail(res, err, "Couldn't update that recipe."); }
  });
  app.delete("/api/recipes/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const id = idOf(req.params.id); if (!id) return res.sendStatus(404);
    try { await meals.deleteRecipe((req.user as any).id, id); res.json({ ok: true }); } catch (err) { mealFail(res, err, "Couldn't delete that recipe."); }
  });
  app.post("/api/recipes/:id/save", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const id = idOf(req.params.id); if (!id) return res.sendStatus(404);
    try { await meals.setSaved((req.user as any).id, id, true); res.json({ ok: true }); } catch (err) { mealFail(res, err, "Couldn't save that recipe."); }
  });
  app.delete("/api/recipes/:id/save", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const id = idOf(req.params.id); if (!id) return res.sendStatus(404);
    try { await meals.setSaved((req.user as any).id, id, false); res.json({ ok: true }); } catch (err) { mealFail(res, err, "Couldn't remove that recipe."); }
  });
  app.post("/api/recipes/:id/report", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const id = idOf(req.params.id); if (!id) return res.sendStatus(404);
    try {
      const reason = typeof req.body?.reason === "string" ? req.body.reason : "other";
      await meals.report((req.user as any).id, id, reason);
      res.json({ ok: true });
    } catch (err) { mealFail(res, err, "Couldn't send that report."); }
  });
  app.get("/api/recipe-photos/:id", async (req, res) => {
    const id = idOf(req.params.id);
    const key = String(req.query.k ?? "");
    if (!id || !/^[a-f0-9]{24}$/.test(key)) return res.sendStatus(404);
    try {
      const m = (await meals.photo(id, key))?.match(/^data:(image\/[a-z]+);base64,(.+)$/);
      if (!m) return res.sendStatus(404);
      res.set("Content-Type", m[1]);
      res.set("Cache-Control", "private, max-age=31536000, immutable");
      res.send(Buffer.from(m[2], "base64"));
    } catch { res.sendStatus(500); }
  });

  /** GET /api/meal-plan?start=YYYY-MM-DD (any day; the week starts Monday) — with targets and a weight projection */
  app.get("/api/meal-plan", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const me = (req.user as any).id;
    try {
      const start = mealWeekStart(ymdOrNull(req.query.start) ?? clientToday(req.query.today));
      const [target, tdee] = await Promise.all([storage.getNutritionTarget(me), computeTdee(me).catch(() => null)]);
      res.json(await meals.week(me, start,
        target ? { calories: target.calories, proteinG: target.proteinG, carbsG: target.carbsG, fatG: target.fatG } : null,
        tdee?.tdee ?? null));
    } catch (err) { mealFail(res, err, "Couldn't load your meal plan."); }
  });
  /** POST /api/meal-plan { day, slot, recipeId, servings? } */
  app.post("/api/meal-plan", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      await meals.addToPlan((req.user as any).id, { day: String(req.body?.day ?? ""), slot: req.body?.slot, recipeId: Number(req.body?.recipeId), servings: req.body?.servings });
      res.status(201).json({ ok: true });
    } catch (err) { mealFail(res, err, "Couldn't add that to your plan."); }
  });
  app.patch("/api/meal-plan/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const id = idOf(req.params.id); if (!id) return res.sendStatus(404);
    try { await meals.updatePlan((req.user as any).id, id, req.body ?? {}); res.json({ ok: true }); } catch (err) { mealFail(res, err, "Couldn't change that meal."); }
  });
  app.delete("/api/meal-plan/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const id = idOf(req.params.id); if (!id) return res.sendStatus(404);
    try { await meals.removeFromPlan((req.user as any).id, id); res.json({ ok: true }); } catch (err) { mealFail(res, err, "Couldn't remove that meal."); }
  });
  /** POST /api/meal-plan/:id/log — adds the planned meal to the food log for its day */
  app.post("/api/meal-plan/:id/log", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const me = (req.user as any).id;
    const id = idOf(req.params.id); if (!id) return res.sendStatus(404);
    try {
      const e = await meals.takeForLog(me, id);
      if (!e) return res.status(409).json({ message: "That meal is already in your food log." });
      try {
        const entry = await storage.createFoodLogEntry({
          userId: me, date: e.day, mealType: e.slot, foodName: e.title, servings: e.servings,
          caloriesActual: e.calories, proteinActual: e.proteinG, carbsActual: e.carbsG, fatActual: e.fatG, notes: "From your meal plan",
        } as any);
        res.json(entry);
      } catch (err) { await meals.unmarkLogged(me, id).catch(() => {}); throw err; }
    } catch (err) { mealFail(res, err, "Couldn't log that meal."); }
  });

  // ── Weekly recap ────────────────────────────────────────────────────────────
  const recaps = storage.recap;
  const ymdOrNull = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
  /** GET /api/recap?today=&week= (any day in the week; default this week) */
  app.get("/api/recap", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try { res.json(await recaps.week((req.user as any).id, clientToday(req.query.today), ymdOrNull(req.query.week))); }
    catch (err) { console.error(err); res.status(500).json({ message: "Couldn't build your recap." }); }
  });
  /** POST /api/recap/share { today, week, audience } — posts the recap to the feed */
  app.post("/api/recap/share", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const me = (req.user as any).id;
    try {
      const recap = await recaps.week(me, clientToday(req.body?.today), ymdOrNull(req.body?.week));
      if (!recap.workouts && !recap.steps && !recap.foodDays) return res.status(400).json({ message: "Nothing to share for this week yet." });
      const audience = isAudience(req.body?.audience) ? req.body.audience : (await posts.prefs(me)).audience;
      const id = await posts.shareRecap(me, recap, audience);
      res.json(await posts.get(me, id));
    } catch (err) { postFail(res, err, "Couldn't share your recap."); }
  });

  /** POST /api/nudges/:userId { text? } — once a day per person, to people you follow, who follow you, or share a challenge with */
  app.post("/api/nudges/:userId", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const me = (req.user as any).id;
    const to = Number(req.params.userId);
    if (!Number.isInteger(to) || to === me) return res.status(400).json({ message: "Invalid person" });
    const text = typeof req.body?.text === "string" ? req.body.text.trim().slice(0, MAX_NUDGE_TEXT) || null : null;
    try {
      if (await posts.isBlocked(me, to)) return res.status(404).json({ message: "User not found" });
      const shareChallenge = async () => {
        for (const cid of await storage.challenges.listIds(me)) if ((await storage.challenges.memberIds(cid)).includes(to)) return true;
        return false;
      };
      if (!(await storage.canInteract(me, to)) && !(await shareChallenge())) return res.status(403).json({ message: "You can nudge people you follow, who follow you, or who are in a challenge with you." });
      const last = await inbox.lastNudge(me, to);
      if (last && Date.now() - last.getTime() < NUDGE_EVERY_HOURS * 3600_000) {
        return res.status(429).json({ message: "You've already nudged them today." });
      }
      await inbox.notify(to, me, "nudge", { text });
      res.json({ ok: true });
    } catch (err) { console.error(err); res.status(500).json({ message: "Couldn't send the nudge." }); }
  });
  const postIdOf = (raw: string) => { const id = Number(raw); return Number.isInteger(id) && id > 0 ? id : null; };
  const postFail = (res: Response, err: unknown, fallback: string) => {
    if (err instanceof PostError) return res.status(err.status).json({ message: err.message });
    console.error(fallback, err);
    res.status(500).json({ message: fallback });
  };
  /** Shares newly earned badges to the feed (in the background). */
  const postBadges = (userId: number, badges: BadgeDef[]) => {
    if (!badges.length) return;
    const ids = badges.map(b => b.id).sort();
    void posts.autoPost(userId, "badges", `badges:${userId}:${ids.join(",")}`, {
      badges: badges.map(b => ({ id: b.id, label: b.label, description: b.description, tier: b.tier, emoji: b.emoji })),
    }).catch(err => console.warn("[posts] badge post failed:", err?.message ?? err));
  };
  /** Shares challenges the user just won (or whose team goal they hit), once each, within two weeks of the end. */
  const postChallengeWins = (userId: number, details: ChallengeDetail[]) => {
    for (const d of details) {
      const c = d.challenge;
      if (challengeStatus(c, d.today) !== "ended" || daysBetween(c.endDate, d.today) > 14) continue;
      const m = c.metrics[0];
      const rows = challengeStandings(d, 0);
      const mine = rows.find(r => r.isMine);
      let result: "won" | "team" | null = null;
      let total = mine?.total ?? 0;
      if (c.format === "team") {
        total = rows.reduce((a, r) => a + r.total, 0);
        if (m.goal?.per === "challenge" && total >= m.goal.target) result = "team";
      } else if (mine && mine.rank === 1 && mine.total > 0 && rows.length >= 2) {
        result = "won";
      }
      if (!result) continue;
      const partnerId = c.format === "duos" ? mine?.memberIds.find(id => id !== userId) : undefined;
      void posts.autoPost(userId, "challenge", `challenge:${c.id}:${userId}`, {
        challengeId: c.id, name: c.name, format: c.format, result,
        metric: metricLabel(m), total: `${fmtChallengeValue(m, total, "imperial")} ${challengeMetricUnit(m, "imperial", total)}`,
        members: d.members.length, partner: partnerId ? d.members.find(x => x.id === partnerId)?.name ?? null : null,
      }).catch(err => console.warn("[posts] challenge post failed:", err?.message ?? err));
    }
  };

  /** GET /api/feed?before=&limit=&scope=following|everyone&author= — newest first. */
  app.get("/api/feed", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const before = postIdOf(String(req.query.before ?? ""));
    const limit = Math.max(1, Math.min(Number(req.query.limit) || 20, 50));
    const author = postIdOf(String(req.query.author ?? "")) ?? undefined;
    const scope = req.query.scope === "everyone" ? "everyone" : "following";
    try { res.json(await posts.feed((req.user as any).id, before, limit, { authorId: author, scope })); }
    catch (err) { postFail(res, err, "Couldn't load the feed."); }
  });

  app.get("/api/post-prefs", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try { res.json(await posts.prefs((req.user as any).id)); }
    catch (err) { postFail(res, err, "Couldn't load your sharing settings."); }
  });
  app.patch("/api/post-prefs", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const body = z.object({ workouts: z.boolean().optional(), badges: z.boolean().optional(), challenges: z.boolean().optional(), audience: z.enum(["everyone", "followers"]).optional() }).safeParse(req.body);
    if (!body.success) return res.status(400).json({ message: "Invalid settings" });
    try { res.json(await posts.setPrefs((req.user as any).id, body.data)); }
    catch (err) { postFail(res, err, "Couldn't save your sharing settings."); }
  });

  /** POST /api/posts { body, photos: data URLs, audience } (no audience: followers-only) */
  app.post("/api/posts", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const photos = Array.isArray(req.body?.photos) ? req.body.photos : [];
    try {
      const body = typeof req.body?.body === "string" ? req.body.body : null;
      const id = await posts.create((req.user as any).id, body, photos, isAudience(req.body?.audience) ? req.body.audience : "followers");
      res.json(await posts.get((req.user as any).id, id));
      if (body) void notifyMentions((req.user as any).id, id, body).catch(() => {});
    } catch (err) { postFail(res, err, "Couldn't share your post."); }
  });

  app.get("/api/posts/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const id = postIdOf(req.params.id);
    if (!id) return res.status(400).json({ message: "Invalid post" });
    try {
      const p = await posts.get((req.user as any).id, id);
      if (!p) return res.status(404).json({ message: "Post not found" });
      res.json(p);
    } catch (err) { postFail(res, err, "Couldn't load the post."); }
  });

  // ── Reports and blocks ──────────────────────────────────────────────────────
  /** POST /api/reports { postId, commentId?, reason, details? } */
  app.post("/api/reports", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const reasons = REPORT_REASONS.map(r => r.key) as [string, ...string[]];
    const body = z.object({
      postId: z.number().int().positive(), commentId: z.number().int().positive().nullish(),
      reason: z.enum(reasons), details: z.string().max(500).nullish(),
    }).safeParse(req.body);
    if (!body.success) return res.status(400).json({ message: "Choose a reason." });
    const me = req.user as any;
    try {
      const { postId, commentId, reason, details } = body.data;
      const r = await posts.report(me.id, { postId, commentId }, reason as any, details ?? null);
      if (r.first || r.hidden) {
        const what = commentId ? `comment ${commentId} on post ${postId}` : `post ${postId}`;
        sendModerationEmail(adminEmails(), {
          subject: r.hidden ? `Balunce: ${what} hidden after ${REPORT_HIDE_AT} reports` : `Balunce: new report on ${what}`,
          lines: [`Reason: ${reasonLabel(reason)}`, ...(details ? [`Note: ${details}`] : []),
            r.hidden ? `It's now hidden from everyone but its author until you review it.` : `It's hidden from the person who reported it.`],
        }).catch(err => console.warn("[reports] email failed:", err?.message ?? err));
      }
      res.json({ ok: true });
    } catch (err) { postFail(res, err, "Couldn't send the report."); }
  });

  app.get("/api/blocks", async (req, res) => {
    if (!requireAuth(req, res)) return;
    try { res.json(await posts.blocked((req.user as any).id)); }
    catch (err) { postFail(res, err, "Couldn't load blocked accounts."); }
  });
  app.post("/api/blocks/:userId", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const target = postIdOf(req.params.userId);
    if (!target || !(await storage.getUserById(target))) return res.status(404).json({ message: "User not found" });
    try {
      await posts.block((req.user as any).id, target);
      await storage.challenges.removeFromOwned((req.user as any).id, target);
      res.json({ ok: true });
    }
    catch (err) { postFail(res, err, "Couldn't block them."); }
  });
  app.delete("/api/blocks/:userId", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const target = postIdOf(req.params.userId);
    if (!target) return res.status(400).json({ message: "Invalid user" });
    try { await posts.unblock((req.user as any).id, target); res.json({ ok: true }); }
    catch (err) { postFail(res, err, "Couldn't unblock them."); }
  });

  app.get("/api/admin/reports", async (req, res) => {
    if (!requireAuth(req, res)) return;
    if (!isAdmin(req.user as any)) return res.sendStatus(403);
    try { res.json(await posts.openReports((req.user as any).id)); }
    catch (err) { postFail(res, err, "Couldn't load reports."); }
  });
  app.post("/api/admin/reports/resolve", async (req, res) => {
    if (!requireAuth(req, res)) return;
    if (!isAdmin(req.user as any)) return res.sendStatus(403);
    const body = z.object({ postId: z.number().int().positive(), commentId: z.number().int().positive().nullish(), action: z.enum(["remove", "keep"]) }).safeParse(req.body);
    if (!body.success) return res.status(400).json({ message: "Invalid request" });
    try { await posts.resolveReport(body.data, body.data.action); res.json({ ok: true }); }
    catch (err) { postFail(res, err, "Couldn't update the report."); }
  });

  /** PATCH /api/posts/:id { audience } — the author changes who can see it */
  app.patch("/api/posts/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const id = postIdOf(req.params.id);
    if (!id || !isAudience(req.body?.audience)) return res.status(400).json({ message: "Invalid request" });
    try {
      if (!(await posts.setAudience((req.user as any).id, id, req.body.audience))) return res.status(404).json({ message: "Post not found" });
      res.json(await posts.get((req.user as any).id, id));
    } catch (err) { postFail(res, err, "Couldn't change who can see this."); }
  });

  app.delete("/api/posts/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const id = postIdOf(req.params.id);
    if (!id) return res.status(400).json({ message: "Invalid post" });
    try {
      if (!(await posts.remove((req.user as any).id, id))) return res.status(404).json({ message: "Post not found" });
      res.json({ ok: true });
    } catch (err) { postFail(res, err, "Couldn't delete the post."); }
  });

  /** POST /api/posts/:id/like { liked } */
  app.post("/api/posts/:id/like", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const id = postIdOf(req.params.id);
    if (!id) return res.status(400).json({ message: "Invalid post" });
    const me = (req.user as any).id;
    try {
      const on = req.body?.liked !== false;
      const r = await posts.setLike(me, id, on);
      res.json(r);
      const p = await posts.get(me, id);
      if (p && !p.mine) {
        if (on) notify(p.author.id, me, "like", { postId: id, ref: `like:${id}:${me}` });
        else inbox.retract(p.author.id, `like:${id}:${me}`).catch(() => {});
      }
    } catch (err) { postFail(res, err, "Couldn't update the like."); }
  });

  app.get("/api/posts/:id/comments", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const id = postIdOf(req.params.id);
    if (!id) return res.status(400).json({ message: "Invalid post" });
    try {
      const list = await posts.comments((req.user as any).id, id);
      if (!list) return res.status(404).json({ message: "Post not found" });
      res.json(list);
    } catch (err) { postFail(res, err, "Couldn't load comments."); }
  });

  app.post("/api/posts/:id/comments", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const id = postIdOf(req.params.id);
    if (!id) return res.status(400).json({ message: "Invalid post" });
    try {
      const me = (req.user as any).id;
      const body = String(req.body?.body ?? "");
      await posts.addComment(me, id, body);
      res.json(await posts.comments(me, id));
      const p = await posts.get(me, id);
      if (p) {
        if (!p.mine) notify(p.author.id, me, "comment", { postId: id, text: body.trim() });
        void notifyMentions(me, id, body, [p.author.id]).catch(() => {});
      }
    } catch (err) { postFail(res, err, "Couldn't post your comment."); }
  });

  app.delete("/api/post-comments/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const id = postIdOf(req.params.id);
    if (!id) return res.status(400).json({ message: "Invalid comment" });
    try {
      if (!(await posts.deleteComment((req.user as any).id, id))) return res.status(404).json({ message: "Comment not found" });
      res.json({ ok: true });
    } catch (err) { postFail(res, err, "Couldn't delete the comment."); }
  });

  /** Post photos load by an address with a random key, handed out only with the post. */
  app.get("/api/post-photos/:id", async (req, res) => {
    const id = postIdOf(req.params.id);
    const key = String(req.query.k ?? "");
    if (!id || !/^[a-f0-9]{24}$/.test(key)) return res.sendStatus(404);
    try {
      const data = await posts.photo(id, key);
      const m = data?.match(/^data:(image\/[a-z]+);base64,(.+)$/);
      if (!m) return res.sendStatus(404);
      res.set("Content-Type", m[1]);
      res.set("Cache-Control", "private, max-age=31536000, immutable");
      res.send(Buffer.from(m[2], "base64"));
    } catch { res.sendStatus(500); }
  });

  // ── Social / Friends ───────────────────────────────────────────────────────

  /** Deterministic avatar colour derived from userId */
  function friendColor(id: number): string {
    const COLORS = ["#f8c8dc", "#c8e84c", "#ffb88c", "#9bd1ff", "#d3a8ff", "#a8f0c6", "#ffd6a5", "#b5ead7"];
    return COLORS[id % COLORS.length];
  }

  /** Build public friend card (name, stats, color) for a userId */
  async function buildFriendCard(friendUserId: number) {
    const user = await storage.getUserById(friendUserId);
    if (!user) return null;
    const score = await storage.getScore(friendUserId);
    return {
      id:       user.id,
      name:     user.name,
      bio:      user.bio ?? null,
      username: user.username ?? null,
      website:  user.website ?? null,
      avatarUrl: avatarUrl(user),
      coverUrl: coverUrl(user),
      initials: (user.name[0] ?? "?").toUpperCase(),
      color:    friendColor(user.id),
      streak:   score.streak,
      points:   score.points,
      workouts: score.workouts,
      prs:      score.prs,
    };
  }

  // Per-user metrics for the head-to-head comparison over a trailing window.
  async function compareMetrics(userId: number, periodDays: number) {
    const since = new Date();
    since.setDate(since.getDate() - periodDays);
    const sinceStr = periodDays >= 9999 ? "0000-00-00" : since.toISOString().slice(0, 10);

    const [user, profile, latestM, strengthSets, activeDates] = await Promise.all([
      storage.getUserById(userId),
      storage.getProfile(userId),
      storage.getLatestMeasurement(userId),
      storage.getStrengthSets(userId),
      storage.getActivityDates(userId),
    ]);

    const bwKg = latestM ? latestM.weightGrams / 1000 : 0;
    const sex  = profile?.sex ?? "male";
    const bests = sessionBests(strengthSets);
    const cur   = currentBests(bests); // Map<exerciseId, {name, e1rmKg}>

    let bestWilks = 0, bestWilksLift = "";
    let bestLiftKg = 0, bestLiftName = "";
    for (const { name, e1rmKg } of cur.values()) {
      const w = wilksScore(e1rmKg, bwKg, sex);
      if (w > bestWilks) { bestWilks = w; bestWilksLift = name; }
      if (e1rmKg > bestLiftKg) { bestLiftKg = e1rmKg; bestLiftName = name; }
    }

    // Active + training days within the window
    const windowDays = Math.min(periodDays, 3650);
    let activeDays = 0;
    for (let i = 0; i < windowDays; i++) {
      const d = new Date(); d.setDate(d.getDate() - i);
      if (activeDates.has(d.toISOString().slice(0, 10))) activeDays++;
    }
    const trainingDays = new Set(strengthSets.filter(s => s.date >= sinceStr).map(s => s.date)).size;

    return {
      name: user?.name ?? "User",
      bwKg, sex,
      streak:       (await storage.getWeeklyStreak(userId)).weeks,
      activeDays,
      trainingDays,
      progressPct:    avgProgressPct(bests, sinceStr),
      progressAbsLbs: Math.round(avgProgressAbsKg(bests, sinceStr) * 2.20462 * 10) / 10,
      bestWilks:    Math.round(bestWilks * 10) / 10,
      bestWilksLift,
      bestLiftLbs:  Math.round(bestLiftKg * 2.20462),
      bestLiftName,
      bestLifts:    cur, // for shared-lift comparison
    };
  }

  /** GET /api/users/search?q= — search platform users by name or email */
  app.get("/api/users/search", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    const q = String(req.query.q ?? "").trim();
    const [found, blocked] = await Promise.all([storage.searchUsers(userId, q), posts.blockedEither(userId)]);
    const results = found.filter(u => !blocked.has(u.id));
    res.json(results.map(u => ({
      id:               u.id,
      name:             u.name,
      initials:         (u.name[0] ?? "?").toUpperCase(),
      color:            friendColor(u.id),
      avatarUrl:        avatarUrl(u),
      username:         u.username ?? null,
      bio:              u.bio ?? null,
      friendshipStatus: u.friendshipStatus,
      friendshipId:     u.friendshipId,
      followsMe:        u.followsMe,
    })));
  });

  /** POST /api/friends/request-by-id — send friend request by user ID */
  app.post("/api/friends/request-by-id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    const { targetId } = z.object({ targetId: z.number().int().positive() }).parse(req.body);
    if (targetId === userId) return res.status(400).json({ message: "You can't follow yourself" });
    if (await posts.isBlocked(userId, targetId)) return res.status(403).json({ message: "You can't follow this person." });
    const existing = await storage.getFriendship(userId, targetId);
    if (existing) return res.status(409).json({ message: existing.status === "accepted" ? "You already follow them" : "Follow request already sent" });
    const target = await storage.getUserById(targetId);
    if (!target) return res.status(404).json({ message: "User not found" });
    const f = await storage.sendFriendRequest(userId, targetId);
    notify(targetId, userId, "follow_request", { ref: `follow:${userId}` });
    res.status(201).json(f);
  });

  /** GET /api/friends — list accepted friends with stats */
  app.get("/api/friends", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    const friends = await storage.getFriends(userId);
    const cards = await Promise.all(friends.map(f => buildFriendCard(f.friend.id)));
    res.json(cards.filter(Boolean));
  });

  // ── Daily activity: steps, sleep, distance, calories burned ────────────────
  const ACT_DATE = /^\d{4}-\d{2}-\d{2}$/;
  const isoDay = (d: Date) => d.toISOString().slice(0, 10);
  const shiftDay = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return isoDay(d); };

  /**
   * Calories burned estimate for days without a device reading.
   * Workouts: MET by how hard the session was (lbs moved per minute), 3.5 (light) to 6 (hard),
   * active part only (MET − 1) × kg × hours. Steps: ~0.0005 kcal per step per kg (≈0.04 kcal/step
   * at 80 kg); if only distance is known, ~0.6 kcal per kg per km.
   */
  function estimateActiveKcal(kg: number, loads: { minutes: number | null; sets: number; volumeLbs: number }[], steps: number | null, distanceM: number | null) {
    let workoutKcal = 0;
    for (const w of loads) {
      const minutes = w.minutes && w.minutes > 0 ? Math.min(w.minutes, 240) : Math.max(15, w.sets * 2.5);
      const lbsPerMin = w.volumeLbs / minutes;
      const met = Math.max(3.5, Math.min(6, 3.5 + lbsPerMin / 250));
      workoutKcal += (met - 1) * kg * (minutes / 60);
    }
    const moveKcal = steps != null && steps > 0 ? steps * 0.0005 * kg
      : distanceM != null && distanceM > 0 ? 0.6 * kg * (distanceM / 1000) : 0;
    return { total: Math.round(workoutKcal + moveKcal), workoutKcal: Math.round(workoutKcal), moveKcal: Math.round(moveKcal) };
  }

  async function bodyKg(userId: number) {
    const m = await storage.getLatestMeasurement(userId);
    return m?.weightGrams ? m.weightGrams / 1000 : 75;
  }

  /**
   * GET /api/activity?start=YYYY-MM-DD&end=YYYY-MM-DD (at most 120 days)
   * Each day's steps, sleep, distance and calories burned (device or entered,
   * otherwise estimated), plus the user's step and sleep goals.
   */
  app.get("/api/activity", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const start = String(req.query.start ?? ""), end = String(req.query.end ?? "");
    if (!ACT_DATE.test(start) || !ACT_DATE.test(end) || end < start || (Date.parse(end) - Date.parse(start)) / 86_400_000 > 120) {
      return res.status(400).json({ message: "Invalid date range" });
    }
    const userId = (req.user as any).id;
    try {
      const [rows, goals, loads, kg, apple, entries] = await Promise.all([
        storage.getActivity(userId, start, end),
        storage.getActivityGoals(userId),
        storage.getWorkoutLoads(userId, start, end),
        bodyKg(userId),
        storage.getHealthImportStatus(userId),
        storage.getDistanceEntries(userId, start, end),
      ]);
      const byDate = new Map(rows.map(r => [r.date, r]));
      const dates = new Set<string>([...rows.map(r => r.date), ...loads.map(l => l.date), ...entries.map(e => e.date)]);
      const days = [...dates].sort().map(date => {
        const r = byDate.get(date);
        // Distance: the logged runs, unless the device's day total is bigger (it already includes them)
        const runs = entries.filter(e => e.date === date).map(e => ({ id: e.id, meters: Math.round(e.meters), durationSec: e.durationSec }));
        const logged = runs.reduce((s, e) => s + e.meters, 0);
        const device = r?.distanceM ?? null;
        const distanceM = device == null && !runs.length ? null : Math.max(device ?? 0, logged);
        const distanceSource = distanceM == null ? null : device != null && device >= logged ? (r?.distanceSource ?? null) : "manual";
        const est = estimateActiveKcal(kg, loads.filter(l => l.date === date), r?.steps ?? null, distanceM);
        return {
          date,
          steps: r?.steps ?? null, stepsSource: r?.stepsSource ?? null,
          sleepMinutes: r?.sleepMinutes ?? null, sleepSource: r?.sleepSource ?? null,
          distanceM, distanceSource, deviceDistanceM: device, distanceEntries: runs,
          activeKcal: r?.activeKcal ?? null, activeKcalSource: r?.activeKcalSource ?? null,
          estimatedKcal: est.total, estimatedWorkoutKcal: est.workoutKcal, estimatedMoveKcal: est.moveKcal,
        };
      });
      res.json({ days, goals, appleHealth: apple });
    } catch (err) {
      console.error("activity error:", (err as Error).message);
      res.status(500).json({ message: "Couldn't load activity" });
    }
  });

  const actManual = z.object({
    steps: z.number().int().min(0).max(200_000).nullable().optional(),
    sleepMinutes: z.number().int().min(0).max(1440).nullable().optional(),
    distanceM: z.number().min(0).max(500_000).nullable().optional(),
    activeKcal: z.number().int().min(0).max(15_000).nullable().optional(),
  }).strict();

  /** PUT /api/activity/:date — values the user typed in (null clears one). */
  app.put("/api/activity/:date", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const date = req.params.date;
    const parsed = actManual.safeParse(req.body);
    if (!ACT_DATE.test(date) || date < "2010-01-01" || date > shiftDay(isoDay(new Date()), 1) || !parsed.success) {
      return res.status(400).json({ message: "Invalid entry" });
    }
    const b = parsed.data, values: Record<string, unknown> = {};
    if (b.steps !== undefined)        Object.assign(values, { steps: b.steps, stepsSource: b.steps == null ? null : "manual" });
    if (b.sleepMinutes !== undefined) Object.assign(values, { sleepMinutes: b.sleepMinutes, sleepSource: b.sleepMinutes == null ? null : "manual" });
    if (b.activeKcal !== undefined)   Object.assign(values, { activeKcal: b.activeKcal, activeKcalSource: b.activeKcal == null ? null : "manual" });
    // Distance is logged as entries now; an older app's single number replaces that day's entries
    if (b.distanceM !== undefined) await storage.replaceDistanceEntries((req.user as any).id, date, b.distanceM);
    if (!Object.keys(values).length && b.distanceM === undefined) return res.status(400).json({ message: "Nothing to save" });
    if (Object.keys(values).length) await storage.upsertActivity((req.user as any).id, date, values);
    awardActivityBadges((req.user as any).id);
    res.json({ ok: true });
  });

  /** Step and distance badges, checked in the background after activity is saved. */
  const awardActivityBadges = (userId: number) => {
    void checkAndAwardBadges(userId).then(b => postBadges(userId, b)).catch(err => console.warn("[activity] badge check failed:", err?.message ?? err));
  };

  // ── Logged runs/walks: several a day, each with an optional time ──
  const distEntry = z.object({
    meters: z.number().positive().max(500_000),
    durationSec: z.number().int().min(1).max(48 * 3600).nullable().optional(),
  }).strict();

  /** POST /api/activity/distance { date, meters, durationSec? } */
  app.post("/api/activity/distance", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const parsed = distEntry.extend({ date: z.string().regex(ACT_DATE) }).safeParse(req.body);
    if (!parsed.success || parsed.data.date < "2010-01-01" || parsed.data.date > shiftDay(isoDay(new Date()), 1)) {
      return res.status(400).json({ message: "Invalid entry" });
    }
    const { date, meters, durationSec } = parsed.data;
    const entry = await storage.addDistanceEntry((req.user as any).id, date, meters, durationSec ?? null);
    awardActivityBadges((req.user as any).id);
    res.status(201).json(entry);
  });

  /** PATCH /api/activity/distance/:id { meters?, durationSec? } */
  app.patch("/api/activity/distance/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const parsed = distEntry.partial().safeParse(req.body);
    if (!parsed.success || !Object.keys(parsed.data).length) return res.status(400).json({ message: "Invalid entry" });
    const row = await storage.updateDistanceEntry(Number(req.params.id), (req.user as any).id, parsed.data);
    if (!row) return res.sendStatus(404);
    awardActivityBadges((req.user as any).id);
    res.json(row);
  });

  app.delete("/api/activity/distance/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const ok = await storage.deleteDistanceEntry(Number(req.params.id), (req.user as any).id);
    res.sendStatus(ok ? 204 : 404);
  });

  app.patch("/api/activity/goals", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const parsed = z.object({
      steps: z.number().int().min(500).max(100_000).optional(),
      sleepMinutes: z.number().int().min(180).max(840).optional(),
      // null = follow the active routine
      workoutsPerWeek: z.number().int().min(1).max(7).nullable().optional(),
    }).strict().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Steps 500–100,000; sleep 3–14 hours; 1–7 workouts a week" });
    res.json(await storage.setActivityGoals((req.user as any).id, parsed.data));
  });

  // Apple Health sync through an Apple Shortcut: the user creates a private token here and
  // pastes it into the Shortcut, which posts their totals to /api/activity/import.
  app.get("/api/activity/apple-health", async (req, res) => {
    if (!requireAuth(req, res)) return;
    res.json(await storage.getHealthImportStatus((req.user as any).id));
  });
  app.post("/api/activity/apple-health/token", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const token = await storage.createHealthImportToken((req.user as any).id);
    // Behind Render's proxy req.protocol is "http"; the forwarded header has the real one
    const proto = String(req.get("x-forwarded-proto") ?? req.protocol).split(",")[0].trim();
    res.json({ token, endpoint: `${proto}://${req.get("host")}/api/activity/import` });
  });
  app.delete("/api/activity/apple-health/token", async (req, res) => {
    if (!requireAuth(req, res)) return;
    await storage.deleteHealthImportToken((req.user as any).id);
    res.sendStatus(204);
  });

  /** "6,240" → 6240, "7,5" → 7.5, "7.5 hr" → 7.5 */
  function looseNumber(v: unknown): number | null {
    if (typeof v === "number") return Number.isFinite(v) ? v : null;
    if (Array.isArray(v)) { const ns = v.map(looseNumber).filter((n): n is number => n != null); return ns.length ? ns.reduce((a, b) => a + b, 0) : null; }
    if (typeof v !== "string") return null;
    let s = v.trim().replace(/\s/g, "");
    if (/^\d{1,3}(,\d{3})+(\.\d+)?/.test(s)) s = s.replace(/,/g, "");
    else s = s.replace(",", ".");
    const m = s.match(/-?\d+(\.\d+)?/);
    return m ? Number(m[0]) : null;
  }
  /** Sleep sent as minutes, hours, seconds or text like "7 hr 32 min" → minutes. */
  function sleepToMinutes(b: any): number | null {
    if (b.sleepMinutes != null) return looseNumber(b.sleepMinutes);
    if (b.sleepHours != null) { const h = looseNumber(b.sleepHours); return h == null ? null : h * 60; }
    const v = b.sleep;
    if (v == null) return null;
    if (typeof v === "string") {
      const hr = v.match(/(\d+(?:[.,]\d+)?)\s*h/i), mi = v.match(/(\d+)\s*m(?!s)/i);
      if (hr || mi) return (hr ? Number(hr[1].replace(",", ".")) * 60 : 0) + (mi ? Number(mi[1]) : 0);
    }
    const n = looseNumber(v);
    if (n == null) return null;
    return n <= 24 ? n * 60 : n <= 1440 ? n : n / 60; // hours, minutes or seconds
  }

  /**
   * POST /api/activity/import — called by the user's Apple Shortcut, not the app.
   * Header X-Import-Token: <private token>. JSON body, every field optional:
   * { date: "YYYY-MM-DD", steps, sleep | sleepHours | sleepMinutes, distance, distanceUnit: "mi"|"km"|"m", activeCalories }
   */
  app.post("/api/activity/import", async (req, res) => {
    const token = String(req.headers["x-import-token"] ?? "").trim();
    if (!token || token.length > 100) return res.status(401).json({ message: "Missing token" });
    const userId = await storage.userForHealthImportToken(token);
    if (!userId) return res.status(401).json({ message: "This sync link was turned off. Make a new one in the app." });

    const b = req.body ?? {};
    const today = isoDay(new Date());
    const date = typeof b.date === "string" && ACT_DATE.test(b.date.trim()) ? b.date.trim() : today;
    if (date < shiftDay(today, -60) || date > shiftDay(today, 1)) return res.status(400).json({ message: "Date out of range" });

    const values: Record<string, unknown> = {};
    const steps = looseNumber(b.steps);
    if (steps != null && steps >= 0 && steps <= 200_000) Object.assign(values, { steps: Math.round(steps), stepsSource: "apple_health" });
    const sleep = sleepToMinutes(b);
    if (sleep != null && sleep > 0 && sleep <= 1440) Object.assign(values, { sleepMinutes: Math.round(sleep), sleepSource: "apple_health" });
    const dist = looseNumber(b.distance);
    if (dist != null && dist >= 0) {
      let unit = String(b.distanceUnit ?? (typeof b.distance === "string" ? b.distance : "")).toLowerCase();
      if (!/mi|km|m\b|meter/.test(unit)) {
        const profile = await storage.getProfile(userId);
        unit = profile?.weightUnitPref === "kg" ? "km" : "mi";
      }
      const meters = unit.includes("mi") ? dist * 1609.344 : unit.includes("km") ? dist * 1000 : dist;
      if (meters <= 500_000) Object.assign(values, { distanceM: Math.round(meters), distanceSource: "apple_health" });
    }
    const kcal = looseNumber(b.activeCalories ?? b.activeEnergy);
    if (kcal != null && kcal >= 0 && kcal <= 15_000) Object.assign(values, { activeKcal: Math.round(kcal), activeKcalSource: "apple_health" });

    if (!Object.keys(values).length) return res.status(400).json({ message: "No steps, sleep, distance or calories in the request" });
    await storage.upsertActivity(userId, date, values);
    awardActivityBadges(userId);
    res.json({ ok: true, date, saved: Object.keys(values).filter(k => !k.endsWith("Source")) });
  });

  /** GET /api/friends/distance-leaderboard?days=7 — me + friends by distance covered. */
  app.get("/api/friends/distance-leaderboard", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    const days = Math.max(1, Math.min(Number(req.query.days) || 7, 90));
    const end = shiftDay(isoDay(new Date()), 1), start = shiftDay(isoDay(new Date()), -(days - 1));
    const friends = await storage.getFriends(userId);
    const ids = [userId, ...friends.map(f => f.friend.id)];
    const totals = await storage.getDistanceTotals(ids, start, end);
    const cards = (await Promise.all(ids.map(buildFriendCard))).filter(Boolean) as any[];
    const rows = cards.map(c => ({
      id: c.id, name: c.name, username: c.username, avatarUrl: c.avatarUrl, initials: c.initials, color: c.color,
      distanceM: Math.round(totals.get(c.id) ?? 0), isMe: c.id === userId,
    })).sort((a, b) => b.distanceM - a.distanceM);
    res.json({ days, rows });
  });

  // Leaderboard = me + friends with real points/streaks, ranked. (Must be before
  // "/api/friends/:id" so "leaderboard" isn't parsed as an id.)
  app.get("/api/friends/leaderboard", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    const friends = await storage.getFriends(userId);
    const ids = [userId, ...friends.map(f => f.friend.id)];
    const cards = (await Promise.all(ids.map(buildFriendCard))).filter(Boolean) as any[];
    cards.forEach(c => { c.isMe = c.id === userId; });
    cards.sort((a, b) => (b.points ?? 0) - (a.points ?? 0));
    res.json(cards);
  });

  // Head-to-head comparison between the current user and a friend.
  app.get("/api/friends/:id/compare", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId   = (req.user as any).id;
    const friendId = Number(req.params.id);
    if (userId !== friendId && !(await storage.areFriends(userId, friendId))) {
      return res.status(403).json({ message: "Not friends" });
    }
    const periodDays = Math.max(1, Math.min(Number(req.query.period) || 90, 9999));

    const [me, fr] = await Promise.all([
      compareMetrics(userId, periodDays),
      compareMetrics(friendId, periodDays),
    ]);

    const decide = (a: number, b: number) => a > b ? "me" : b > a ? "friend" : "tie";

    // Consistency: active days in window, tie-broken by current streak — same in either mode.
    const consistencyRound = { key: "consistency", label: "Consistency",
      winner: me.activeDays !== fr.activeDays ? decide(me.activeDays, fr.activeDays) : decide(me.streak, fr.streak) };

    // Fair mode: normalized for bodyweight/sex (Wilks) and relative to each person's own baseline (%).
    const rounds = [
      consistencyRound,
      { key: "progress", label: "Progress",
        winner: decide(me.progressPct, fr.progressPct) },
      { key: "strength", label: "Strength (Wilks)",
        winner: decide(me.bestWilks, fr.bestWilks) },
    ];

    // Absolute mode: raw numbers — actual weight lifted, actual lbs gained.
    const roundsAbsolute = [
      consistencyRound,
      { key: "progress", label: "Progress",
        winner: decide(me.progressAbsLbs, fr.progressAbsLbs) },
      { key: "strength", label: "Strength",
        winner: decide(me.bestLiftLbs, fr.bestLiftLbs) },
    ];

    // Shared lifts both have logged — includes both Wilks (fair) and raw lbs (absolute).
    const sharedLifts: any[] = [];
    for (const [exId, mine] of me.bestLifts) {
      const theirs = fr.bestLifts.get(exId);
      if (!theirs) continue;
      const meWilks = Math.round(wilksScore(mine.e1rmKg, me.bwKg, me.sex) * 10) / 10;
      const frWilks = Math.round(wilksScore(theirs.e1rmKg, fr.bwKg, fr.sex) * 10) / 10;
      const meLbs = Math.round(mine.e1rmKg * 2.20462);
      const friendLbs = Math.round(theirs.e1rmKg * 2.20462);
      sharedLifts.push({
        name: mine.name,
        meLbs, friendLbs,
        meWilks, friendWilks: frWilks,
        winner: decide(meWilks, frWilks),
        winnerAbsolute: decide(meLbs, friendLbs),
      });
    }
    sharedLifts.sort((a, b) => Math.max(b.meWilks, b.friendWilks) - Math.max(a.meWilks, a.friendWilks));

    const tally = (rs: typeof rounds) => {
      const meWins = rs.filter(r => r.winner === "me").length;
      const frWins = rs.filter(r => r.winner === "friend").length;
      return { me: meWins, friend: frWins, winner: meWins > frWins ? "me" : frWins > meWins ? "friend" : "tie" } as const;
    };

    const strip = (m: typeof me) => ({
      name: m.name, streak: m.streak, activeDays: m.activeDays, trainingDays: m.trainingDays,
      progressPct: m.progressPct, progressAbsLbs: m.progressAbsLbs,
      bestWilks: m.bestWilks, bestWilksLift: m.bestWilksLift,
      bestLiftLbs: m.bestLiftLbs, bestLiftName: m.bestLiftName,
    });

    res.json({
      period: periodDays,
      me: strip(me),
      friend: strip(fr),
      rounds,
      roundsAbsolute,
      sharedLifts: sharedLifts.slice(0, 8),
      overall: tally(rounds),
      overallAbsolute: tally(roundsAbsolute),
    });
  });

  // ── Side-by-side comparison: period stats, muscle split, shared exercises ──
  const SPLIT_AXES = ["back", "chest", "core", "shoulders", "arms", "legs"] as const;
  type SplitAxis = typeof SPLIT_AXES[number];
  const splitAxis = (muscle: string): SplitAxis | null => {
    const m = muscle.toLowerCase();
    if (m.includes("chest") || m.includes("pec")) return "chest";
    if (m.includes("delt") || m.includes("shoulder") || m.includes("rotator")) return "shoulders";
    if (m.includes("bicep") || m.includes("tricep") || m.includes("forearm") || m.includes("brachialis") || m.includes("arm")) return "arms";
    if (m.includes("core") || m.includes("abs") || m.includes("abdom") || m.includes("oblique") || m.includes("hip flexor")) return "core";
    if (m.includes("glute") || m.includes("quad") || m.includes("hamstring") || m.includes("calf") || m.includes("calves") || m.includes("adductor") || m.includes("abductor") || m.includes("leg")) return "legs";
    if (m.includes("back") || m.includes("lat") || m.includes("trap") || m.includes("rhomboid")) return "back";
    return null;
  };
  const exKey = (name: string) => name.trim().toLowerCase().replace(/\s+/g, " ");
  const LBS = 2.20462 / 1000; // grams → lbs
  type NamedSet = { date: string; name: string; muscle: string; reps: number; weightGrams: number };

  async function compareFriendAccess(req: any, res: any): Promise<{ userId: number; friendId: number } | null> {
    if (!requireAuth(req, res)) return null;
    const userId = (req.user as any).id;
    const friendId = Number(req.params.id);
    if (!Number.isInteger(friendId) || friendId <= 0) { res.status(400).json({ message: "Invalid user" }); return null; }
    if (userId !== friendId && !(await storage.areFriends(userId, friendId))) { res.status(403).json({ message: "Not friends" }); return null; }
    return { userId, friendId };
  }

  /** % gain in heaviest weight on one exercise: best in the window vs the best before it
   *  (or, with no earlier history, vs the first session in the window). */
  function liftGain(sets: NamedSet[], sinceStr: string): { pct: number; fromLbs: number; toLbs: number } | null {
    const byDate = new Map<string, number>();
    for (const s of sets) if (s.weightGrams > 0) byDate.set(s.date, Math.max(byDate.get(s.date) ?? 0, s.weightGrams));
    const dates = [...byDate.keys()].sort();
    const before = dates.filter(d => d < sinceStr);
    const during = dates.filter(d => d >= sinceStr);
    if (during.length === 0) return null;
    let base: number;
    if (before.length) base = Math.max(...before.map(d => byDate.get(d)!));
    else if (during.length >= 2) base = byDate.get(during[0])!;
    else return null;
    const best = Math.max(...during.map(d => byDate.get(d)!));
    if (base <= 0) return null;
    return { pct: Math.round(((best - base) / base) * 100), fromLbs: Math.round(base * LBS), toLbs: Math.round(best * LBS) };
  }

  function windowTotals(sessions: { date: string; minutes: number; volumeGrams: number }[], from: string, to: string) {
    const w = sessions.filter(s => s.date >= from && s.date < to);
    return {
      workouts:  w.length,
      minutes:   Math.round(w.reduce((t, s) => t + (s.minutes || 0), 0)),
      volumeLbs: Math.round(w.reduce((t, s) => t + (s.volumeGrams || 0), 0) * LBS),
    };
  }

  /** GET /api/friends/:id/compare/stats?period=days — you vs them over a period */
  app.get("/api/friends/:id/compare/stats", async (req, res) => {
    const ids = await compareFriendAccess(req, res);
    if (!ids) return;
    const periodDays = Math.max(1, Math.min(Number(req.query.period) || 30, 9999));
    const allTime = periodDays >= 9999;
    const day = (back: number) => { const d = new Date(); d.setDate(d.getDate() - back); return d.toISOString().slice(0, 10); };
    const sinceStr = allTime ? "0000-00-00" : day(periodDays);
    const prevStr  = allTime ? null : day(periodDays * 2);
    const endStr   = "9999-12-31";

    const load = async (uid: number) => {
      const [sessions, sets] = await Promise.all([storage.getTrainingSessions(uid), storage.getNamedSets(uid)]);
      return { sessions, sets };
    };
    const [meData, frData] = await Promise.all([load(ids.userId), load(ids.friendId)]);

    const groupByExercise = (sets: NamedSet[]) => {
      const m = new Map<string, { name: string; muscle: string; sets: NamedSet[] }>();
      for (const s of sets) {
        const k = exKey(s.name);
        const cur = m.get(k) ?? { name: s.name, muscle: s.muscle, sets: [] };
        cur.sets.push(s);
        m.set(k, cur);
      }
      return m;
    };
    const meEx = groupByExercise(meData.sets), frEx = groupByExercise(frData.sets);
    const sharedKeys = [...meEx.keys()].filter(k => frEx.has(k));

    const side = (data: typeof meData, ex: typeof meEx) => {
      const split = Object.fromEntries(SPLIT_AXES.map(a => [a, 0])) as Record<SplitAxis, number>;
      for (const s of data.sets) {
        if (s.date < sinceStr) continue;
        const a = splitAxis(s.muscle);
        if (a) split[a]++;
      }
      // Biggest % gain in heaviest weight on an exercise you both do
      let bestGain: { name: string; pct: number; fromLbs: number; toLbs: number } | null = null;
      for (const k of sharedKeys) {
        const g = liftGain(ex.get(k)!.sets, sinceStr);
        if (g && (!bestGain || g.pct > bestGain.pct)) bestGain = { name: ex.get(k)!.name, ...g };
      }
      return {
        ...windowTotals(data.sessions, sinceStr, endStr),
        // Same-length period right before this one, for each person's own change
        previous: prevStr ? windowTotals(data.sessions, prevStr, sinceStr) : null,
        split,
        bestGain,
      };
    };

    const common = sharedKeys.map(k => ({
      name: meEx.get(k)!.name,
      muscle: meEx.get(k)!.muscle || frEx.get(k)!.muscle,
      meSets: meEx.get(k)!.sets.length,
      friendSets: frEx.get(k)!.sets.length,
    })).sort((a, b) => (b.meSets + b.friendSets) - (a.meSets + a.friendSets));

    res.json({ period: periodDays, me: side(meData, meEx), friend: side(frData, frEx), common: common.slice(0, 40) });
  });

  /** GET /api/friends/:id/compare/exercise?name= — strength head-to-head on one exercise, all time */
  app.get("/api/friends/:id/compare/exercise", async (req, res) => {
    const ids = await compareFriendAccess(req, res);
    if (!ids) return;
    const name = typeof req.query.name === "string" ? req.query.name.slice(0, 120) : "";
    if (!name) return res.status(400).json({ message: "name required" });
    const key = exKey(name);
    const statsFor = async (uid: number) => {
      const [all, latest] = await Promise.all([storage.getNamedSets(uid), storage.getLatestMeasurement(uid)]);
      const sets = all.filter(s => exKey(s.name) === key);
      if (sets.length === 0) return null;
      let heaviest = 0, bestSet = 0, bestSetText = "", mostReps = 0;
      for (const s of sets) {
        const w = s.weightGrams * LBS;
        heaviest = Math.max(heaviest, w);
        if (w * s.reps > bestSet) { bestSet = w * s.reps; bestSetText = `${Math.round(w)} lbs × ${s.reps}`; }
        mostReps = Math.max(mostReps, s.reps);
      }
      const bwLbs = latest ? latest.weightGrams * LBS : 0;
      const gain = liftGain(sets, "0000-00-00");
      return {
        heaviestLbs: Math.round(heaviest),
        bestSetLbs: Math.round(bestSet), bestSetText, mostReps,
        sets: sets.length, sessions: new Set(sets.map(s => s.date)).size,
        // Fair mode: relative to bodyweight and to their own starting point (bodyweight itself isn't sent)
        perBodyweight: bwLbs > 0 && heaviest > 0 ? Math.round((heaviest / bwLbs) * 100) / 100 : null,
        gainPct: gain?.pct ?? null,
        muscle: sets[0].muscle,
      };
    };
    const [me, friend] = await Promise.all([statsFor(ids.userId), statsFor(ids.friendId)]);
    res.json({ name, muscle: me?.muscle || friend?.muscle || "", me, friend });
  });

  /** GET /api/friends/requests — pending incoming requests */
  app.get("/api/friends/requests", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    const pending = await storage.getPendingRequests(userId);
    res.json(pending.map(p => ({
      id:        p.friendship.id,
      senderId:  p.sender.id,
      senderName: p.sender.name,
      avatarUrl: avatarUrl(p.sender),
      color:     friendColor(p.sender.id),
      initials:  (p.sender.name[0] ?? "?").toUpperCase(),
    })));
  });

  /** POST /api/friends/request — send friend request by email */
  app.post("/api/friends/request", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    const { email } = z.object({ email: z.string().email() }).parse(req.body);
    const target = await storage.getUserByEmail(email);
    if (!target) return res.status(404).json({ message: "No user with that email" });
    if (target.id === userId) return res.status(400).json({ message: "You can't follow yourself" });
    if (await posts.isBlocked(userId, target.id)) return res.status(403).json({ message: "You can't follow this person." });
    const existing = await storage.getFriendship(userId, target.id);
    if (existing) return res.status(409).json({ message: existing.status === "accepted" ? "You already follow them" : "Follow request already sent" });
    const f = await storage.sendFriendRequest(userId, target.id);
    notify(target.id, userId, "follow_request", { ref: `follow:${userId}` });
    res.status(201).json(f);
  });

  /** PATCH /api/friends/:id/accept — accept a pending request */
  app.patch("/api/friends/:id/accept", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    const f = await storage.acceptFriendRequest(Number(req.params.id), userId);
    if (!f) return res.status(404).json({ message: "Request not found" });
    notify(f.userId, userId, "follow_accepted", { ref: `accepted:${userId}` });
    inbox.retract(userId, `follow:${f.userId}`).catch(() => {});
    res.json(f);
  });

  /** DELETE /api/friends/:friendId — remove friend (by their userId, not friendship id) */
  app.delete("/api/friends/:friendId", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    await storage.removeFriendship(userId, Number(req.params.friendId));
    res.sendStatus(204);
  });

  /** GET /api/friends/:id — public profile card for a friend */
  app.get("/api/friends/:id", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId   = (req.user as any).id;
    const friendId = Number(req.params.id);
    // Allow self-lookup (for the /me card) or verified friend
    if (userId !== friendId && !(await storage.areFriends(userId, friendId))) {
      return res.status(403).json({ message: "Not friends" });
    }
    const card = await buildFriendCard(friendId);
    if (!card) return res.sendStatus(404);
    res.json(card);
  });

  /** GET /api/friends/:id/measurements — friend's weight history */
  app.get("/api/friends/:id/measurements", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId   = (req.user as any).id;
    const friendId = Number(req.params.id);
    if (userId !== friendId && !(await storage.areFriends(userId, friendId))) {
      return res.status(403).json({ message: "Not friends" });
    }
    const data = await storage.getMeasurements(friendId, 90);
    res.json(data);
  });

  /** GET /api/friends/:id/food-log/summary?period= — friend's nutrition summary */
  app.get("/api/friends/:id/food-log/summary", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId   = (req.user as any).id;
    const friendId = Number(req.params.id);
    if (userId !== friendId && !(await storage.areFriends(userId, friendId))) {
      return res.status(403).json({ message: "Not friends" });
    }
    const period = (req.query.period as string) || "1M";
    const data = await storage.getFoodLogSummary(friendId, period);
    res.json(data);
  });

  /** GET /api/friends/:id/exercises/:exerciseId/history — friend's strength history */
  app.get("/api/friends/:id/exercises/:exerciseId/history", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId     = (req.user as any).id;
    const friendId   = Number(req.params.id);
    const exerciseId = Number(req.params.exerciseId);
    if (userId !== friendId && !(await storage.areFriends(userId, friendId))) {
      return res.status(403).json({ message: "Not friends" });
    }
    const data = await storage.getExerciseHistory(exerciseId, friendId);
    res.json(data);
  });

  // ── Profile info (name, bio, photo) ────────────────────────────────────────
  app.patch("/api/me", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    const photo = z.string().regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/, "Photo must be a JPEG, PNG or WebP image")
      .max(3_000_000, "Photo is too large").nullable().optional();
    const parsed = z.object({
      name:   z.string().trim().min(1, "Name can't be empty").max(60).optional(),
      bio:    z.string().trim().max(160, "Bio is limited to 160 characters").nullable().optional(),
      username: z.string().trim().toLowerCase().transform(s => s.replace(/^@/, "")).nullable().optional(),
      website:  z.string().trim().max(200, "Website is too long").nullable().optional(),
      avatar: photo,
      cover:  photo,
    }).strict().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? "Invalid profile" });
    const { avatar, cover, ...info } = parsed.data;
    if (info.bio === "") info.bio = null;
    if (info.username === "") info.username = null;
    if (info.username) {
      const problem = usernameProblem(info.username);
      if (problem) return res.status(400).json({ message: problem });
      const owner = await storage.getUserByUsername(info.username);
      if (owner && owner.id !== userId) return res.status(409).json({ message: "That username is taken" });
    }
    if (info.website === "") info.website = null;
    if (info.website) {
      const site = normalizeWebsite(info.website);
      if (!site) return res.status(400).json({ message: "Enter a web address like example.com" });
      info.website = site;
    }
    let user = await storage.getUserById(userId);
    if (!user) return res.sendStatus(404);
    if (Object.keys(info).length) {
      try {
        user = await storage.updateUserProfileInfo(userId, info) ?? user;
      } catch (e: any) {
        // Someone claimed the same username a moment earlier
        if (e?.code === "23505") return res.status(409).json({ message: "That username is taken" });
        throw e;
      }
    }
    if (avatar !== undefined) user = await storage.setUserPhoto(userId, "avatar", avatar) ?? user;
    if (cover !== undefined) user = await storage.setUserPhoto(userId, "cover", cover) ?? user;
    res.json(publicMe(user));
  });

  /** Live check while typing a username on Edit profile */
  app.get("/api/users/username-available", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    const u = String(req.query.u ?? "").trim().toLowerCase().replace(/^@/, "");
    const problem = usernameProblem(u);
    if (problem) return res.json({ available: false, message: problem });
    const owner = await storage.getUserByUsername(u);
    res.json(owner && owner.id !== userId ? { available: false, message: "That username is taken" } : { available: true });
  });

  /** Profile and cover photos are public, like on most social apps; the URL changes when the photo does. */
  app.get("/api/users/:id/:kind(avatar|cover)", async (req, res) => {
    const data = await storage.getUserPhoto(Number(req.params.id), req.params.kind as "avatar" | "cover");
    const m = data?.match(/^data:(image\/[a-z]+);base64,(.+)$/);
    if (!m) return res.sendStatus(404);
    res.set("Content-Type", m[1]);
    res.set("Cache-Control", "public, max-age=31536000, immutable");
    res.send(Buffer.from(m[2], "base64"));
  });

  // ── Followers / following ──────────────────────────────────────────────────
  /** Everyone around me, with the state of the button next to each person */
  app.get("/api/follows", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    const rows = await storage.getFollowRows(userId);
    const ids = [...new Set(rows.map(r => (r.userId === userId ? r.friendId : r.userId)))];
    const people = await storage.usersByIds(ids);
    const scores = new Map(await Promise.all(ids.map(async id => [id, await storage.getScore(id)] as const)));

    const person = (id: number) => {
      const u = people.get(id);
      if (!u) return null;
      const mine = rows.find(r => r.userId === userId && r.friendId === id);
      const theirs = rows.find(r => r.userId === id && r.friendId === userId);
      const score = scores.get(id);
      return {
        id, name: u.name, username: u.username ?? null, bio: u.bio ?? null, avatarUrl: avatarUrl(u),
        initials: (u.name[0] ?? "?").toUpperCase(), color: friendColor(id),
        streak: score?.streak ?? 0, workouts: score?.workouts ?? 0,
        iFollow: mine?.status === "accepted" ? "following" : mine ? "requested" : "none",
        followsMe: theirs?.status === "accepted",
        requestId: theirs?.status === "pending" ? theirs.id : undefined,
      };
    };
    const list = (pick: (r: Friendship) => number | null) =>
      rows.map(pick).filter((id): id is number => id !== null).map(person).filter(Boolean)
        .sort((a: any, b: any) => a.name.localeCompare(b.name));

    res.json({
      followers: list(r => (r.friendId === userId && r.status === "accepted" ? r.userId : null)),
      following: list(r => (r.userId === userId && r.status === "accepted" ? r.friendId : null)),
      requests:  list(r => (r.friendId === userId && r.status === "pending" ? r.userId : null)),
      // Ids of people I've asked to follow who haven't answered yet
      sent:      rows.filter(r => r.userId === userId && r.status === "pending").map(r => r.friendId),
    });
  });

  /**
   * GET /api/users/:id/profile — what anyone can see about a person: name, bio,
   * photo, follower counts, badges and (on the app) their public posts.
   * Stats stay for followers (see /api/friends/:id).
   */
  app.get("/api/users/:id/profile", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const me = (req.user as any).id;
    // An id, or @username (from a mention)
    const raw = String(req.params.id);
    let id = Number(raw);
    try {
      if (raw.startsWith("@")) id = (await storage.getUserByUsername(raw.slice(1).toLowerCase()))?.id ?? 0;
      if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ message: "User not found" });
      if (id !== me && await posts.isBlocked(me, id)) return res.status(404).json({ message: "User not found" });
      const user = await storage.getUserById(id);
      if (!user) return res.status(404).json({ message: "User not found" });
      const rows = await storage.getFollowRows(id);
      const mine = rows.find(r => r.userId === me && r.friendId === id);
      const theirs = rows.find(r => r.userId === id && r.friendId === me);
      const earned = await storage.getUserBadges(id);
      res.json({
        id: user.id, name: user.name, username: user.username ?? null, bio: user.bio ?? null, website: user.website ?? null,
        avatarUrl: avatarUrl(user), coverUrl: coverUrl(user),
        initials: (user.name[0] ?? "?").toUpperCase(), color: friendColor(user.id),
        followers: rows.filter(r => r.friendId === id && r.status === "accepted").length,
        following: rows.filter(r => r.userId === id && r.status === "accepted").length,
        badges: earned.length,
        iFollow: id === me ? "self" : mine?.status === "accepted" ? "following" : mine ? "requested" : "none",
        followsMe: theirs?.status === "accepted",
      });
    } catch (err) { console.error(err); res.status(500).json({ message: "Couldn't load this profile." }); }
  });

  app.post("/api/follows/:userId", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    const targetId = Number(req.params.userId);
    if (!Number.isInteger(targetId) || targetId === userId) return res.status(400).json({ message: "You can't follow yourself" });
    if (!(await storage.getUserById(targetId))) return res.status(404).json({ message: "User not found" });
    if (await posts.isBlocked(userId, targetId)) return res.status(403).json({ message: "You can't follow this person." });
    const existing = await storage.getFriendship(userId, targetId);
    if (existing) return res.json(existing);
    const f = await storage.sendFriendRequest(userId, targetId);
    notify(targetId, userId, "follow_request", { ref: `follow:${userId}` });
    res.status(201).json(f);
  });

  /** Unfollow, or cancel a request I sent */
  app.delete("/api/follows/:userId", async (req, res) => {
    if (!requireAuth(req, res)) return;
    await storage.removeFriendship((req.user as any).id, Number(req.params.userId));
    inbox.retract(Number(req.params.userId), `follow:${(req.user as any).id}`).catch(() => {});
    res.sendStatus(204);
  });

  /** Remove someone who follows me, or decline their request */
  app.delete("/api/followers/:userId", async (req, res) => {
    if (!requireAuth(req, res)) return;
    await storage.removeFriendship(Number(req.params.userId), (req.user as any).id);
    inbox.retract((req.user as any).id, `follow:${Number(req.params.userId)}`).catch(() => {});
    res.sendStatus(204);
  });

  // ── Messages ───────────────────────────────────────────────────────────────
  /** Conversations, newest first, with unread counts */
  app.get("/api/messages", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    const [recent, blocked] = await Promise.all([storage.getRecentMessages(userId), posts.blockedEither(userId)]);
    const byPerson = new Map<number, { last: typeof recent[number]; unread: number }>();
    for (const m of recent) {
      const other = m.senderId === userId ? m.recipientId : m.senderId;
      if (blocked.has(other)) continue;
      const entry = byPerson.get(other) ?? { last: m, unread: 0 };
      if (m.recipientId === userId && !m.readAt) entry.unread++;
      byPerson.set(other, entry);
    }
    const people = await storage.usersByIds([...byPerson.keys()]);
    res.json([...byPerson.entries()].flatMap(([id, { last, unread }]) => {
      const u = people.get(id);
      if (!u) return [];
      return [{
        user: { id, name: u.name, avatarUrl: avatarUrl(u), initials: (u.name[0] ?? "?").toUpperCase(), color: friendColor(id) },
        last: { body: last.body, createdAt: last.createdAt, mine: last.senderId === userId },
        unread,
      }];
    }));
  });

  app.get("/api/messages/:userId", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    const otherId = Number(req.params.userId);
    const other = await storage.getUserById(otherId);
    if (!other || (await posts.isBlocked(userId, otherId))) return res.sendStatus(404);
    const [thread, canMessage] = await Promise.all([storage.getThread(userId, otherId), storage.canInteract(userId, otherId)]);
    // Only reveal a stranger's details if there is already a conversation
    if (!canMessage && thread.length === 0) return res.status(403).json({ message: "You can message people you follow or who follow you" });
    await storage.markThreadRead(userId, otherId);
    res.json({
      user: { id: otherId, name: other.name, avatarUrl: avatarUrl(other), initials: (other.name[0] ?? "?").toUpperCase(), color: friendColor(otherId) },
      canMessage,
      messages: thread.map(m => ({ id: m.id, body: m.body, createdAt: m.createdAt, mine: m.senderId === userId })),
    });
  });

  app.post("/api/messages/:userId", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;
    const otherId = Number(req.params.userId);
    const parsed = z.object({ body: z.string().trim().min(1).max(2000) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Messages need 1–2000 characters" });
    if (otherId === userId || !(await storage.canInteract(userId, otherId)) || (await posts.isBlocked(userId, otherId))) {
      return res.status(403).json({ message: "You can message people you follow or who follow you" });
    }
    const m = await storage.sendMessage(userId, otherId, parsed.data.body);
    res.status(201).json({ id: m.id, body: m.body, createdAt: m.createdAt, mine: true });
  });

  // ── Invitations ─────────────────────────────────────────────────────────────

  /**
   * POST /api/invite
   * Send an email or SMS invitation to someone who isn't on Fit Friends yet.
   * Body: { method: "email"|"sms", contact: string, personalNote?: string }
   */
  app.post("/api/invite", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const userId = (req.user as any).id;

    const schema = z.object({
      method:       z.enum(["email", "sms"]),
      contact:      z.string().min(1),
      personalNote: z.string().max(280).optional(),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Invalid request: " + parsed.error.issues[0]?.message });
    }

    const { method, contact, personalNote } = parsed.data;
    const sender = await storage.getUserById(userId);
    if (!sender) return res.sendStatus(401);
    const inviterName = sender.name;

    try {
      if (method === "email") {
        // Basic email format check
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact)) {
          return res.status(400).json({ message: "Please enter a valid email address." });
        }
        // Don't invite someone who already has an account
        const existing = await storage.getUserByEmail(contact);
        if (existing) {
          return res.status(409).json({
            message: "That email is already registered. Use 'Add Friend' to connect with them instead.",
            alreadyRegistered: true,
          });
        }
        await sendInviteEmail({ toEmail: contact, inviterName, personalNote });
        return res.json({ sent: true, method: "email", contact });
      } else {
        // Normalise phone: strip spaces/dashes/parens, ensure leading +
        const digits = contact.replace(/[\s\-().]/g, "");
        const normalised = digits.startsWith("+") ? digits : `+1${digits}`; // default +1 (US)
        if (!/^\+\d{10,15}$/.test(normalised)) {
          return res.status(400).json({ message: "Please enter a valid phone number (10+ digits)." });
        }
        await sendInviteSms({ toPhone: normalised, inviterName, personalNote });
        return res.json({ sent: true, method: "sms", contact: normalised });
      }
    } catch (err: any) {
      console.error("Invite send error:", err);
      // Surface the human-readable config error vs generic failure
      const isConfig = err.message?.includes("not configured");
      return res.status(isConfig ? 503 : 500).json({ message: err.message ?? "Failed to send invitation" });
    }
  });
}
