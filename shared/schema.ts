import { pgTable, serial, text, integer, real, boolean, timestamp, date, jsonb, index, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// ─── Users ───────────────────────────────────────────────────────────────────
export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  name: text("name").notNull(),
  bio: text("bio"),
  username: text("username").unique(), // lowercase handle, shown as @username
  website: text("website"),
  // When each photo last changed (null = none). The image itself lives in user_photos.
  avatarUpdatedAt: timestamp("avatar_updated_at"),
  coverUpdatedAt: timestamp("cover_updated_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertUserSchema = createInsertSchema(users).omit({ id: true, createdAt: true });
export type User = typeof users.$inferSelect;
export type InsertUser = z.infer<typeof insertUserSchema>;

// ─── User Profiles ────────────────────────────────────────────────────────────
export const userProfiles = pgTable("user_profiles", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id),
  heightCm: real("height_cm"),
  birthDate: date("birth_date"),
  sex: text("sex"), // male | female | other
  activityLevel: text("activity_level").default("moderate"), // sedentary|light|moderate|active|very_active
  weightUnitPref: text("weight_unit_pref").default("lbs"), // lbs | kg
  volumeUnitPref: text("volume_unit_pref").default("oz"), // oz | ml
  // Adaptive TDEE: measured maintenance calories back-solved from logged intake
  // + weight trend. Null until there's enough data; targets fall back to formula.
  estimatedTdee: real("estimated_tdee"),
  tdeeUpdatedAt: timestamp("tdee_updated_at"),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertUserProfileSchema = createInsertSchema(userProfiles).omit({ id: true });
export type UserProfile = typeof userProfiles.$inferSelect;
export type InsertUserProfile = z.infer<typeof insertUserProfileSchema>;

// ─── Goals ────────────────────────────────────────────────────────────────────
export const goals = pgTable("goals", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id),
  type: text("type").notNull(), // weight_loss | weight_gain | strength | body_comp
  label: text("label").notNull(),
  targetValue: real("target_value").notNull(), // grams for weight, grams for lifts
  unit: text("unit").notNull(), // lbs | kg | % (body fat)
  deadline: date("deadline"),
  startValue: real("start_value"),
  startDate: date("start_date"),
  isActive: boolean("is_active").default(true),
  notes: text("notes"),
  exerciseId: integer("exercise_id"), // for strength goals
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertGoalSchema = createInsertSchema(goals).omit({ id: true, createdAt: true });
export type Goal = typeof goals.$inferSelect;
export type InsertGoal = z.infer<typeof insertGoalSchema>;

// ─── Body Measurements ────────────────────────────────────────────────────────
export const bodyMeasurements = pgTable("body_measurements", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id),
  date: date("date").notNull(),
  weightGrams: real("weight_grams").notNull(),
  bodyFatPercent: real("body_fat_percent"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertBodyMeasurementSchema = createInsertSchema(bodyMeasurements).omit({ id: true, createdAt: true });
export type BodyMeasurement = typeof bodyMeasurements.$inferSelect;
export type InsertBodyMeasurement = z.infer<typeof insertBodyMeasurementSchema>;

// ─── Progress Photos ──────────────────────────────────────────────────────────
export const progressPhotos = pgTable("progress_photos", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id),
  date: date("date").notNull(),
  imageData: text("image_data").notNull(), // base64 data URL
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertProgressPhotoSchema = createInsertSchema(progressPhotos).omit({ id: true, createdAt: true });
export type ProgressPhoto = typeof progressPhotos.$inferSelect;
export type InsertProgressPhoto = z.infer<typeof insertProgressPhotoSchema>;

// ─── Food Items (cached database) ────────────────────────────────────────────
export const foodItems = pgTable("food_items", {
  id: serial("id").primaryKey(),
  barcode: text("barcode").unique(),
  name: text("name").notNull(),
  brand: text("brand"),
  servingSizeG: real("serving_size_g").notNull(),
  servingUnit: text("serving_unit").default("g"),
  calories: real("calories").notNull(),
  proteinG: real("protein_g").notNull().default(0),
  carbsG: real("carbs_g").notNull().default(0),
  fatG: real("fat_g").notNull().default(0),
  fiberG: real("fiber_g"),
  sodiumMg: real("sodium_mg"),
  sugarG: real("sugar_g"),
  saturatedFatG: real("saturated_fat_g"),
  transFatG: real("trans_fat_g"),
  cholesterolMg: real("cholesterol_mg"),
  potassiumMg: real("potassium_mg"),
  calciumMg: real("calcium_mg"),
  ironMg: real("iron_mg"),
  vitaminDMcg: real("vitamin_d_mcg"),
  vitaminCMg: real("vitamin_c_mg"),
  source: text("source").default("custom"), // openfoodfacts | custom | scanned
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertFoodItemSchema = createInsertSchema(foodItems).omit({ id: true, createdAt: true });
export type FoodItem = typeof foodItems.$inferSelect;
export type InsertFoodItem = z.infer<typeof insertFoodItemSchema>;

// ─── Food Log ─────────────────────────────────────────────────────────────────
export const foodLog = pgTable("food_log", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id),
  date: date("date").notNull(),
  mealType: text("meal_type").notNull(), // breakfast | lunch | dinner | snack
  foodItemId: integer("food_item_id").references(() => foodItems.id),
  foodName: text("food_name").notNull(), // denormalized for display
  servings: real("servings").notNull().default(1),
  caloriesActual: real("calories_actual").notNull(),
  proteinActual: real("protein_actual").notNull().default(0),
  carbsActual: real("carbs_actual").notNull().default(0),
  fatActual: real("fat_actual").notNull().default(0),
  fiberActual: real("fiber_actual"),
  notes: text("notes"),
  loggedAt: timestamp("logged_at").defaultNow(),
  mealGroupId: integer("meal_group_id"),    // set when logged from a saved meal; groups entries together
  mealGroupName: text("meal_group_name"),   // denormalized saved-meal name for display
});

export const insertFoodLogSchema = createInsertSchema(foodLog)
  .omit({ id: true })
  .extend({ loggedAt: z.coerce.date().optional() }); // allow ISO-string override from client
export type FoodLogEntry = typeof foodLog.$inferSelect;
export type InsertFoodLogEntry = z.infer<typeof insertFoodLogSchema>;

// ─── Nutrition Targets ────────────────────────────────────────────────────────
export const nutritionTargets = pgTable("nutrition_targets", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id),
  effectiveDate: date("effective_date").notNull(),
  calories: real("calories").notNull(),
  proteinG: real("protein_g").notNull(),
  carbsG: real("carbs_g").notNull(),
  fatG: real("fat_g").notNull(),
  waterMl: real("water_ml").notNull().default(2500),
  source: text("source").notNull().default("auto_calc"),
  reason: text("reason"),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertNutritionTargetSchema = createInsertSchema(nutritionTargets).omit({ id: true });
export type NutritionTarget = typeof nutritionTargets.$inferSelect;
export type InsertNutritionTarget = z.infer<typeof insertNutritionTargetSchema>;

// ─── Water Log ────────────────────────────────────────────────────────────────
export const waterLog = pgTable("water_log", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id),
  date: date("date").notNull(),
  amountMl: real("amount_ml").notNull(),
  loggedAt: timestamp("logged_at").defaultNow(),
});

export const insertWaterLogSchema = createInsertSchema(waterLog)
  .omit({ id: true })
  .extend({ loggedAt: z.coerce.date().optional() });
export type WaterLogEntry = typeof waterLog.$inferSelect;
export type InsertWaterLogEntry = z.infer<typeof insertWaterLogSchema>;

// ─── Supplement Log ───────────────────────────────────────────────────────────
export const supplementLog = pgTable("supplement_log", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id),
  date: date("date").notNull(),
  supplement: text("supplement").notNull(), // creatine | protein | pre_workout | vitamin | other
  amountG: real("amount_g"),
  notes: text("notes"),
  loggedAt: timestamp("logged_at").defaultNow(),
});

