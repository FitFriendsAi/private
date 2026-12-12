import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { eq, and, desc, gte, lte, gt, like, ilike, or, isNull, sql, inArray, ne } from "drizzle-orm";
import {
  estimate1RMKg, sessionBests, countPRs, computePointsTotal, streakFromDates,
  type StrengthSet,
} from "./services/scoring.js";
import {
  users, userProfiles, goals, bodyMeasurements, progressPhotos, foodItems, foodLog,
  nutritionTargets, waterLog, supplementLog, exercises, workoutTemplates,
  templateExercises, workouts, workoutSets, heartRateLog, savedMeals, mealIngredients,
  friendships, aiCoachPlans, activeRoutines, userBadges, messages, userPhotos, tasks,
  dailyActivity, healthImportTokens, distanceEntries,
  type Message, type Task, type DailyActivity, type DistanceEntry, type User, type UserProfile, type Goal, type BodyMeasurement, type ProgressPhoto, type FoodItem,
  type FoodLogEntry, type NutritionTarget, type WaterLogEntry, type SupplementLogEntry,
  type Exercise, type WorkoutTemplate, type TemplateExercise, type Workout, type WorkoutSet,
  type HeartRateLogEntry, type InsertHeartRateLogEntry,
  type SavedMeal, type MealIngredient, type InsertSavedMeal, type InsertMealIngredient,
  type InsertUser, type InsertUserProfile, type InsertGoal, type InsertBodyMeasurement, type InsertProgressPhoto,
  type InsertFoodItem, type InsertFoodLogEntry, type InsertNutritionTarget,
  type InsertWaterLogEntry, type InsertSupplementLogEntry, type InsertExercise,
  type InsertWorkoutTemplate, type InsertTemplateExercise, type InsertWorkout, type InsertWorkoutSet,
  type Friendship, type ActiveRoutine, type RoutineDay, type UserBadge,
} from "../shared/schema.js";
import { archiveOps } from "./services/archive.js";
import { challengeOps } from "./services/challenges.js";
import { postOps, type AuthorRow } from "./services/posts.js";
import { inboxOps } from "./services/inbox.js";
import { recapOps } from "./services/recap.js";
import { mealOps } from "./services/meals.js";
import { deleteAccount } from "./services/account.js";
import type { PostAuthor } from "../shared/posts.js";
import { weeklyStreak, weeklyTargetFromRoutine, type WeeklyStreak } from "../shared/streak.js";

// For Supabase connections, parse the URL ourselves and pass explicit params to pg
// so that pg's URL parser never touches sslmode/uselibpqcompat (which break the pooler).
const _rawDbUrl = process.env.DATABASE_URL ?? '';
const _isSupabase = _rawDbUrl.includes('supabase');

let _poolConfig: pg.PoolConfig;
if (_isSupabase) {
  const u = new URL(_rawDbUrl);
  _poolConfig = {
    host: u.hostname,
    port: u.port ? parseInt(u.port, 10) : 5432,
    database: u.pathname.replace(/^\//, ''),
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    ssl: { rejectUnauthorized: false },
  };
} else {
  _poolConfig = { connectionString: _rawDbUrl };
}

const pool = new pg.Pool({
  ..._poolConfig,
  keepAlive: true,
  idleTimeoutMillis: 60_000,
  connectionTimeoutMillis: 5_000,
});
const db = drizzle(pool);

// The tasks table was added without a db:push, so it is created here the first
// time it's needed. Same columns, names and constraints drizzle would generate.
let tasksReady: Promise<void> | null = null;
function ensureTasksTable(): Promise<void> {
  tasksReady ??= (async () => {
    await db.execute(sql`CREATE TABLE IF NOT EXISTS "tasks" (
      "id" serial PRIMARY KEY NOT NULL,
      "user_id" integer NOT NULL,
      "date" date NOT NULL,
      "title" text NOT NULL,
      "time" text,
      "done" boolean DEFAULT false NOT NULL,
      "created_at" timestamp DEFAULT now() NOT NULL,
      CONSTRAINT "tasks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "users"("id")
    )`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS "tasks_user_date_idx" ON "tasks" ("user_id", "date")`);
  })().catch((err) => { tasksReady = null; throw err; });
  return tasksReady;
}

// Steps / sleep / distance / calories tables, created on first use like tasks.
let activityReady: Promise<void> | null = null;
function ensureActivityTables(): Promise<void> {
  activityReady ??= (async () => {
    await db.execute(sql`CREATE TABLE IF NOT EXISTS "daily_activity" (
      "id" serial PRIMARY KEY NOT NULL,
      "user_id" integer NOT NULL,
      "date" date NOT NULL,
      "steps" integer,
      "steps_source" text,
      "sleep_minutes" integer,
      "sleep_source" text,
      "distance_m" real,
      "distance_source" text,
      "active_kcal" integer,
      "active_kcal_source" text,
      "workout_goal" integer,
      "updated_at" timestamp DEFAULT now() NOT NULL,
      CONSTRAINT "daily_activity_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "users"("id")
    )`);
    await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS "daily_activity_user_date_idx" ON "daily_activity" ("user_id", "date")`);
    // Added after the table first shipped
    await db.execute(sql`ALTER TABLE "daily_activity" ADD COLUMN IF NOT EXISTS "workout_goal" integer`);
    await db.execute(sql`CREATE TABLE IF NOT EXISTS "health_import_tokens" (
      "user_id" integer PRIMARY KEY NOT NULL,
      "token_hash" text NOT NULL,
      "created_at" timestamp DEFAULT now() NOT NULL,
      "last_used_at" timestamp,
      CONSTRAINT "health_import_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "users"("id")
    )`);
    await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS "health_import_tokens_hash_idx" ON "health_import_tokens" ("token_hash")`);
    await db.execute(sql`CREATE TABLE IF NOT EXISTS "distance_entries" (
      "id" serial PRIMARY KEY NOT NULL,
      "user_id" integer NOT NULL,
      "date" date NOT NULL,
      "meters" real NOT NULL,
      "duration_sec" integer,
      "created_at" timestamp DEFAULT now() NOT NULL,
      CONSTRAINT "distance_entries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "users"("id")
    )`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS "distance_entries_user_date_idx" ON "distance_entries" ("user_id", "date")`);
    // Distances typed in before entries existed become entries (one statement, so nothing is lost or doubled)
    await db.execute(sql`WITH moved AS (
      UPDATE "daily_activity" SET "distance_m" = NULL, "distance_source" = NULL
      WHERE "distance_source" = 'manual' AND "distance_m" IS NOT NULL
      RETURNING "user_id", "date", "distance_m"
    ) INSERT INTO "distance_entries" ("user_id", "date", "meters") SELECT "user_id", "date", "distance_m" FROM moved WHERE "distance_m" > 0`);
  })().catch((err) => { activityReady = null; throw err; });
  return activityReady;
}

/** Date of the row that stores a user's step, sleep and weekly workout goals. */
const ACTIVITY_GOALS_DATE = "2000-01-01";
export const DEFAULT_STEP_GOAL = 10_000;
export const DEFAULT_SLEEP_GOAL_MIN = 480;

export type ActivityValues = Partial<Pick<DailyActivity,
  "steps" | "stepsSource" | "sleepMinutes" | "sleepSource" | "distanceM" | "distanceSource" | "activeKcal" | "activeKcalSource" | "workoutGoal">>;

const sha256 = async (s: string) => (await import("crypto")).createHash("sha256").update(s).digest("hex");

/** Meal type of the entry that marks a day as "didn't eat anything". */
export const FASTED_MEAL = "fasted";

const archives = archiveOps(db);
const challenges = challengeOps(db);