export const insertSupplementLogSchema = createInsertSchema(supplementLog)
  .omit({ id: true })
  .extend({ loggedAt: z.coerce.date().optional() });
export type SupplementLogEntry = typeof supplementLog.$inferSelect;
export type InsertSupplementLogEntry = z.infer<typeof insertSupplementLogSchema>;

// ─── Exercise Library ─────────────────────────────────────────────────────────
export const exercises = pgTable("exercises", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  primaryMuscle: text("primary_muscle").notNull(),
  secondaryMuscles: jsonb("secondary_muscles").$type<string[]>().default([]),
  category: text("category").notNull(), // compound | isolation | cardio | bodyweight
  equipment: text("equipment"), // barbell | dumbbell | machine | cable | bodyweight | smith_machine | none
  isCustom: boolean("is_custom").default(false),
  userId: integer("user_id"), // null = global, set = user-specific
  gifUrl: text("gif_url"),    // cached from exercise GIF source
  instructions: jsonb("instructions").$type<string[]>(), // cached step-by-step instructions
});

export const insertExerciseSchema = createInsertSchema(exercises).omit({ id: true });
export type Exercise = typeof exercises.$inferSelect;
export type InsertExercise = z.infer<typeof insertExerciseSchema>;

// ─── Workout Templates ────────────────────────────────────────────────────────
export const workoutTemplates = pgTable("workout_templates", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id),
  name: text("name").notNull(),
  description: text("description"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertWorkoutTemplateSchema = createInsertSchema(workoutTemplates).omit({ id: true, createdAt: true });
export type WorkoutTemplate = typeof workoutTemplates.$inferSelect;
export type InsertWorkoutTemplate = z.infer<typeof insertWorkoutTemplateSchema>;

// ─── Template Exercises ───────────────────────────────────────────────────────
export const templateExercises = pgTable("template_exercises", {
  id: serial("id").primaryKey(),
  templateId: integer("template_id").notNull().references(() => workoutTemplates.id, { onDelete: "cascade" }),
  exerciseId: integer("exercise_id").notNull().references(() => exercises.id),
  orderIndex: integer("order_index").notNull(),
  targetSets: integer("target_sets").notNull().default(3),
  targetReps: text("target_reps").default("8-12"), // can be range like "8-12"
  targetWeightGrams: real("target_weight_grams"),
});

export const insertTemplateExerciseSchema = createInsertSchema(templateExercises).omit({ id: true });
export type TemplateExercise = typeof templateExercises.$inferSelect;
export type InsertTemplateExercise = z.infer<typeof insertTemplateExerciseSchema>;

// ─── Workouts (sessions) ──────────────────────────────────────────────────────
export const workouts = pgTable("workouts", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id),
  date: date("date").notNull(),
  templateId: integer("template_id").references(() => workoutTemplates.id),
  name: text("name").notNull(),
  notes: text("notes"),
  durationMinutes: integer("duration_minutes"),
  startedAt: timestamp("started_at"),
  completedAt: timestamp("completed_at"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertWorkoutSchema = createInsertSchema(workouts).omit({ id: true, createdAt: true });
export type Workout = typeof workouts.$inferSelect;
export type InsertWorkout = z.infer<typeof insertWorkoutSchema>;

// ─── Heart Rate Log ───────────────────────────────────────────────────────────
export const heartRateLog = pgTable("heart_rate_log", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id),
  /** Client-side epoch ms when the reading was taken */
  ts: timestamp("ts").notNull(),
  bpm: integer("bpm").notNull(),
});