export const storage = {
  // ── Challenges (see server/services/challenges.ts) ──
  challenges,
  // ── Feed posts (see server/services/posts.ts); routes supply how authors are shown ──
  postsWith: (toAuthor: (u: AuthorRow) => PostAuthor) => postOps(db, toAuthor),
  recap: recapOps(db),
  /** Removes the account and everything that belongs to it. */
  deleteAccount: (userId: number) => deleteAccount(db, userId),
  mealsWith: (toAuthor: (u: AuthorRow) => PostAuthor, ready: () => Promise<void>) => mealOps(db, toAuthor, ready),
  inboxWith: (toAuthor: (u: AuthorRow) => PostAuthor, ready: () => Promise<void>) => inboxOps(db, toAuthor, ready),

  // ── Users ──────────────────────────────────────────────────────────────────
  async createUser(data: InsertUser): Promise<User> {
    const [user] = await db.insert(users).values(data).returning();
    return user;
  },
  async getUserByEmail(email: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.email, email));
    return user;
  },
  /** True if another account already uses this email (ignoring upper/lower case). */
  async emailTakenByOther(email: string, exceptUserId: number): Promise<boolean> {
    const rows = await db.select({ id: users.id }).from(users)
      .where(and(sql`lower(${users.email}) = ${email.toLowerCase()}`, ne(users.id, exceptUserId))).limit(1);
    return rows.length > 0;
  },
  async setUserEmail(id: number, email: string): Promise<User | undefined> {
    const [user] = await db.update(users).set({ email }).where(eq(users.id, id)).returning();
    return user;
  },
  async getUserById(id: number): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user;
  },
  async updateUserPassword(id: number, passwordHash: string): Promise<void> {
    await db.update(users).set({ passwordHash }).where(eq(users.id, id));
  },
  async getUserByUsername(username: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.username, username.toLowerCase()));
    return user;
  },
  async updateUserProfileInfo(id: number, data: { name?: string; bio?: string | null; username?: string | null; website?: string | null }): Promise<User | undefined> {
    const [user] = await db.update(users).set(data).where(eq(users.id, id)).returning();
    return user;
  },

  /** Save (or with null, remove) a user's profile or cover photo */
  async setUserPhoto(userId: number, kind: "avatar" | "cover", dataUrl: string | null): Promise<User | undefined> {
    if (dataUrl) {
      await db.insert(userPhotos).values({ userId, kind, data: dataUrl })
        .onConflictDoUpdate({ target: [userPhotos.userId, userPhotos.kind], set: { data: dataUrl } });
    } else {
      await db.delete(userPhotos).where(and(eq(userPhotos.userId, userId), eq(userPhotos.kind, kind)));
    }
    const stamp = dataUrl ? new Date() : null;
    const [user] = await db.update(users)
      .set(kind === "avatar" ? { avatarUpdatedAt: stamp } : { coverUpdatedAt: stamp })
      .where(eq(users.id, userId)).returning();
    return user;
  },

  async getUserPhoto(userId: number, kind: "avatar" | "cover"): Promise<string | undefined> {
    const [row] = await db.select({ data: userPhotos.data }).from(userPhotos)
      .where(and(eq(userPhotos.userId, userId), eq(userPhotos.kind, kind)));
    return row?.data;
  },

  // ── Profile ────────────────────────────────────────────────────────────────
  async getProfile(userId: number): Promise<UserProfile | undefined> {
    const [p] = await db.select().from(userProfiles).where(eq(userProfiles.userId, userId));
    return p;
  },
  async upsertProfile(userId: number, data: Partial<InsertUserProfile>): Promise<UserProfile> {
    const existing = await this.getProfile(userId);
    if (existing) {
      const [p] = await db.update(userProfiles).set({ ...data, updatedAt: new Date() }).where(eq(userProfiles.userId, userId)).returning();
      return p;
    }
    const [p] = await db.insert(userProfiles).values({ userId, ...data }).returning();
    return p;
  },

  // ── Goals ──────────────────────────────────────────────────────────────────
  async getGoals(userId: number): Promise<Goal[]> {
    return db.select().from(goals).where(eq(goals.userId, userId)).orderBy(desc(goals.createdAt));
  },
  async createGoal(data: InsertGoal): Promise<Goal> {
    const [g] = await db.insert(goals).values(data).returning();
    return g;
  },
  async updateGoal(id: number, userId: number, data: Partial<InsertGoal>): Promise<Goal | undefined> {
    const [g] = await db.update(goals).set(data).where(and(eq(goals.id, id), eq(goals.userId, userId))).returning();
    return g;
  },
  async deleteGoal(id: number, userId: number): Promise<void> {
    await db.delete(goals).where(and(eq(goals.id, id), eq(goals.userId, userId)));
  },

  // ── Body Measurements ──────────────────────────────────────────────────────
  async getMeasurements(userId: number, limit = 90): Promise<BodyMeasurement[]> {
    return db.select().from(bodyMeasurements).where(eq(bodyMeasurements.userId, userId)).orderBy(desc(bodyMeasurements.date)).limit(limit);
  },
  async createMeasurement(data: InsertBodyMeasurement): Promise<BodyMeasurement> {
    const [m] = await db.insert(bodyMeasurements).values(data).returning();
    return m;
  },
  async getLatestMeasurement(userId: number): Promise<BodyMeasurement | undefined> {
    const [m] = await db.select().from(bodyMeasurements).where(eq(bodyMeasurements.userId, userId)).orderBy(desc(bodyMeasurements.date)).limit(1);
    return m;
  },
  async updateMeasurement(id: number, userId: number, data: Partial<InsertBodyMeasurement>): Promise<BodyMeasurement | undefined> {
    const [m] = await db.update(bodyMeasurements).set(data).where(and(eq(bodyMeasurements.id, id), eq(bodyMeasurements.userId, userId))).returning();
    return m;
  },
  async deleteMeasurement(id: number, userId: number): Promise<void> {
    await db.delete(bodyMeasurements).where(and(eq(bodyMeasurements.id, id), eq(bodyMeasurements.userId, userId)));
  },

  // ── Progress Photos ────────────────────────────────────────────────────────
  async getProgressPhotos(userId: number): Promise<ProgressPhoto[]> {
    return db.select().from(progressPhotos).where(eq(progressPhotos.userId, userId)).orderBy(desc(progressPhotos.date));
  },
  async createProgressPhoto(data: InsertProgressPhoto): Promise<ProgressPhoto> {
    const [p] = await db.insert(progressPhotos).values(data).returning();
    return p;
  },
  async updateProgressPhotoDate(id: number, userId: number, date: string): Promise<ProgressPhoto | undefined> {
    const [p] = await db.update(progressPhotos).set({ date })
      .where(and(eq(progressPhotos.id, id), eq(progressPhotos.userId, userId))).returning();
    return p;
  },
  async deleteProgressPhoto(id: number, userId: number): Promise<void> {
    await db.delete(progressPhotos).where(and(eq(progressPhotos.id, id), eq(progressPhotos.userId, userId)));
  },

  // ── Food Items ─────────────────────────────────────────────────────────────
  async getFoodItemById(id: number): Promise<FoodItem | undefined> {
    const [item] = await db.select().from(foodItems).where(eq(foodItems.id, id));
    return item;
  },
  async getFoodItemByBarcode(barcode: string): Promise<FoodItem | undefined> {
    const [item] = await db.select().from(foodItems).where(eq(foodItems.barcode, barcode));
    return item;
  },
  async searchFoodItems(query: string, foodQuery?: string): Promise<FoodItem[]> {
    // Use foodQuery (brand-stripped) when provided so restaurant searches like
    // "chick-fil-a spicy chicken sandwich" don't pull cached "Chick Peas" entries.
    const q = foodQuery || query;
    return db.select().from(foodItems)
      .where(or(ilike(foodItems.name, `%${q}%`), ilike(foodItems.brand, `%${q}%`)))
      .limit(30);
  },
  async createFoodItem(data: InsertFoodItem): Promise<FoodItem> {
    const [item] = await db.insert(foodItems).values(data).returning();
    return item;
  },
  /** Finds an existing food item with the same name + brand (case-insensitive) so
   *  user-submitted foods (manual entries, label scans, search results) are pooled
   *  into one shared record instead of creating near-duplicates. */
  async findSimilarFoodItem(name: string, brand?: string | null): Promise<FoodItem | undefined> {
    const [item] = await db.select().from(foodItems).where(
      and(
        sql`lower(${foodItems.name}) = lower(${name})`,
        brand ? sql`lower(${foodItems.brand}) = lower(${brand})` : isNull(foodItems.brand)
      )
    ).limit(1);
    return item;
  },
  /** All distinct food_item ids this user has ever logged — used to boost their
   *  own previously-used foods in search results. */
  async getUserFoodItemIds(userId: number): Promise<Set<number>> {
    const rows = await db
      .selectDistinct({ foodItemId: foodLog.foodItemId })
      .from(foodLog)
      .where(and(eq(foodLog.userId, userId), sql`${foodLog.foodItemId} is not null`));
    return new Set(rows.map(r => r.foodItemId).filter((id): id is number => id != null));
  },
  async updateFoodItem(id: number, patch: Partial<InsertFoodItem>): Promise<FoodItem | undefined> {
    const [item] = await db.update(foodItems).set(patch).where(eq(foodItems.id, id)).returning();
    return item;
  },
  /** Returns distinct food items recently logged by a user, ordered by most-recent use. */
  async getRecentFoodItems(userId: number, limit = 20): Promise<FoodItem[]> {
    const recent = await db
      .select({ foodItemId: foodLog.foodItemId, maxDate: sql<string>`max(${foodLog.date})` })
      .from(foodLog)
      .where(and(eq(foodLog.userId, userId), sql`${foodLog.foodItemId} is not null`))
      .groupBy(foodLog.foodItemId)
      .orderBy(sql`max(${foodLog.date}) desc`)
      .limit(limit);
    const ids = recent.map(r => r.foodItemId).filter((id): id is number => id != null);
    if (ids.length === 0) return [];
    const items = await db.select().from(foodItems).where(inArray(foodItems.id, ids));
    const map = new Map(items.map(i => [i.id, i]));
    return ids.map(id => map.get(id)).filter((i): i is FoodItem => i != null);
  },

  // ── Food Log ───────────────────────────────────────────────────────────────
  async getFoodLog(userId: number, date: string): Promise<FoodLogEntry[]> {
    return db.select().from(foodLog).where(and(eq(foodLog.userId, userId), eq(foodLog.date, date))).orderBy(foodLog.loggedAt);
  },
  async createFoodLogEntry(data: InsertFoodLogEntry): Promise<FoodLogEntry> {
    if (data.mealType !== FASTED_MEAL) await this.clearFastedDay(data.userId, data.date);
    const [entry] = await db.insert(foodLog).values(data).returning();
    return entry;
  },

  // A day with nothing logged counts as "missed logging" and is left out of averages.
  // The user can mark it as a day they really didn't eat: a single zero-calorie entry
  // with meal type "fasted", which makes the day count as logged with 0 calories.
  async markFastedDay(userId: number, date: string): Promise<"marked" | "has_food"> {
    const entries = await db.select({ mealType: foodLog.mealType }).from(foodLog)
      .where(and(eq(foodLog.userId, userId), eq(foodLog.date, date)));
    if (entries.some(e => e.mealType !== FASTED_MEAL)) return "has_food";
    if (entries.length === 0) {
      await db.insert(foodLog).values({
        userId, date, mealType: FASTED_MEAL, foodName: "Didn't eat",
        servings: 1, caloriesActual: 0, proteinActual: 0, carbsActual: 0, fatActual: 0,
      });
    }
    return "marked";
  },
  async clearFastedDay(userId: number, date: string): Promise<void> {
    await db.delete(foodLog).where(and(eq(foodLog.userId, userId), eq(foodLog.date, date), eq(foodLog.mealType, FASTED_MEAL)));
  },
  async updateFoodLogEntry(id: number, userId: number, data: Partial<InsertFoodLogEntry>): Promise<FoodLogEntry | undefined> {
    const [entry] = await db.update(foodLog).set(data).where(and(eq(foodLog.id, id), eq(foodLog.userId, userId))).returning();
    return entry;
  },
  async deleteFoodLogEntry(id: number, userId: number): Promise<void> {
    await db.delete(foodLog).where(and(eq(foodLog.id, id), eq(foodLog.userId, userId)));
  },

  /** Aggregated food-log summary for charts.
   *  Always returns a COMPLETE scaffold of every period bucket (zeros for days with no data),
   *  so the x-axis is fully populated regardless of logging history.
   */
  /** Daily calorie totals over the last `days` days (only days with entries are
   *  returned). Used by the adaptive-TDEE estimator. */
  async getDailyCalorieTotals(userId: number, days = 28): Promise<{ date: string; calories: number; fasted: boolean }[]> {
    const from = new Date();
    from.setDate(from.getDate() - days);
    const fromStr = from.toISOString().slice(0, 10);
    const rows = await db
      .select({
        date:     foodLog.date,
        calories: sql<number>`coalesce(sum(${foodLog.caloriesActual}), 0)`,
        fasted:   sql<boolean>`bool_and(${foodLog.mealType} = ${FASTED_MEAL})`,
      })
      .from(foodLog)
      .where(and(eq(foodLog.userId, userId), gte(foodLog.date, fromStr)))
      .groupBy(foodLog.date)
      .orderBy(foodLog.date);
    return rows.map(r => {
      const raw = r.date as unknown;
      const date = raw instanceof Date ? raw.toISOString().slice(0, 10) : String(raw).slice(0, 10);
      return { date, calories: Number(r.calories), fasted: r.fasted === true || (r.fasted as unknown) === "t" };
    });
  },

  async getFoodLogSummary(
    userId: number,
    period: string,
  ): Promise<{ period: string; label: string; calories: number; protein: number; carbs: number; fat: number; logged: boolean; days?: number }[]> {
    const today  = new Date();
    const ds     = (d: Date) => d.toISOString().slice(0, 10);
    const addDay = (d: Date, n: number) => { const r = new Date(d); r.setDate(r.getDate() + n); return r; };

    const DAY_ABBR   = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
    const MONTH_ABBR = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];

    // ── 1. Build the full bucket scaffold ────────────────────────────────────
    type BucketMeta = { key: string; label: string };
    let buckets: BucketMeta[];
    let groupBy: "day" | "week" | "month";

    if (period === "1W") {
      groupBy = "day";
      buckets = Array.from({ length: 7 }, (_, i) => {
        const d = addDay(today, i - 6);
        return { key: ds(d), label: DAY_ABBR[d.getDay()] };
      });

    } else if (period === "1M") {
      groupBy = "day";
      buckets = Array.from({ length: 30 }, (_, i) => {
        const d = addDay(today, i - 29);
        return { key: ds(d), label: String(d.getDate()) };
      });

    } else if (period === "3M") {
      groupBy = "week";
      // Start from Monday ~13 weeks ago
      const start = addDay(today, -90);
      const dow   = start.getDay();
      start.setDate(start.getDate() - ((dow === 0 ? 7 : dow) - 1));
      buckets = [];
      for (let d = new Date(start); d <= today; d = addDay(d, 7)) {
        buckets.push({ key: ds(d), label: `${d.getMonth() + 1}/${d.getDate()}` });
      }

    } else if (period === "1Y") {
      groupBy = "month";
      buckets = Array.from({ length: 12 }, (_, i) => {
        const d = new Date(today.getFullYear(), today.getMonth() - 11 + i, 1);
        return {
          key:   `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
          label: MONTH_ABBR[d.getMonth()],
        };
      });

    } else {
      // "All" — months from 2020-01 to now
      groupBy = "month";
      buckets = [];
      for (let d = new Date(2020, 0, 1); d <= today; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
        const label = d.getFullYear() === today.getFullYear()
          ? MONTH_ABBR[d.getMonth()]
          : `${MONTH_ABBR[d.getMonth()]} '${String(d.getFullYear()).slice(2)}`;
        buckets.push({ key, label });
      }
    }

    // ── 2. Fetch actual daily totals from DB ──────────────────────────────────
    // Month buckets key on "YYYY-MM" (no day component) for grouping purposes,
    // which isn't a valid `date` literal on its own — Postgres rejects it
    // outright ("invalid input syntax for type date"). Append the first of the
    // month so the query bound is always a real date, regardless of groupBy.
    const fromDate = groupBy === "month" ? `${buckets[0].key}-01` : buckets[0].key;
    const toDate   = ds(today);

    const rows = await db
      .select({
        date:     foodLog.date,
        calories: sql<number>`coalesce(sum(${foodLog.caloriesActual}), 0)`,
        protein:  sql<number>`coalesce(sum(${foodLog.proteinActual}), 0)`,
        carbs:    sql<number>`coalesce(sum(${foodLog.carbsActual}), 0)`,
        fat:      sql<number>`coalesce(sum(${foodLog.fatActual}), 0)`,
        entries:  sql<number>`count(*)`,
      })
      .from(foodLog)
      .where(and(
        eq(foodLog.userId, userId),
        gte(foodLog.date, fromDate),
        lte(foodLog.date, toDate),
      ))
      .groupBy(foodLog.date)
      .orderBy(foodLog.date);

    // Normalise Date objects that pg returns for date columns
    const normDate = (raw: unknown): string => {
      if ((raw as any) instanceof Date) return (raw as Date).toISOString().slice(0, 10);
      return String(raw).slice(0, 10);
    };

    // ── 3. Build a daily data map ─────────────────────────────────────────────
    // Only days with at least one entry are in the map: days with nothing logged are
    // "missed logging", shown as empty and left out of every average.
    type Nums = { cal: number; prt: number; crb: number; fat: number };
    const dayMap = new Map<string, Nums>();
    for (const r of rows) {
      if (Number(r.entries) === 0) continue;
      dayMap.set(normDate(r.date), {
        cal: Number(r.calories), prt: Number(r.protein),
        crb: Number(r.carbs),   fat: Number(r.fat),
      });
    }

    // ── 4. Merge into buckets ─────────────────────────────────────────────────
    if (groupBy === "day") {
      return buckets.map(b => {
        const d = dayMap.get(b.key);
        return { period: b.key, label: b.label, calories: d?.cal ?? 0, protein: d?.prt ?? 0, carbs: d?.crb ?? 0, fat: d?.fat ?? 0, logged: !!d };
      });
    }

    // Week / month: aggregate daily entries into the matching bucket, then avg
    type BucketAcc = Nums & { days: number };
    const accMap = new Map<string, BucketAcc>();
    for (const [dateStr, d] of dayMap) {
      let bucketKey: string;
      if (groupBy === "week") {
        const date = new Date(dateStr + "T00:00:00");
        const dow  = date.getDay();
        const mon  = new Date(date);
        mon.setDate(date.getDate() - ((dow === 0 ? 7 : dow) - 1));
        bucketKey = ds(mon);
      } else {
        bucketKey = dateStr.slice(0, 7);
      }
      if (!buckets.some(b => b.key === bucketKey)) continue; // outside scaffold range
      const cur = accMap.get(bucketKey) ?? { cal: 0, prt: 0, crb: 0, fat: 0, days: 0 };
      accMap.set(bucketKey, {
        cal:  cur.cal  + d.cal,
        prt:  cur.prt  + d.prt,
        crb:  cur.crb  + d.crb,
        fat:  cur.fat  + d.fat,
        days: cur.days + 1, // every day in the map was logged (a "didn't eat" day counts, at 0)
      });
    }

    return buckets.map(b => {
      const v = accMap.get(b.key);
      const n = v?.days ?? 0;
      return {
        period:   b.key,
        label:    b.label,
        calories: n > 0 ? Math.round(v!.cal / n) : 0,
        protein:  n > 0 ? Math.round(v!.prt / n) : 0,
        carbs:    n > 0 ? Math.round(v!.crb / n) : 0,
        fat:      n > 0 ? Math.round(v!.fat / n) : 0,
        logged:   n > 0,
        days:     n,
      };
    });
  },

  // ── Nutrition Targets ──────────────────────────────────────────────────────
  async getNutritionTarget(userId: number): Promise<NutritionTarget | undefined> {
    const [t] = await db.select().from(nutritionTargets).where(eq(nutritionTargets.userId, userId)).orderBy(desc(nutritionTargets.effectiveDate), desc(nutritionTargets.id)).limit(1);
    return t;
  },
  async upsertNutritionTarget(userId: number, data: Omit<InsertNutritionTarget, "userId">): Promise<NutritionTarget> {
    const [t] = await db.insert(nutritionTargets).values({
      userId,
      ...data,
      effectiveDate: data.effectiveDate ?? new Date().toISOString().slice(0, 10),
    }).returning();
    return t;
  },
  async getNutritionTargetHistory(userId: number, limit = 10): Promise<NutritionTarget[]> {
    return db.select().from(nutritionTargets)
      .where(eq(nutritionTargets.userId, userId))
      .orderBy(desc(nutritionTargets.effectiveDate), desc(nutritionTargets.id))
      .limit(limit);
  },
  async getNutritionAdherence(userId: number, days = 14): Promise<{
    periods: { targetId: number; startDate: string; endDate: string; calories: number; proteinG: number; carbsG: number; fatG: number; daysLogged: number; daysHit: number; avgCalories: number; avgProtein: number; avgCarbs: number; avgFat: number }[];
  }> {
    const today = new Date();
    const startDate = new Date(today);
    startDate.setDate(startDate.getDate() - days + 1);
    const startStr = startDate.toISOString().slice(0, 10);
    const todayStr = today.toISOString().slice(0, 10);

    const targets = await db.select().from(nutritionTargets)
      .where(eq(nutritionTargets.userId, userId))
      .orderBy(nutritionTargets.effectiveDate);

    const dailyTotals = await db.select({
      date: foodLog.date,
      calories: sql<number>`coalesce(sum(${foodLog.caloriesActual}), 0)`,
      protein: sql<number>`coalesce(sum(${foodLog.proteinActual}), 0)`,
      carbs: sql<number>`coalesce(sum(${foodLog.carbsActual}), 0)`,
      fat: sql<number>`coalesce(sum(${foodLog.fatActual}), 0)`,
      entries: sql<number>`count(*)`,
    }).from(foodLog)
      .where(and(eq(foodLog.userId, userId), gte(foodLog.date, startStr), lte(foodLog.date, todayStr)))
      .groupBy(foodLog.date);

    const dailyMap = new Map(dailyTotals.map(d => [d.date, d]));

    if (targets.length === 0) return { periods: [] };

    const periods: { targetId: number; startDate: string; endDate: string; calories: number; proteinG: number; carbsG: number; fatG: number; daysLogged: number; daysHit: number; avgCalories: number; avgProtein: number; avgCarbs: number; avgFat: number }[] = [];

    for (let dayOffset = 0; dayOffset < days; dayOffset++) {
      const d = new Date(startDate);
      d.setDate(d.getDate() + dayOffset);
      const ds = d.toISOString().slice(0, 10);

      let activeTarget = targets[0];
      for (const t of targets) {
        if (t.effectiveDate <= ds) activeTarget = t;
        else break;
      }

      let period = periods.find(p => p.targetId === activeTarget.id);
      if (!period) {
        period = {
          targetId: activeTarget.id, startDate: ds, endDate: ds,
          calories: activeTarget.calories, proteinG: activeTarget.proteinG,
          carbsG: activeTarget.carbsG, fatG: activeTarget.fatG,
          daysLogged: 0, daysHit: 0, avgCalories: 0, avgProtein: 0, avgCarbs: 0, avgFat: 0,
        };
        periods.push(period);
      }
      period.endDate = ds;

      const log = dailyMap.get(ds);
      if (log && Number(log.entries) > 0) {
        period.daysLogged++;
        period.avgCalories += log.calories;
        period.avgProtein += log.protein;
        period.avgCarbs += log.carbs;
        period.avgFat += log.fat;
        const withinRange = Math.abs(log.calories - activeTarget.calories) / activeTarget.calories <= 0.10;
        if (withinRange) period.daysHit++;
      }
    }

    for (const p of periods) {
      if (p.daysLogged > 0) {
        p.avgCalories = Math.round(p.avgCalories / p.daysLogged);
        p.avgProtein = Math.round(p.avgProtein / p.daysLogged);
        p.avgCarbs = Math.round(p.avgCarbs / p.daysLogged);
        p.avgFat = Math.round(p.avgFat / p.daysLogged);
      }
    }

    return { periods };
  },

  // ── Water Log ──────────────────────────────────────────────────────────────
  async getWaterLog(userId: number, date: string): Promise<WaterLogEntry[]> {
    return db.select().from(waterLog).where(and(eq(waterLog.userId, userId), eq(waterLog.date, date)));
  },
  async createWaterEntry(data: InsertWaterLogEntry): Promise<WaterLogEntry> {
    const [entry] = await db.insert(waterLog).values(data).returning();
    return entry;
  },
  async updateWaterEntry(id: number, userId: number, patch: { loggedAt?: Date }): Promise<WaterLogEntry | undefined> {
    const [entry] = await db.update(waterLog).set(patch).where(and(eq(waterLog.id, id), eq(waterLog.userId, userId))).returning();
    return entry;
  },
  async deleteWaterEntry(id: number, userId: number): Promise<void> {
    await db.delete(waterLog).where(and(eq(waterLog.id, id), eq(waterLog.userId, userId)));
  },
  async getWaterHistory(userId: number, days: number): Promise<{ date: string; totalMl: number }[]> {
    const since = new Date();
    since.setDate(since.getDate() - days); // one extra day: the server's clock (UTC) can be a day ahead of the user's
    const sinceStr = since.toISOString().slice(0, 10);
    const rows = await db
      .select({ date: waterLog.date, totalMl: sql<number>`sum(${waterLog.amountMl})` })
      .from(waterLog)
      .where(and(eq(waterLog.userId, userId), gte(waterLog.date, sinceStr)))
      .groupBy(waterLog.date)
      .orderBy(waterLog.date);
    return rows;
  },

  // ── Supplement Log ─────────────────────────────────────────────────────────
  async getSupplementLog(userId: number, date: string): Promise<SupplementLogEntry[]> {
    return db.select().from(supplementLog).where(and(eq(supplementLog.userId, userId), eq(supplementLog.date, date)));
  },
  async createSupplementEntry(data: InsertSupplementLogEntry): Promise<SupplementLogEntry> {
    const [entry] = await db.insert(supplementLog).values(data).returning();
    return entry;
  },
  async deleteSupplementEntry(id: number, userId: number): Promise<void> {
    await db.delete(supplementLog).where(and(eq(supplementLog.id, id), eq(supplementLog.userId, userId)));
  },
  // Daily supplement goals (e.g. creatine grams) are kept as one supplement_log row per user with
  // supplement "goal:<name>" and amountG = the goal. Reads by date or by supplement name never see it.
  async getSupplementGoal(userId: number, supplement: string): Promise<number | null> {
    const [row] = await db.select({ amountG: supplementLog.amountG }).from(supplementLog)
      .where(and(eq(supplementLog.userId, userId), eq(supplementLog.supplement, `goal:${supplement}`)))
      .orderBy(desc(supplementLog.id)).limit(1);
    return row?.amountG ?? null;
  },
  async setSupplementGoal(userId: number, supplement: string, amountG: number): Promise<void> {
    await db.delete(supplementLog).where(and(eq(supplementLog.userId, userId), eq(supplementLog.supplement, `goal:${supplement}`)));
    await db.insert(supplementLog).values({ userId, date: "2000-01-01", supplement: `goal:${supplement}`, amountG, notes: "Daily goal" });
  },
  async getSupplementHistory(userId: number, days: number, supplement: string): Promise<{ date: string; totalG: number }[]> {
    const since = new Date();
    since.setDate(since.getDate() - days); // one extra day: the server's clock (UTC) can be a day ahead of the user's
    const sinceStr = since.toLocaleDateString("en-CA");
    return db
      .select({ date: supplementLog.date, totalG: sql<number>`sum(${supplementLog.amountG})` })
      .from(supplementLog)
      .where(and(eq(supplementLog.userId, userId), gte(supplementLog.date, sinceStr), eq(supplementLog.supplement, supplement)))
      .groupBy(supplementLog.date)
      .orderBy(supplementLog.date);
  },

  // ── Exercises ──────────────────────────────────────────────────────────────
  async getExercises(userId: number, muscle?: string, search?: string): Promise<Exercise[]> {
    let q = db.select().from(exercises).where(or(isNull(exercises.userId), eq(exercises.userId, userId)));
    const results = await q.orderBy(exercises.name);
    return results.filter(e => {
      if (muscle && e.primaryMuscle.toLowerCase() !== muscle.toLowerCase()) return false;
      if (search && !e.name.toLowerCase().includes(search.toLowerCase())) return false;
      return true;
    });
  },
  async createExercise(data: InsertExercise): Promise<Exercise> {
    const [e] = await db.insert(exercises).values(data as any).returning();
    return e;
  },
  /** Bulk-insert exercises in chunks (used by CSV import). Order preserved, see bulkCreateWorkouts. */
  async bulkCreateExercises(data: InsertExercise[]): Promise<Exercise[]> {
    if (data.length === 0) return [];
    const CHUNK = 500;
    const out: Exercise[] = [];
    for (let i = 0; i < data.length; i += CHUNK) {
      out.push(...await db.insert(exercises).values(data.slice(i, i + CHUNK) as any).returning());
    }
    return out;
  },
  async getExerciseById(id: number): Promise<Exercise | undefined> {
    const [e] = await db.select().from(exercises).where(eq(exercises.id, id));
    return e;
  },
  async updateExerciseGifUrl(id: number, gifUrl: string, instructions?: string[]): Promise<void> {
    await db.update(exercises).set({ gifUrl, instructions }).where(eq(exercises.id, id));
  },
  async countExercises(): Promise<number> {
    const result = await db.select().from(exercises).where(isNull(exercises.userId));
    return result.length;
  },
  async seedExercises(data: InsertExercise[]): Promise<void> {
    await db.insert(exercises).values(data as any[]);
  },

  // ── Workout Templates ──────────────────────────────────────────────────────
  async getTemplates(userId: number): Promise<WorkoutTemplate[]> {
    return db.select().from(workoutTemplates).where(eq(workoutTemplates.userId, userId)).orderBy(workoutTemplates.name);
  },
  async createTemplate(data: InsertWorkoutTemplate): Promise<WorkoutTemplate> {
    const [t] = await db.insert(workoutTemplates).values(data).returning();
    return t;
  },
  async updateTemplate(id: number, userId: number, data: Partial<InsertWorkoutTemplate>): Promise<WorkoutTemplate | undefined> {
    const [t] = await db.update(workoutTemplates).set(data).where(and(eq(workoutTemplates.id, id), eq(workoutTemplates.userId, userId))).returning();
    return t;
  },
  async deleteTemplate(id: number, userId: number): Promise<void> {
    await db.delete(workoutTemplates).where(and(eq(workoutTemplates.id, id), eq(workoutTemplates.userId, userId)));
  },

  // ── Template Exercises ─────────────────────────────────────────────────────
  async getTemplateExercises(templateId: number): Promise<TemplateExercise[]> {
    return db.select().from(templateExercises).where(eq(templateExercises.templateId, templateId)).orderBy(templateExercises.orderIndex);
  },
  /** Returns template exercises with exercise details (name, muscle, category).
   *  Uses two separate queries so exercises are never silently dropped if the
   *  exercise row is missing (avoids INNER JOIN dropping rows). */
  async getTemplateExercisesWithDetails(templateId: number) {
    const tes = await db
      .select()
      .from(templateExercises)
      .where(eq(templateExercises.templateId, templateId))
      .orderBy(templateExercises.orderIndex);

    if (tes.length === 0) return [];

    const exIds = [...new Set(tes.map(te => te.exerciseId))];
    const exRows = await db
      .select({ id: exercises.id, name: exercises.name, primaryMuscle: exercises.primaryMuscle, category: exercises.category, equipment: exercises.equipment })
      .from(exercises)
      .where(inArray(exercises.id, exIds));

    const exMap = new Map(exRows.map(e => [e.id, e]));

    return tes.map(te => {
      const ex = exMap.get(te.exerciseId);
      return {
        id:                te.id,
        templateId:        te.templateId,
        exerciseId:        te.exerciseId,
        orderIndex:        te.orderIndex,
        targetSets:        te.targetSets,
        targetReps:        te.targetReps,
        targetWeightGrams: te.targetWeightGrams,
        exerciseName:      ex?.name      ?? `Exercise #${te.exerciseId}`,
        primaryMuscle:     ex?.primaryMuscle ?? "",
        category:          ex?.category  ?? "",
        equipment:         ex?.equipment ?? "",
      };
    });
  },
  async addTemplateExercise(data: InsertTemplateExercise): Promise<TemplateExercise> {
    const [te] = await db.insert(templateExercises).values(data).returning();
    return te;
  },
  async updateTemplateExercise(id: number, data: Partial<{
    targetSets: number; targetReps: string; targetWeightGrams: number | null; orderIndex: number;
  }>): Promise<TemplateExercise | undefined> {
    const [te] = await db.update(templateExercises).set(data).where(eq(templateExercises.id, id)).returning();
    return te;
  },
  async removeTemplateExercise(id: number): Promise<void> {
    await db.delete(templateExercises).where(eq(templateExercises.id, id));
  },

  /** Every working set (warm-ups left out) with its exercise name and primary muscle — for friend comparisons. */
  async getNamedSets(userId: number): Promise<{ date: string; name: string; muscle: string; reps: number; weightGrams: number }[]> {
    const rows = await db
      .select({
        date:        workouts.date,
        name:        exercises.name,
        muscle:      exercises.primaryMuscle,
        reps:        workoutSets.reps,
        weightGrams: workoutSets.weightGrams,
      })
      .from(workoutSets)
      .innerJoin(workouts, eq(workoutSets.workoutId, workouts.id))
      .innerJoin(exercises, eq(workoutSets.exerciseId, exercises.id))
      .where(and(eq(workouts.userId, userId), sql`coalesce(${workoutSets.isWarmup}, false) = false`, gt(workoutSets.reps, 0)));
    const norm = (raw: unknown) => raw instanceof Date ? raw.toISOString().slice(0, 10) : String(raw).slice(0, 10);
    return rows.map(r => ({ date: norm(r.date), name: r.name, muscle: r.muscle ?? "", reps: r.reps ?? 0, weightGrams: r.weightGrams ?? 0 }));
  },

  /** All sets since a date with each exercise's muscle info — for the muscle heatmap. */
  async getSetsWithMuscles(userId: number, sinceDate: string): Promise<
    { date: string; reps: number; weightGrams: number; primaryMuscle: string; secondaryMuscles: string[] }[]
  > {
    const rows = await db
      .select({
        date:             workouts.date,
        reps:             workoutSets.reps,
        weightGrams:      workoutSets.weightGrams,
        primaryMuscle:    exercises.primaryMuscle,
        secondaryMuscles: exercises.secondaryMuscles,
      })
      .from(workoutSets)
      .innerJoin(workouts, eq(workoutSets.workoutId, workouts.id))
      .innerJoin(exercises, eq(workoutSets.exerciseId, exercises.id))
      .where(and(eq(workouts.userId, userId), gte(workouts.date, sinceDate)));

    return rows.map(r => ({
      date:             (r.date as unknown) instanceof Date ? (r.date as unknown as Date).toISOString().slice(0, 10) : String(r.date).slice(0, 10),
      reps:             r.reps ?? 0,
      weightGrams:      r.weightGrams ?? 0,
      primaryMuscle:    r.primaryMuscle ?? "",
      secondaryMuscles: (r.secondaryMuscles as string[] | null) ?? [],
    }));
  },

  /** Finished workouts with their working-set totals (warm-ups left out) — for the Progress training chart. */
  async getTrainingSessions(userId: number): Promise<
    { id: number; date: string; name: string; minutes: number; volumeGrams: number; reps: number; sets: number }[]
  > {
    const ws = await db
      .select({ id: workouts.id, date: workouts.date, name: workouts.name, durationMinutes: workouts.durationMinutes,
                startedAt: workouts.startedAt, completedAt: workouts.completedAt })
      .from(workouts)
      .where(and(eq(workouts.userId, userId), sql`${workouts.completedAt} is not null`));
    const totals = await db
      .select({
        workoutId:   workoutSets.workoutId,
        volumeGrams: sql<number>`coalesce(sum(${workoutSets.weightGrams} * ${workoutSets.reps}), 0)::float8`,
        reps:        sql<number>`coalesce(sum(${workoutSets.reps}), 0)::int`,
        sets:        sql<number>`count(*)::int`,
      })
      .from(workoutSets)
      .innerJoin(workouts, eq(workoutSets.workoutId, workouts.id))
      .where(and(eq(workouts.userId, userId), sql`coalesce(${workoutSets.isWarmup}, false) = false`))
      .groupBy(workoutSets.workoutId);
    const byId = new Map(totals.map(t => [t.workoutId, t]));
    const norm = (raw: unknown) => raw instanceof Date ? raw.toISOString().slice(0, 10) : String(raw).slice(0, 10);
    return ws.map(w => {
      const t = byId.get(w.id);
      const timed = w.startedAt && w.completedAt ? Math.round((+w.completedAt - +w.startedAt) / 60000) : 0;
      return {
        id: w.id, date: norm(w.date), name: w.name,
        minutes: w.durationMinutes ?? (timed > 0 && timed < 600 ? timed : 0),
        volumeGrams: Number(t?.volumeGrams ?? 0), reps: Number(t?.reps ?? 0), sets: Number(t?.sets ?? 0),
      };
    }).sort((a, b) => a.date.localeCompare(b.date));
  },

  /** Working sets from finished workouts up to a date, with exercise info — for monthly PRs. */
  async getWorkingSetsUntil(userId: number, untilDate: string): Promise<
    { date: string; exerciseId: number; exerciseName: string; gifUrl: string | null; reps: number; weightGrams: number }[]
  > {
    const rows = await db
      .select({
        date: workouts.date, exerciseId: exercises.id, exerciseName: exercises.name, gifUrl: exercises.gifUrl,
        reps: workoutSets.reps, weightGrams: workoutSets.weightGrams,
      })
      .from(workoutSets)
      .innerJoin(workouts, eq(workoutSets.workoutId, workouts.id))
      .innerJoin(exercises, eq(workoutSets.exerciseId, exercises.id))
      .where(and(
        eq(workouts.userId, userId), lte(workouts.date, untilDate),
        sql`${workouts.completedAt} is not null`, sql`coalesce(${workoutSets.isWarmup}, false) = false`,
      ));
    return rows.map(r => ({
      date: (r.date as unknown) instanceof Date ? (r.date as unknown as Date).toISOString().slice(0, 10) : String(r.date).slice(0, 10),
      exerciseId: r.exerciseId, exerciseName: r.exerciseName, gifUrl: r.gifUrl ?? null,
      reps: r.reps ?? 0, weightGrams: r.weightGrams ?? 0,
    }));
  },

  /** Every set the user has ever logged, with exercise name — for badge detection. */
  async getAllSetsWithExerciseNames(userId: number): Promise<
    { date: string; exerciseName: string; reps: number; weightGrams: number }[]
  > {
    const rows = await db
      .select({
        date:         workouts.date,
        exerciseName: exercises.name,
        reps:         workoutSets.reps,
        weightGrams:  workoutSets.weightGrams,
      })
      .from(workoutSets)
      .innerJoin(workouts, eq(workoutSets.workoutId, workouts.id))
      .innerJoin(exercises, eq(workoutSets.exerciseId, exercises.id))
      .where(eq(workouts.userId, userId));

    return rows.map(r => ({
      date:         (r.date as unknown) instanceof Date ? (r.date as unknown as Date).toISOString().slice(0, 10) : String(r.date).slice(0, 10),
      exerciseName: r.exerciseName,
      reps:         r.reps ?? 0,
      weightGrams:  r.weightGrams ?? 0,
    }));
  },

  // ── Badges ─────────────────────────────────────────────────────────────────
  async getUserBadgeIds(userId: number): Promise<Set<string>> {
    const rows = await db.select({ badgeId: userBadges.badgeId }).from(userBadges).where(eq(userBadges.userId, userId));
    return new Set(rows.map(r => r.badgeId));
  },
  async awardBadges(userId: number, badgeIds: string[]): Promise<void> {
    if (badgeIds.length === 0) return;
    await db.insert(userBadges).values(badgeIds.map(badgeId => ({ userId, badgeId })));
  },
  async revokeBadges(userId: number, badgeIds: string[]): Promise<void> {
    if (badgeIds.length === 0) return;
    await db.delete(userBadges).where(and(eq(userBadges.userId, userId), inArray(userBadges.badgeId, badgeIds)));
  },
  async getUserBadges(userId: number): Promise<UserBadge[]> {
    return db.select().from(userBadges).where(eq(userBadges.userId, userId)).orderBy(desc(userBadges.earnedAt));
  },

  // ── Workouts ───────────────────────────────────────────────────────────────
  async getWorkouts(userId: number, limit = 20): Promise<Workout[]> {
    return db.select().from(workouts).where(eq(workouts.userId, userId)).orderBy(desc(workouts.date)).limit(limit);
  },
  async createWorkout(data: InsertWorkout): Promise<Workout> {
    const [w] = await db.insert(workouts).values(data).returning();
    return w;
  },
  /**
   * Bulk-insert workouts in chunks (used by CSV import to avoid one round-trip
   * per row). Returned rows preserve the same order as `data` — Postgres
   * processes a single multi-row INSERT's VALUES list in order, and RETURNING
   * reflects that order.
   */
  async bulkCreateWorkouts(data: InsertWorkout[]): Promise<Workout[]> {
    if (data.length === 0) return [];
    const CHUNK = 500;
    const out: Workout[] = [];
    for (let i = 0; i < data.length; i += CHUNK) {
      out.push(...await db.insert(workouts).values(data.slice(i, i + CHUNK)).returning());
    }
    return out;
  },
  async getWorkoutById(id: number, userId: number): Promise<Workout | undefined> {
    const [w] = await db.select().from(workouts).where(and(eq(workouts.id, id), eq(workouts.userId, userId)));
    return w;
  },
  async updateWorkout(id: number, userId: number, data: Partial<InsertWorkout>): Promise<Workout | undefined> {
    const [w] = await db.update(workouts).set(data).where(and(eq(workouts.id, id), eq(workouts.userId, userId))).returning();
    return w;
  },
  async deleteWorkout(id: number, userId: number): Promise<void> {
    await db.delete(workouts).where(and(eq(workouts.id, id), eq(workouts.userId, userId)));
  },

  // ── Workout Sets ───────────────────────────────────────────────────────────
  async getWorkoutSets(workoutId: number): Promise<WorkoutSet[]> {
    return db.select().from(workoutSets).where(eq(workoutSets.workoutId, workoutId)).orderBy(workoutSets.exerciseId, workoutSets.setNumber);
  },
  /** Returns max weight (grams) + total reps per workout session for one exercise. */
  async getExerciseHistory(exerciseId: number, userId: number): Promise<
    {
      date: string;
      maxWeightGrams: number;   // heaviest weight lifted in any set
      e1rmGrams: number;        // best estimated 1RM (Epley): w*(1+r/30)
      bestSetVolume: number;    // max(reps*weight) across sets (grams)
      sessionVolume: number;    // sum(reps*weight) across all sets (grams)
      totalReps: number;
      sets: number;
      setsData: { reps: number; weightGrams: number }[];  // individual sets in order
    }[]
  > {
    const rows = await db
      .select({
        date:        workouts.date,
        weightGrams: workoutSets.weightGrams,
        reps:        workoutSets.reps,
        setNumber:   workoutSets.setNumber,
      })
      .from(workoutSets)
      .innerJoin(workouts, eq(workoutSets.workoutId, workouts.id))
      .where(and(eq(workoutSets.exerciseId, exerciseId), eq(workouts.userId, userId)))
      .orderBy(workouts.date, workoutSets.setNumber);

    function toDateStr(d: unknown): string {
      if (d instanceof Date) return d.toISOString().slice(0, 10);
      if (typeof d === "string") return d.slice(0, 10);
      return String(d).slice(0, 10);
    }

    const byDate = new Map<string, {
      maxW: number; bestE1rm: number; bestSetVol: number;
      sessionVol: number; totalReps: number; sets: number;
      setsData: { reps: number; weightGrams: number }[];
    }>();

    for (const r of rows) {
      const key = toDateStr(r.date);
      const w   = r.weightGrams ?? 0;
      const rep = r.reps ?? 0;
      const e1rm      = rep > 0 ? w * (1 + rep / 30) : w;   // Epley formula
      const setVol    = w * rep;
      const cur = byDate.get(key) ?? {
        maxW: 0, bestE1rm: 0, bestSetVol: 0, sessionVol: 0, totalReps: 0, sets: 0, setsData: [],
      };
      byDate.set(key, {
        maxW:       Math.max(cur.maxW, w),
        bestE1rm:   Math.max(cur.bestE1rm, e1rm),
        bestSetVol: Math.max(cur.bestSetVol, setVol),
        sessionVol: cur.sessionVol + setVol,
        totalReps:  cur.totalReps + rep,
        sets:       cur.sets + 1,
        setsData:   [...cur.setsData, { reps: rep, weightGrams: w }],
      });
    }

    return Array.from(byDate.entries()).map(([date, v]) => ({
      date,
      maxWeightGrams: v.maxW,
      e1rmGrams:      Math.round(v.bestE1rm),
      bestSetVolume:  v.bestSetVol,
      sessionVolume:  v.sessionVol,
      totalReps:      v.totalReps,
      sets:           v.sets,
      setsData:       v.setsData,
    }));
  },

  /**
   * Re-files the user's sets of one exercise under another, e.g. to undo an
   * old Hevy import that put dumbbell bench sets on the barbell bench. Only
   * sets inside this user's own workouts are touched. Filters narrow it to
   * one workout, a date range, and/or untimed workouts (imports and other
   * after-the-fact logs never get a `started_at`; live sessions always do).
   * Returns how many sets moved.
   */
  async moveWorkoutSets(
    userId: number,
    fromExerciseId: number,
    toExerciseId: number,
    opts: { workoutId?: number; fromDate?: string; toDate?: string; importedOnly?: boolean } = {},
  ): Promise<number> {
    const conds = [eq(workouts.userId, userId)];
    if (opts.workoutId) conds.push(eq(workouts.id, opts.workoutId));
    if (opts.fromDate) conds.push(gte(workouts.date, opts.fromDate));
    if (opts.toDate) conds.push(lte(workouts.date, opts.toDate));
    if (opts.importedOnly) conds.push(isNull(workouts.startedAt));
    const ownWorkouts = db.select({ id: workouts.id }).from(workouts).where(and(...conds));
    const moved = await db
      .update(workoutSets)
      .set({ exerciseId: toExerciseId })
      .where(and(eq(workoutSets.exerciseId, fromExerciseId), inArray(workoutSets.workoutId, ownWorkouts)))
      .returning({ id: workoutSets.id });
    return moved.length;
  },

  /** Returns the distinct exercise IDs the user has ever logged a set for. */
  async getLoggedExerciseIds(userId: number): Promise<number[]> {
    const rows = await db
      .selectDistinct({ exerciseId: workoutSets.exerciseId })
      .from(workoutSets)
      .innerJoin(workouts, eq(workoutSets.workoutId, workouts.id))
      .where(eq(workouts.userId, userId));
    return rows.map(r => r.exerciseId);
  },
  async createWorkoutSet(data: InsertWorkoutSet): Promise<WorkoutSet> {
    const [s] = await db.insert(workoutSets).values(data).returning();
    return s;
  },
  /**
   * Bulk-insert workout sets in chunks — used by CSV import, which otherwise
   * awaits one INSERT per set (easily 1,000+ round-trips for a multi-month
   * history) and was the actual cause of import timeouts on larger files.
   */
  async bulkCreateWorkoutSets(data: InsertWorkoutSet[]): Promise<void> {
    if (data.length === 0) return;
    const CHUNK = 500;
    for (let i = 0; i < data.length; i += CHUNK) {
      await db.insert(workoutSets).values(data.slice(i, i + CHUNK));
    }
  },
  async updateWorkoutSet(id: number, data: Partial<InsertWorkoutSet>): Promise<WorkoutSet | undefined> {
    const [s] = await db.update(workoutSets).set(data).where(eq(workoutSets.id, id)).returning();
    return s;
  },
  async deleteWorkoutSet(id: number): Promise<void> {
    await db.delete(workoutSets).where(eq(workoutSets.id, id));
  },
  // ── Heart Rate Log ─────────────────────────────────────────────────────────
  /** Bulk-insert a batch of readings (called from client flush every 30s) */
  async bulkInsertHeartRate(entries: InsertHeartRateLogEntry[]): Promise<void> {
    if (entries.length === 0) return;
    await db.insert(heartRateLog).values(entries);
  },
  /** Return all readings for a given UTC date (YYYY-MM-DD) */
  async getHeartRateForDate(userId: number, date: string): Promise<HeartRateLogEntry[]> {
    const start = new Date(`${date}T00:00:00.000Z`);
    const end   = new Date(`${date}T23:59:59.999Z`);
    return db.select().from(heartRateLog)
      .where(and(
        eq(heartRateLog.userId, userId),
        gte(heartRateLog.ts, start),
        lte(heartRateLog.ts, end),
      ))
      .orderBy(heartRateLog.ts);
  },
  /** Return one row per minute (last reading in that minute) for charting */
  async getHeartRateSummary(userId: number, date: string): Promise<{ ts: Date; bpm: number }[]> {
    const rows = await this.getHeartRateForDate(userId, date);
    // Downsample: keep last reading per 60-second bucket
    const buckets = new Map<number, { ts: Date; bpm: number }>();
    for (const r of rows) {
      const bucket = Math.floor(r.ts.getTime() / 60_000);
      buckets.set(bucket, { ts: r.ts, bpm: r.bpm });
    }
    return Array.from(buckets.values()).sort((a, b) => a.ts.getTime() - b.ts.getTime());
  },

  async getPreviousWorkoutSets(userId: number, exerciseId: number): Promise<WorkoutSet[]> {
    const [lastWorkout] = await db.select().from(workouts)
      .where(eq(workouts.userId, userId)).orderBy(desc(workouts.date)).limit(1);
    if (!lastWorkout) return [];
    const sessions = await db.select().from(workouts).where(eq(workouts.userId, userId)).orderBy(desc(workouts.date)).limit(10);
    for (const session of sessions) {
      const sets = await db.select().from(workoutSets)
        .where(and(eq(workoutSets.workoutId, session.id), eq(workoutSets.exerciseId, exerciseId)));
      if (sets.length > 0) return sets;
    }
    return [];
  },

  /** For each exerciseId, find the most-recent set that has a non-zero weight.
   *  Returns a map of exerciseId → weightGrams.
   *  Uses name-based aliasing so CSV-imported exercises (different IDs, same name)
   *  are matched back to the canonical template exercise ID. */
  async getLastWeightsForExercises(userId: number, exerciseIds: number[]): Promise<Record<number, number>> {
    const lifts = await storage.getLastLifts(userId, exerciseIds);
    return Object.fromEntries(Object.entries(lifts).map(([id, l]) => [id, l.grams]));
  },

  /** Like getLastWeightsForExercises, plus the date of that workout. */
  async getLastLifts(userId: number, exerciseIds: number[]): Promise<Record<number, { grams: number; date: string }>> {
    if (exerciseIds.length === 0) return {};

    // 1. Look up the names of the requested exercises
    const exRows = await db.select({ id: exercises.id, name: exercises.name })
      .from(exercises)
      .where(inArray(exercises.id, exerciseIds));
    if (exRows.length === 0) return {};

    // 2. For each name, find ALL exercise IDs that share that name (case-insensitive).
    //    This catches CSV-imported duplicates created with a different ID.
    const nameToCanonicalId: Record<string, number> = {};
    for (const ex of exRows) nameToCanonicalId[ex.name.toLowerCase()] = ex.id;

    const nameList = exRows.map(e => e.name.toLowerCase());
    const aliasRows = await db.select({ id: exercises.id, name: exercises.name })
      .from(exercises)
      .where(inArray(sql`lower(${exercises.name})`, nameList));

    // aliasId → canonicalId (the template exercise ID we need to return)
    const aliasToCanonical: Record<number, number> = {};
    for (const a of aliasRows) {
      const canonical = nameToCanonicalId[a.name.toLowerCase()];
      if (canonical !== undefined) aliasToCanonical[a.id] = canonical;
    }

    // The full set of exercise IDs we're interested in (original + aliases)
    const allRelevantIds = new Set(Object.keys(aliasToCanonical).map(Number));

    // 3. Scan the 50 most recent workouts (more history since CSV data may be old)
    const recentWorkouts = await db.select().from(workouts)
      .where(eq(workouts.userId, userId))
      .orderBy(desc(workouts.completedAt), desc(workouts.date))
      .limit(50);
    if (recentWorkouts.length === 0) return {};

    const result: Record<number, { grams: number; date: string }> = {};
    const found = new Set<number>(); // canonical IDs already resolved

    for (const w of recentWorkouts) {
      if (found.size >= exerciseIds.length) break;
      const sets = await db.select().from(workoutSets)
        .where(eq(workoutSets.workoutId, w.id))
        .orderBy(desc(workoutSets.setNumber));
      for (const s of sets) {
        if (!allRelevantIds.has(s.exerciseId)) continue;
        if (!s.weightGrams || s.weightGrams <= 0) continue;
        const canonicalId = aliasToCanonical[s.exerciseId];
        if (canonicalId !== undefined && !found.has(canonicalId)) {
          result[canonicalId] = { grams: s.weightGrams, date: String(w.date) };
          found.add(canonicalId);
        }
      }
    }
    return result;
  },

  // ── Saved Meals ────────────────────────────────────────────────────────────
  async getMeals(userId: number): Promise<(SavedMeal & { ingredients: MealIngredient[] })[]> {
    const meals = await db.select().from(savedMeals)
      .where(eq(savedMeals.userId, userId))
      .orderBy(desc(savedMeals.createdAt));
    const result = [];
    for (const meal of meals) {
      const ingredients = await db.select().from(mealIngredients)
        .where(eq(mealIngredients.mealId, meal.id));
      result.push({ ...meal, ingredients });
    }
    return result;
  },

  async getMeal(id: number, userId: number): Promise<(SavedMeal & { ingredients: MealIngredient[] }) | null> {
    const [meal] = await db.select().from(savedMeals)
      .where(and(eq(savedMeals.id, id), eq(savedMeals.userId, userId)));
    if (!meal) return null;
    const ingredients = await db.select().from(mealIngredients)
      .where(eq(mealIngredients.mealId, id));
    return { ...meal, ingredients };
  },

  async createMeal(
    data: InsertSavedMeal,
    ingredients: InsertMealIngredient[]
  ): Promise<SavedMeal & { ingredients: MealIngredient[] }> {
    const [meal] = await db.insert(savedMeals).values(data).returning();
    const rows = await db.insert(mealIngredients)
      .values(ingredients.map(i => ({ ...i, mealId: meal.id })))
      .returning();
    return { ...meal, ingredients: rows };
  },

  async updateMeal(
    id: number,
    userId: number,
    data: Partial<InsertSavedMeal>,
    ingredients?: InsertMealIngredient[]
  ): Promise<(SavedMeal & { ingredients: MealIngredient[] }) | null> {
    const [meal] = await db.update(savedMeals)
      .set({ name: data.name, description: data.description })
      .where(and(eq(savedMeals.id, id), eq(savedMeals.userId, userId)))
      .returning();
    if (!meal) return null;
    if (ingredients) {
      await db.delete(mealIngredients).where(eq(mealIngredients.mealId, id));
      await db.insert(mealIngredients)
        .values(ingredients.map(i => ({ ...i, mealId: id })));
    }
    const rows = await db.select().from(mealIngredients)
      .where(eq(mealIngredients.mealId, id));
    return { ...meal, ingredients: rows };
  },

  async deleteMeal(id: number, userId: number): Promise<void> {
    await db.delete(savedMeals)
      .where(and(eq(savedMeals.id, id), eq(savedMeals.userId, userId)));
  },

  async logMeal(
    mealId: number,
    userId: number,
    date: string,
    mealType: string
  ): Promise<FoodLogEntry[]> {
    const [meal] = await db.select().from(savedMeals)
      .where(and(eq(savedMeals.id, mealId), eq(savedMeals.userId, userId)));
    if (!meal) throw new Error("Meal not found");
    const ingredients = await db.select().from(mealIngredients)
      .where(eq(mealIngredients.mealId, mealId));
    await this.clearFastedDay(userId, date);
    const entries = await db.insert(foodLog)
      .values(ingredients.map(ing => ({
        userId,
        date,
        mealType,
        foodItemId: ing.foodItemId,
        foodName: ing.foodName,
        servings: ing.servings,
        caloriesActual: ing.caloriesActual,
        proteinActual: ing.proteinActual,
        carbsActual: ing.carbsActual,
        fatActual: ing.fatActual,
        mealGroupId: mealId,
        mealGroupName: meal.name,
      })))
      .returning();
    return entries;
  },

  // ── Follows ────────────────────────────────────────────────────────────
  // A friendships row means "userId follows friendId". It is pending until
  // friendId approves the request, then accepted.

  /** The follow row from follower → target, if any */
  async getFriendship(followerId: number, targetId: number): Promise<Friendship | undefined> {
    const [row] = await db.select().from(friendships).where(
      and(eq(friendships.userId, followerId), eq(friendships.friendId, targetId))
    );
    return row;
  },

  /** Ask to follow someone (pending until they approve) */
  async sendFriendRequest(followerId: number, targetId: number): Promise<Friendship> {
    const [row] = await db.insert(friendships).values({ userId: followerId, friendId: targetId, status: "pending" }).returning();
    return row;
  },

  /** Approve a follow request — only the person being followed may */
  async acceptFriendRequest(id: number, recipientUserId: number): Promise<Friendship | undefined> {
    const [row] = await db.update(friendships)
      .set({ status: "accepted" })
      .where(and(eq(friendships.id, id), eq(friendships.friendId, recipientUserId)))
      .returning();
    return row;
  },

  /** Stop following (or cancel a request): removes follower → target only */
  async removeFriendship(followerId: number, targetId: number): Promise<void> {
    await db.delete(friendships).where(
      and(eq(friendships.userId, followerId), eq(friendships.friendId, targetId))
    );
  },

  async usersByIds(ids: number[]): Promise<Map<number, User>> {
    if (!ids.length) return new Map();
    const rows = await db.select().from(users).where(inArray(users.id, ids));
    return new Map(rows.map(u => [u.id, u]));
  },

  /** People this user follows (accepted). Kept as getFriends for existing callers. */
  async getFriends(userId: number): Promise<{ friendship: Friendship; friend: User }[]> {
    const rows = await db.select().from(friendships)
      .where(and(eq(friendships.userId, userId), eq(friendships.status, "accepted")));
    const people = await this.usersByIds(rows.map(r => r.friendId));
    return rows.flatMap(f => people.get(f.friendId) ? [{ friendship: f, friend: people.get(f.friendId)! }] : []);
  },

  /** People who follow this user (accepted) */
  async getFollowers(userId: number): Promise<{ friendship: Friendship; follower: User }[]> {
    const rows = await db.select().from(friendships)
      .where(and(eq(friendships.friendId, userId), eq(friendships.status, "accepted")));
    const people = await this.usersByIds(rows.map(r => r.userId));
    return rows.flatMap(f => people.get(f.userId) ? [{ friendship: f, follower: people.get(f.userId)! }] : []);
  },

  /** Follow requests waiting for this user's approval */
  async getPendingRequests(userId: number): Promise<{ friendship: Friendship; sender: User }[]> {
    const rows = await db.select().from(friendships)
      .where(and(eq(friendships.friendId, userId), eq(friendships.status, "pending")));
    const people = await this.usersByIds(rows.map(r => r.userId));
    return rows.flatMap(f => people.get(f.userId) ? [{ friendship: f, sender: people.get(f.userId)! }] : []);
  },

  /** Every follow row this user is part of, for computing button states */
  async getFollowRows(userId: number): Promise<Friendship[]> {
    return db.select().from(friendships)
      .where(or(eq(friendships.userId, userId), eq(friendships.friendId, userId)));
  },

  /** True when viewer follows target (accepted) — what lets viewer see target's data */
  async areFriends(viewerId: number, targetId: number): Promise<boolean> {
    const row = await this.getFriendship(viewerId, targetId);
    return row?.status === "accepted";
  },

  /** Either one follows the other — enough to message or share a routine */
  async canInteract(a: number, b: number): Promise<boolean> {
    return (await this.areFriends(a, b)) || (await this.areFriends(b, a));
  },

  // ── Messages ───────────────────────────────────────────────────────────────
  async sendMessage(senderId: number, recipientId: number, body: string): Promise<Message> {
    const [m] = await db.insert(messages).values({ senderId, recipientId, body }).returning();
    return m;
  },

  /** Newest `limit` messages between two people, returned oldest first */
  async getThread(a: number, b: number, limit = 200): Promise<Message[]> {
    const rows = await db.select().from(messages).where(or(
      and(eq(messages.senderId, a), eq(messages.recipientId, b)),
      and(eq(messages.senderId, b), eq(messages.recipientId, a)),
    )).orderBy(desc(messages.createdAt), desc(messages.id)).limit(limit);
    return rows.reverse();
  },

  async markThreadRead(readerId: number, otherId: number): Promise<void> {
    await db.update(messages).set({ readAt: new Date() }).where(and(
      eq(messages.senderId, otherId), eq(messages.recipientId, readerId), isNull(messages.readAt),
    ));
  },

  /** Recent messages involving this user, newest first (grouped into conversations by the route) */
  async getRecentMessages(userId: number, limit = 500): Promise<Message[]> {
    return db.select().from(messages)
      .where(or(eq(messages.senderId, userId), eq(messages.recipientId, userId)))
      .orderBy(desc(messages.createdAt), desc(messages.id)).limit(limit);
  },

  /** Search users by name or email, excluding self, returning friendship status.
   *  When query is empty, returns all platform users (browse mode). */
  async searchUsers(currentUserId: number, query: string): Promise<Array<{
    id: number;
    name: string;
    avatarUpdatedAt: Date | null;
    username: string | null;
    bio: string | null;
    friendshipStatus: "none" | "pending_sent" | "pending_received" | "friends";
    friendshipId?: number;
    followsMe: boolean;
  }>> {
    const q = query.trim();
    const results = await db.select().from(users)
      .where(
        q
          ? and(
              ne(users.id, currentUserId),
              or(
                sql`lower(${users.name}) like ${`%${q.toLowerCase()}%`}`,
                sql`lower(${users.email}) like ${`%${q.toLowerCase()}%`}`,
                sql`${users.username} like ${`%${q.toLowerCase().replace(/^@/, "")}%`}`,
              )
            )
          : ne(users.id, currentUserId)
      )
      .orderBy(users.name)
      .limit(50);

    const rows = await this.getFollowRows(currentUserId);
    return results.map(u => {
      const mine = rows.find(r => r.userId === currentUserId && r.friendId === u.id);
      const theirs = rows.find(r => r.userId === u.id && r.friendId === currentUserId);
      const friendshipStatus: "none" | "pending_sent" | "pending_received" | "friends" =
        mine?.status === "accepted" ? "friends"
        : mine ? "pending_sent"
        : theirs?.status === "pending" ? "pending_received"
        : "none";
      return {
        id: u.id, name: u.name, username: u.username, avatarUpdatedAt: u.avatarUpdatedAt, bio: u.bio, friendshipStatus,
        friendshipId: friendshipStatus === "pending_received" ? theirs?.id : mine?.id,
        followsMe: theirs?.status === "accepted",
      };
    });
  },

  /**
   * Compute workout streak for a user: count consecutive days ending today
   * where at least one workout was logged.
   */
  /** Dates (YYYY-MM-DD) the user logged ANY activity — a workout or food. */
  async getActivityDates(userId: number): Promise<Set<string>> {
    const norm = (raw: unknown) => raw instanceof Date ? raw.toISOString().slice(0, 10) : String(raw).slice(0, 10);
    const [wk, fd] = await Promise.all([
      db.select({ date: workouts.date }).from(workouts).where(eq(workouts.userId, userId)),
      db.selectDistinct({ date: foodLog.date }).from(foodLog).where(eq(foodLog.userId, userId)),
    ]);
    const set = new Set<string>();
    for (const r of wk) set.add(norm(r.date));
    for (const r of fd) set.add(norm(r.date));
    return set;
  },

  /** Working (non-warmup) sets joined with their workout date + exercise name. */
  async getStrengthSets(userId: number): Promise<StrengthSet[]> {
    const norm = (raw: unknown) => raw instanceof Date ? raw.toISOString().slice(0, 10) : String(raw).slice(0, 10);
    const rows = await db
      .select({
        exerciseId:  workoutSets.exerciseId,
        name:        exercises.name,
        date:        workouts.date,
        reps:        workoutSets.reps,
        weightGrams: workoutSets.weightGrams,
      })
      .from(workoutSets)
      .innerJoin(workouts, eq(workoutSets.workoutId, workouts.id))
      .innerJoin(exercises, eq(workoutSets.exerciseId, exercises.id))
      .where(and(eq(workouts.userId, userId), sql`coalesce(${workoutSets.isWarmup}, false) = false`, gt(workoutSets.weightGrams, 0), gt(workoutSets.reps, 0)));
    return rows.map(r => ({ ...r, date: norm(r.date) }));
  },

  async computeStreak(userId: number): Promise<number> {
    return (await this.getWeeklyStreak(userId)).weeks;
  },

  /** Weekly streak from workout days against the user's weekly goal (their own, else from their routine, else 3). */
  async getWeeklyStreak(userId: number): Promise<WeeklyStreak> {
    const norm = (raw: unknown) => raw instanceof Date ? raw.toISOString().slice(0, 10) : String(raw).slice(0, 10);
    const [rows, routine, goals] = await Promise.all([
      db.select({ date: workouts.date }).from(workouts).where(eq(workouts.userId, userId)),
      this.getActiveRoutine(userId),
      this.getActivityGoals(userId),
    ]);
    const target = goals.workoutsPerWeek ?? weeklyTargetFromRoutine(routine?.days as any);
    return weeklyStreak(rows.map(r => norm(r.date)), target, new Date().toISOString().slice(0, 10));
  },

  /** Rich score breakdown for leaderboards + friend cards. */
  async getScore(userId: number): Promise<{ points: number; streak: number; workouts: number; proteinDays: number; prs: number }> {
    const target = await db.select().from(nutritionTargets)
      .where(eq(nutritionTargets.userId, userId))
      .orderBy(desc(nutritionTargets.effectiveDate), desc(nutritionTargets.id)).limit(1);
    const proteinTarget = target[0]?.proteinG ?? 150;

    const [weekly, wkCount, proteinDayRows, strengthSets] = await Promise.all([
      this.getWeeklyStreak(userId),
      db.select({ count: sql<number>`count(*)` }).from(workouts).where(eq(workouts.userId, userId)),
      db.select({ date: foodLog.date }).from(foodLog).where(eq(foodLog.userId, userId))
        .groupBy(foodLog.date)
        .having(sql`coalesce(sum(${foodLog.proteinActual}), 0) >= ${proteinTarget * 0.9}`),
      this.getStrengthSets(userId),
    ]);

    const streak      = weekly.weeks;
    const workoutCnt  = Number(wkCount[0]?.count ?? 0);
    const proteinDays = proteinDayRows.length;
    const prs         = countPRs(sessionBests(strengthSets));
    const points      = computePointsTotal({ workouts: workoutCnt, proteinDays, prs, streak });

    return { points, streak, workouts: workoutCnt, proteinDays, prs };
  },

  // ── AI Coach Plans ─────────────────────────────────────────────────────────
  async getAiCoachPlan(userId: number): Promise<any | null> {
    const [row] = await db.select().from(aiCoachPlans)
      .where(eq(aiCoachPlans.userId, userId))
      .orderBy(desc(aiCoachPlans.createdAt)).limit(1);
    return row?.planJson ?? null;
  },

  async saveAiCoachPlan(userId: number, plan: any): Promise<void> {
    // Delete old, insert new (simple upsert pattern)
    await db.delete(aiCoachPlans).where(eq(aiCoachPlans.userId, userId));
    await db.insert(aiCoachPlans).values({ userId, planJson: plan });
  },

  /** Read-modify-write the stored coach plan JSON (creates an empty one if none exists). */
  async updateAiCoachPlan(userId: number, update: (plan: any) => any): Promise<any> {
    const [row] = await db.select().from(aiCoachPlans)
      .where(eq(aiCoachPlans.userId, userId))
      .orderBy(desc(aiCoachPlans.createdAt)).limit(1);
    const next = update(row?.planJson ?? {});
    if (row) await db.update(aiCoachPlans).set({ planJson: next }).where(eq(aiCoachPlans.id, row.id));
    else await db.insert(aiCoachPlans).values({ userId, planJson: next });
    return next;
  },

  /** Heaviest working-set weight per exercise the user has logged, with how many sets they've done. */
  async getBestWeights(userId: number): Promise<{ exerciseId: number; bestGrams: number; sets: number }[]> {
    const rows = await db
      .select({
        exerciseId: workoutSets.exerciseId,
        bestGrams:  sql<number>`max(${workoutSets.weightGrams})`,
        sets:       sql<number>`count(*)`,
      })
      .from(workoutSets)
      .innerJoin(workouts, eq(workoutSets.workoutId, workouts.id))
      .where(and(eq(workouts.userId, userId), sql`coalesce(${workoutSets.isWarmup}, false) = false`, gt(workoutSets.weightGrams, 0)))
      .groupBy(workoutSets.exerciseId);
    return rows.map(r => ({ exerciseId: r.exerciseId, bestGrams: Number(r.bestGrams), sets: Number(r.sets) }));
  },

  /** Calories and protein eaten per day between two dates (inclusive), days with logs only. */
  async getDailyFoodTotals(userId: number, from: string, to: string): Promise<{ date: string; calories: number; protein: number; carbs: number; fat: number }[]> {
    const rows = await db
      .select({
        date:     foodLog.date,
        calories: sql<number>`coalesce(sum(${foodLog.caloriesActual}), 0)`,
        protein:  sql<number>`coalesce(sum(${foodLog.proteinActual}), 0)`,
        carbs:    sql<number>`coalesce(sum(${foodLog.carbsActual}), 0)`,
        fat:      sql<number>`coalesce(sum(${foodLog.fatActual}), 0)`,
      })
      .from(foodLog)
      .where(and(eq(foodLog.userId, userId), gte(foodLog.date, from), lte(foodLog.date, to)))
      .groupBy(foodLog.date);
    return rows.map(r => ({
      date: (r.date as any) instanceof Date ? (r.date as any).toISOString().slice(0, 10) : String(r.date).slice(0, 10),
      calories: Number(r.calories),
      protein: Number(r.protein),
      carbs: Number(r.carbs),
      fat: Number(r.fat),
    }));
  },

  // ── Active Routine ─────────────────────────────────────────────────────────
  // ── Daily activity ──
  async getActivity(userId: number, start: string, end: string): Promise<DailyActivity[]> {
    await ensureActivityTables();
    return db.select().from(dailyActivity)
      .where(and(eq(dailyActivity.userId, userId), gte(dailyActivity.date, start), lte(dailyActivity.date, end)))
      .orderBy(dailyActivity.date);
  },

  /** Insert or update one day; only the fields given are changed (null clears a metric). */
  async upsertActivity(userId: number, date: string, values: ActivityValues): Promise<DailyActivity> {
    await ensureActivityTables();
    const [row] = await db.insert(dailyActivity)
      .values({ userId, date, ...values, updatedAt: new Date() })
      .onConflictDoUpdate({ target: [dailyActivity.userId, dailyActivity.date], set: { ...values, updatedAt: new Date() } })
      .returning();
    return row;
  },

  /** workoutsPerWeek is the user's own weekly goal, or null to follow their routine. */
  async getActivityGoals(userId: number): Promise<{ steps: number; sleepMinutes: number; workoutsPerWeek: number | null }> {
    await ensureActivityTables();
    const [row] = await db.select().from(dailyActivity)
      .where(and(eq(dailyActivity.userId, userId), eq(dailyActivity.date, ACTIVITY_GOALS_DATE)));
    return { steps: row?.steps ?? DEFAULT_STEP_GOAL, sleepMinutes: row?.sleepMinutes ?? DEFAULT_SLEEP_GOAL_MIN, workoutsPerWeek: row?.workoutGoal ?? null };
  },

  async setActivityGoals(userId: number, goals: { steps?: number; sleepMinutes?: number; workoutsPerWeek?: number | null }) {
    const values: ActivityValues = {};
    if (goals.steps !== undefined) values.steps = goals.steps;
    if (goals.sleepMinutes !== undefined) values.sleepMinutes = goals.sleepMinutes;
    if (goals.workoutsPerWeek !== undefined) values.workoutGoal = goals.workoutsPerWeek;
    await this.upsertActivity(userId, ACTIVITY_GOALS_DATE, values);
    return this.getActivityGoals(userId);
  },

  /** Total distance (meters) per user between two dates, for the leaderboard. */
  async getDistanceTotals(userIds: number[], start: string, end: string): Promise<Map<number, number>> {
    await ensureActivityTables();
    if (!userIds.length) return new Map();
    const [device, entries] = await Promise.all([
      db.select({ userId: dailyActivity.userId, date: dailyActivity.date, m: dailyActivity.distanceM }).from(dailyActivity)
        .where(and(inArray(dailyActivity.userId, userIds), gte(dailyActivity.date, start), lte(dailyActivity.date, end))),
      db.select({ userId: distanceEntries.userId, date: distanceEntries.date, m: distanceEntries.meters }).from(distanceEntries)
        .where(and(inArray(distanceEntries.userId, userIds), gte(distanceEntries.date, start), lte(distanceEntries.date, end))),
    ]);
    // Per day: the bigger of the device total and the logged entries
    const day = new Map<string, { device: number; logged: number }>();
    const at = (u: number, d: string) => { const k = `${u}|${d}`; let v = day.get(k); if (!v) day.set(k, v = { device: 0, logged: 0 }); return v; };
    for (const r of device) at(r.userId, r.date).device += r.m ?? 0;
    for (const r of entries) at(r.userId, r.date).logged += r.m;
    const totals = new Map<number, number>();
    for (const [k, v] of day) { const u = Number(k.split("|")[0]); totals.set(u, (totals.get(u) ?? 0) + Math.max(v.device, v.logged)); }
    return totals;
  },

  // ── Distance entries (logged runs/walks) ──
  async getDistanceEntries(userId: number, start: string, end: string): Promise<DistanceEntry[]> {
    await ensureActivityTables();
    return db.select().from(distanceEntries)
      .where(and(eq(distanceEntries.userId, userId), gte(distanceEntries.date, start), lte(distanceEntries.date, end)))
      .orderBy(distanceEntries.date, distanceEntries.id);
  },
  async addDistanceEntry(userId: number, date: string, meters: number, durationSec: number | null): Promise<DistanceEntry> {
    await ensureActivityTables();
    const [row] = await db.insert(distanceEntries).values({ userId, date, meters, durationSec }).returning();
    return row;
  },
  async updateDistanceEntry(id: number, userId: number, values: { meters?: number; durationSec?: number | null }): Promise<DistanceEntry | undefined> {
    await ensureActivityTables();
    const [row] = await db.update(distanceEntries).set(values)
      .where(and(eq(distanceEntries.id, id), eq(distanceEntries.userId, userId))).returning();
    return row;
  },
  async deleteDistanceEntry(id: number, userId: number): Promise<boolean> {
    await ensureActivityTables();
    const rows = await db.delete(distanceEntries).where(and(eq(distanceEntries.id, id), eq(distanceEntries.userId, userId))).returning({ id: distanceEntries.id });
    return rows.length > 0;
  },
  /** Older app versions set one number per day: replace that day's entries with it (null clears them). */
  async replaceDistanceEntries(userId: number, date: string, meters: number | null): Promise<void> {
    await ensureActivityTables();
    await db.delete(distanceEntries).where(and(eq(distanceEntries.userId, userId), eq(distanceEntries.date, date)));
    if (meters != null && meters > 0) await db.insert(distanceEntries).values({ userId, date, meters });
  },

  /** Per-workout duration, working-set count and volume (lbs) between two dates, for calorie estimates. */
  async getWorkoutLoads(userId: number, start: string, end: string): Promise<{ date: string; minutes: number | null; sets: number; volumeLbs: number }[]> {
    const rows = await db.select({
      date: workouts.date,
      minutes: workouts.durationMinutes,
      sets: sql<number>`count(${workoutSets.id}) filter (where not coalesce(${workoutSets.isWarmup}, false))`,
      volumeGrams: sql<number>`coalesce(sum(${workoutSets.weightGrams} * ${workoutSets.reps}) filter (where not coalesce(${workoutSets.isWarmup}, false)), 0)`,
    })
      .from(workouts)
      .leftJoin(workoutSets, eq(workoutSets.workoutId, workouts.id))
      .where(and(eq(workouts.userId, userId), gte(workouts.date, start), lte(workouts.date, end), sql`${workouts.completedAt} is not null`))
      .groupBy(workouts.id, workouts.date, workouts.durationMinutes);
    return rows.map(r => ({ date: r.date, minutes: r.minutes, sets: Number(r.sets), volumeLbs: Number(r.volumeGrams) / 453.592 }));
  },

  // ── Apple Health (Shortcuts) sync tokens ──
  /** Makes a new private sync token (replacing any old one) and returns it; only its hash is stored. */
  async createHealthImportToken(userId: number): Promise<string> {
    await ensureActivityTables();
    const token = (await import("crypto")).randomBytes(24).toString("base64url");
    const tokenHash = await sha256(token);
    await db.insert(healthImportTokens).values({ userId, tokenHash })
      .onConflictDoUpdate({ target: healthImportTokens.userId, set: { tokenHash, createdAt: new Date(), lastUsedAt: null } });
    return token;
  },

  async deleteHealthImportToken(userId: number): Promise<void> {
    await ensureActivityTables();
    await db.delete(healthImportTokens).where(eq(healthImportTokens.userId, userId));
  },

  async getHealthImportStatus(userId: number): Promise<{ connected: boolean; lastSyncAt: Date | null }> {
    await ensureActivityTables();
    const [row] = await db.select().from(healthImportTokens).where(eq(healthImportTokens.userId, userId));
    return { connected: !!row, lastSyncAt: row?.lastUsedAt ?? null };
  },

  /** The user a sync token belongs to (and marks it used), or null. */
  async userForHealthImportToken(token: string): Promise<number | null> {
    await ensureActivityTables();
    const [row] = await db.update(healthImportTokens).set({ lastUsedAt: new Date() })
      .where(eq(healthImportTokens.tokenHash, await sha256(token))).returning({ userId: healthImportTokens.userId });
    return row?.userId ?? null;
  },

  // ── Tasks ──
  async getTasks(userId: number, start: string, end: string): Promise<Task[]> {
    await ensureTasksTable();
    return db.select().from(tasks)
      .where(and(eq(tasks.userId, userId), gte(tasks.date, start), lte(tasks.date, end)))
      .orderBy(tasks.date, sql`${tasks.time} NULLS LAST`, tasks.id);
  },

  async createTask(userId: number, values: { date: string; title: string; time?: string | null }): Promise<Task> {
    await ensureTasksTable();
    const [row] = await db.insert(tasks).values({ userId, date: values.date, title: values.title, time: values.time ?? null }).returning();
    return row;
  },

  async updateTask(userId: number, id: number, patch: Partial<Pick<Task, "date" | "title" | "time" | "done">>): Promise<Task | undefined> {
    await ensureTasksTable();
    const [row] = await db.update(tasks).set(patch).where(and(eq(tasks.id, id), eq(tasks.userId, userId))).returning();
    return row;
  },

  async deleteTask(userId: number, id: number): Promise<boolean> {
    await ensureTasksTable();
    const rows = await db.delete(tasks).where(and(eq(tasks.id, id), eq(tasks.userId, userId))).returning({ id: tasks.id });
    return rows.length > 0;
  },

  /** Workouts on dates in [start, end], for the Schedule page. */
  async getWorkoutsBetween(userId: number, start: string, end: string): Promise<Workout[]> {
    return db.select().from(workouts)
      .where(and(eq(workouts.userId, userId), gte(workouts.date, start), lte(workouts.date, end)))
      .orderBy(workouts.date, workouts.startedAt);
  },

  async getActiveRoutine(userId: number): Promise<ActiveRoutine | undefined> {
    const [row] = await db.select().from(activeRoutines).where(eq(activeRoutines.userId, userId));
    return row;
  },

  /** Replace the user's active routine (one per user — simple delete + insert). */
  async setActiveRoutine(userId: number, days: RoutineDay[], lastCheckedDate: string): Promise<ActiveRoutine> {
    await db.delete(activeRoutines).where(eq(activeRoutines.userId, userId));
    const [row] = await db.insert(activeRoutines).values({ userId, days, currentIndex: 0, lastCheckedDate }).returning();
    return row;
  },

  async updateActiveRoutineState(id: number, currentIndex: number, lastCheckedDate: string): Promise<void> {
    await db.update(activeRoutines).set({ currentIndex, lastCheckedDate }).where(eq(activeRoutines.id, id));
  },

  async clearActiveRoutine(userId: number): Promise<void> {
    await db.delete(activeRoutines).where(eq(activeRoutines.userId, userId));
  },

  // ── Coming back after a break ──────────────────────────────────────────────
  /** Distinct days since `since` with a finished workout, food logged or a weigh-in. */
  async getRecentActivityDays(userId: number, since: string): Promise<string[]> {
    const r = await db.execute(sql`SELECT DISTINCT d FROM (
      SELECT "date"::text AS d FROM "workouts" WHERE "user_id" = ${userId} AND "completed_at" IS NOT NULL AND "date" >= ${since}
      UNION SELECT "date"::text FROM "food_log" WHERE "user_id" = ${userId} AND "date" >= ${since}
      UNION SELECT "date"::text FROM "body_measurements" WHERE "user_id" = ${userId} AND "date" >= ${since}
    ) x`);
    return (r.rows as any[]).map(row => String(row.d));
  },

  // ── Fresh start: archive history, restore it later (server/services/archive.ts) ──
  listArchives: (userId: number) => archives.list(userId),
  async createFreshStart(userId: number, today: string) {
    await Promise.all([ensureTasksTable(), ensureActivityTables()]);
    return archives.create(userId, today);
  },
  getArchiveExport: (userId: number, archiveId: number) => archives.exportData(userId, archiveId),
  async restoreArchive(userId: number, archiveId: number) {
    await Promise.all([ensureTasksTable(), ensureActivityTables()]);
    return archives.restore(userId, archiveId);
  },
  deleteArchive: (userId: number, archiveId: number) => archives.remove(userId, archiveId),

  /**
   * Compute total points for a user:
   * 100 pts per workout logged, 50 pts per day hitting protein ≥ 90% of target
   */
  async computePoints(userId: number): Promise<number> {
    const workoutCount = await db.select({ count: sql<number>`count(*)` })
      .from(workouts).where(eq(workouts.userId, userId));
    const wPts = Number(workoutCount[0]?.count ?? 0) * 100;

    // Days where protein ≥ 90% of target
    const target = await db.select().from(nutritionTargets)
      .where(eq(nutritionTargets.userId, userId))
      .orderBy(desc(nutritionTargets.effectiveDate), desc(nutritionTargets.id)).limit(1);
    const proteinTarget = target[0]?.proteinG ?? 150;

    const proteinDays = await db.select({ date: foodLog.date })
      .from(foodLog)
      .where(eq(foodLog.userId, userId))
      .groupBy(foodLog.date)
      .having(sql`coalesce(sum(${foodLog.proteinActual}), 0) >= ${proteinTarget * 0.9}`);
    const mPts = proteinDays.length * 50;

    return wPts + mPts;
  },
};