export const insertHeartRateLogSchema = createInsertSchema(heartRateLog).omit({ id: true });
export type HeartRateLogEntry = typeof heartRateLog.$inferSelect;
export type InsertHeartRateLogEntry = z.infer<typeof insertHeartRateLogSchema>;

// ─── Saved Meals ──────────────────────────────────────────────────────────────
// A "meal" is a named collection of food items the user eats together regularly
// (e.g. "My usual breakfast", "Chicken & rice prep"). One tap logs all items.
export const savedMeals = pgTable("saved_meals", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id),
  name: text("name").notNull(),
  description: text("description"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertSavedMealSchema = createInsertSchema(savedMeals).omit({ id: true, createdAt: true });
export type SavedMeal = typeof savedMeals.$inferSelect;
export type InsertSavedMeal = z.infer<typeof insertSavedMealSchema>;

// Individual ingredients inside a saved meal
export const mealIngredients = pgTable("meal_ingredients", {
  id: serial("id").primaryKey(),
  mealId: integer("meal_id").notNull().references(() => savedMeals.id, { onDelete: "cascade" }),
  foodItemId: integer("food_item_id").references(() => foodItems.id),
  foodName: text("food_name").notNull(),   // denormalised for display without join
  servings: real("servings").notNull().default(1),
  caloriesActual: real("calories_actual").notNull(),
  proteinActual: real("protein_actual").notNull().default(0),
  carbsActual: real("carbs_actual").notNull().default(0),
  fatActual: real("fat_actual").notNull().default(0),
});

export const insertMealIngredientSchema = createInsertSchema(mealIngredients).omit({ id: true });
export type MealIngredient = typeof mealIngredients.$inferSelect;
export type InsertMealIngredient = z.infer<typeof insertMealIngredientSchema>;

// ─── Friendships ──────────────────────────────────────────────────────────────
export const friendships = pgTable("friendships", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id),
  friendId: integer("friend_id").notNull().references(() => users.id),
  status: text("status").notNull().default("pending"), // pending | accepted | blocked
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertFriendshipSchema = createInsertSchema(friendships).omit({ id: true, createdAt: true });
export type Friendship = typeof friendships.$inferSelect;
export type InsertFriendship = z.infer<typeof insertFriendshipSchema>;
// A row now means "userId follows friendId": pending until friendId approves, then accepted.

// ─── Profile + cover photos ───────────────────────────────────────────────────
export const userPhotos = pgTable("user_photos", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id),
  kind: text("kind").notNull(), // "avatar" | "cover"
  data: text("data").notNull(), // data: URL (resized JPEG)
}, (t) => ({
  userKindIdx: uniqueIndex("user_photos_user_kind_idx").on(t.userId, t.kind),
}));

// ─── Direct messages ──────────────────────────────────────────────────────────
export const messages = pgTable("messages", {
  id: serial("id").primaryKey(),
  senderId: integer("sender_id").notNull().references(() => users.id),
  recipientId: integer("recipient_id").notNull().references(() => users.id),
  body: text("body").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  readAt: timestamp("read_at"),
}, (t) => ({
  pairIdx: index("messages_pair_idx").on(t.senderId, t.recipientId, t.createdAt),
}));

export const insertMessageSchema = createInsertSchema(messages).omit({ id: true, createdAt: true, readAt: true });
export type Message = typeof messages.$inferSelect;
export type InsertMessage = z.infer<typeof insertMessageSchema>;

// ─── Workout Sets ─────────────────────────────────────────────────────────────
export const workoutSets = pgTable("workout_sets", {
  id: serial("id").primaryKey(),
  workoutId: integer("workout_id").notNull().references(() => workouts.id, { onDelete: "cascade" }),
  exerciseId: integer("exercise_id").notNull().references(() => exercises.id),
  setNumber: integer("set_number").notNull(),
  reps: integer("reps").notNull(),
  weightGrams: real("weight_grams").notNull().default(0),
  rpe: real("rpe"), // rate of perceived exertion 1-10
  isWarmup: boolean("is_warmup").default(false),
  completedAt: timestamp("completed_at").defaultNow(),
});

export const insertWorkoutSetSchema = createInsertSchema(workoutSets).omit({ id: true });
export type WorkoutSet = typeof workoutSets.$inferSelect;
export type InsertWorkoutSet = z.infer<typeof insertWorkoutSetSchema>;

// ─── AI Coach Plans ───────────────────────────────────────────────────────────
export const aiCoachPlans = pgTable("ai_coach_plans", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id),
  planJson: jsonb("plan_json").notNull().$type<any>(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export const insertAiCoachPlanSchema = createInsertSchema(aiCoachPlans).omit({ id: true, createdAt: true });
export type AiCoachPlan = typeof aiCoachPlans.$inferSelect;

// ─── Active Routine (applied AI weekly plan) ──────────────────────────────────
// A rotating sequence of plan days. `currentIndex` points at the day that's
// "next up" — it advances only when that day is completed (training days) or
// when a calendar day passes (rest/active_recovery days). Missed training days
// simply stay "next up" until completed, shifting the rest of the week with them.
export interface RoutineDay {
  dayLabel: string; // original weekday label from the plan, e.g. "Monday"
  type: "strength" | "cardio" | "rest" | "active_recovery";
  focus: string;
  templateId: number | null; // set for training/cardio days with a generated template
  exercises: { name: string; sets: number; reps: string; weightNote?: string }[];
}

export const activeRoutines = pgTable("active_routines", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id),
  days: jsonb("days").notNull().$type<RoutineDay[]>(),
  currentIndex: integer("current_index").notNull().default(0),
  lastCheckedDate: date("last_checked_date").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export const insertActiveRoutineSchema = createInsertSchema(activeRoutines).omit({ id: true, createdAt: true });
export type ActiveRoutine = typeof activeRoutines.$inferSelect;
export type InsertActiveRoutine = z.infer<typeof insertActiveRoutineSchema>;

// ─── Badges (earned achievements) ──────────────────────────────────────────────
// `badgeId` matches a key in the static catalog (shared/badges.ts) — the catalog
// itself isn't stored in the DB since it never varies per-user, only which ones
// a user has earned and when.
export const userBadges = pgTable("user_badges", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id),
  badgeId: text("badge_id").notNull(),
  earnedAt: timestamp("earned_at").defaultNow().notNull(),
});
export const insertUserBadgeSchema = createInsertSchema(userBadges).omit({ id: true, earnedAt: true });
export type UserBadge = typeof userBadges.$inferSelect;
export type InsertUserBadge = z.infer<typeof insertUserBadgeSchema>;

// ─── Tasks (the Schedule page's to-do list) ──────────────────────────────────
// The server creates this table on first use (storage.ensureTasksTable), so it
// matches what drizzle would generate here.
export const tasks = pgTable("tasks", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id),
  date: date("date").notNull(),
  title: text("title").notNull(),
  time: text("time"), // optional "HH:MM" (24-hour)
  done: boolean("done").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => ({
  userDateIdx: index("tasks_user_date_idx").on(t.userId, t.date),
}));
export type Task = typeof tasks.$inferSelect;

// ─── Daily activity (steps, sleep, distance, active calories) ────────────────
// One row per user per day. Each metric remembers where it came from
// ("manual" or "apple_health"). The row dated 2000-01-01 holds the user's step
// and sleep goals. Created by the server on first use (storage.ensureActivityTables).
export const dailyActivity = pgTable("daily_activity", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id),
  date: date("date").notNull(),
  steps: integer("steps"),
  stepsSource: text("steps_source"),
  sleepMinutes: integer("sleep_minutes"),
  sleepSource: text("sleep_source"),
  distanceM: real("distance_m"),
  distanceSource: text("distance_source"),
  activeKcal: integer("active_kcal"),
  activeKcalSource: text("active_kcal_source"),
  // Only used on the goals row (date 2000-01-01): workouts-per-week goal, null = follow the routine
  workoutGoal: integer("workout_goal"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => ({
  userDateIdx: uniqueIndex("daily_activity_user_date_idx").on(t.userId, t.date),
}));
export type DailyActivity = typeof dailyActivity.$inferSelect;

// Runs/walks the user logs: several a day, each with an optional time.
// A day's distance is their sum (or Apple Health's total when that's bigger).
export const distanceEntries = pgTable("distance_entries", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id),
  date: date("date").notNull(),
  meters: real("meters").notNull(),
  durationSec: integer("duration_sec"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => ({
  userDateIdx: index("distance_entries_user_date_idx").on(t.userId, t.date),
}));
export type DistanceEntry = typeof distanceEntries.$inferSelect;

// Private token a user's Apple Shortcut sends with each sync (only the hash is stored).
export const healthImportTokens = pgTable("health_import_tokens", {
  userId: integer("user_id").primaryKey().references(() => users.id),
  tokenHash: text("token_hash").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  lastUsedAt: timestamp("last_used_at"),
}, (t) => ({
  hashIdx: uniqueIndex("health_import_tokens_hash_idx").on(t.tokenHash),
}));
