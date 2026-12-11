/**
 * Options for the AI routine generator: equipment the user has, muscles to
 * focus on, session length and days per week. Shared so the app's pickers and
 * the server's validation/prompt use the same list.
 */

export interface EquipmentItem { id: string; label: string }
export interface EquipmentGroup { id: string; label: string; items: EquipmentItem[] }

export const EQUIPMENT_GROUPS: EquipmentGroup[] = [
  { id: "free", label: "Free weights", items: [
    { id: "dumbbells", label: "Dumbbells" },
    { id: "barbell", label: "Barbell & plates" },
    { id: "ez_bar", label: "EZ curl bar" },
    { id: "trap_bar", label: "Trap / hex bar" },
    { id: "kettlebells", label: "Kettlebells" },
  ] },
  { id: "benches", label: "Benches, bars & racks", items: [
    { id: "flat_bench", label: "Flat bench" },
    { id: "adjustable_bench", label: "Adjustable bench" },
    { id: "squat_rack", label: "Squat / power rack" },
    { id: "bench_press_rack", label: "Bench press station" },
    { id: "smith_machine", label: "Smith machine" },
    { id: "pullup_bar", label: "Pull-up bar" },
    { id: "dip_station", label: "Dip station" },
    { id: "preacher_bench", label: "Preacher curl bench" },
    { id: "hyperextension", label: "Back extension bench" },
    { id: "landmine", label: "Landmine" },
  ] },
  { id: "cables", label: "Cables", items: [
    { id: "cable_crossover", label: "Cable crossover" },
    { id: "lat_pulldown", label: "Lat pulldown" },
    { id: "cable_row", label: "Seated cable row" },
    { id: "cable_station", label: "Adjustable cable station" },
  ] },
  { id: "upper_machines", label: "Chest, shoulder & back machines", items: [
    { id: "chest_press_machine", label: "Chest press machine" },
    { id: "incline_press_machine", label: "Incline chest press machine" },
    { id: "pec_deck", label: "Pec deck / fly machine" },
    { id: "shoulder_press_machine", label: "Shoulder press machine" },
    { id: "lateral_raise_machine", label: "Lateral raise machine" },
    { id: "reverse_fly_machine", label: "Rear delt / reverse fly machine" },
    { id: "row_machine", label: "Seated row machine" },
    { id: "t_bar_row", label: "T-bar row" },
    { id: "assisted_pullup", label: "Assisted pull-up / dip machine" },
  ] },
  { id: "arm_machines", label: "Arm & core machines", items: [
    { id: "bicep_curl_machine", label: "Bicep curl machine" },
    { id: "tricep_machine", label: "Tricep extension machine" },
    { id: "ab_crunch_machine", label: "Ab crunch machine" },
    { id: "captains_chair", label: "Captain's chair (knee raise)" },
  ] },
  { id: "leg_machines", label: "Leg machines", items: [
    { id: "leg_press", label: "Leg press" },
    { id: "hack_squat", label: "Hack squat" },
    { id: "leg_extension", label: "Leg extension" },
    { id: "lying_leg_curl", label: "Lying leg curl" },
    { id: "seated_leg_curl", label: "Seated leg curl" },
    { id: "hip_thrust_machine", label: "Hip thrust machine" },
    { id: "glute_kickback", label: "Glute kickback machine" },
    { id: "hip_abductor", label: "Hip abductor" },
    { id: "hip_adductor", label: "Hip adductor" },
    { id: "standing_calf", label: "Standing calf raise" },
    { id: "seated_calf", label: "Seated calf raise" },
  ] },
  { id: "cardio", label: "Cardio", items: [
    { id: "treadmill", label: "Treadmill" },
    { id: "bike", label: "Stationary bike" },
    { id: "rower", label: "Rowing machine" },
    { id: "elliptical", label: "Elliptical" },
    { id: "stair_climber", label: "Stair climber" },
    { id: "air_bike", label: "Air / assault bike" },
    { id: "jump_rope", label: "Jump rope" },
  ] },
  { id: "accessories", label: "Accessories", items: [
    { id: "bands", label: "Resistance bands" },
    { id: "medicine_ball", label: "Medicine ball" },
    { id: "suspension", label: "Suspension trainer (TRX)" },
    { id: "plyo_box", label: "Plyo box" },
    { id: "ab_wheel", label: "Ab wheel" },
    { id: "battle_ropes", label: "Battle ropes" },
    { id: "sled", label: "Sled" },
  ] },
];

export const ALL_EQUIPMENT: EquipmentItem[] = EQUIPMENT_GROUPS.flatMap(g => g.items);
export const EQUIPMENT_LABEL: Record<string, string> = Object.fromEntries(ALL_EQUIPMENT.map(i => [i.id, i.label]));

export const EQUIPMENT_PRESETS: { id: string; label: string; items: string[] }[] = [
  { id: "commercial", label: "Commercial gym", items: ALL_EQUIPMENT.map(i => i.id) },
  { id: "small", label: "Small gym", items: [
    "dumbbells", "barbell", "ez_bar", "kettlebells", "flat_bench", "adjustable_bench", "squat_rack", "pullup_bar",
    "dip_station", "cable_station", "lat_pulldown", "cable_row", "leg_press", "leg_extension", "lying_leg_curl",
    "treadmill", "bike", "rower", "bands", "ab_wheel",
  ] },
  { id: "home", label: "Home gym", items: ["dumbbells", "adjustable_bench", "pullup_bar", "kettlebells", "bands", "jump_rope", "ab_wheel"] },
  { id: "bodyweight", label: "Bodyweight", items: [] },
];

export const FOCUS_MUSCLES = [
  "Chest", "Back", "Shoulders", "Biceps", "Triceps", "Forearms", "Abs & core",
  "Glutes", "Quads", "Hamstrings", "Calves", "Traps", "Lower back",
] as const;

export const SESSION_LENGTHS: { id: string; label: string; min: number; max: number }[] = [
  { id: "20-30", label: "20–30 min", min: 20, max: 30 },
  { id: "30-45", label: "30–45 min", min: 30, max: 45 },
  { id: "45-60", label: "45–60 min", min: 45, max: 60 },
  { id: "60-75", label: "60–75 min", min: 60, max: 75 },
  { id: "75-90", label: "75–90 min", min: 75, max: 90 },
];

/** Roughly how many exercises fit in a session (about 9 minutes each, incl. rest). */
export function exerciseRange(minMinutes: number, maxMinutes: number): [number, number] {
  return [Math.max(2, Math.round(minMinutes / 10)), Math.max(3, Math.round(maxMinutes / 9))];
}

/** Which days of a Mon–Sun week are training days for N days a week (rest days spread out). */
export const WEEK_PATTERNS: Record<number, boolean[]> = {
  1: [true, false, false, false, false, false, false],
  2: [true, false, false, true, false, false, false],
  3: [true, false, true, false, true, false, false],
  4: [true, true, false, true, true, false, false],
  5: [true, true, true, false, true, true, false],
  6: [true, true, true, true, true, true, false],
  7: [true, true, true, true, true, true, true],
};
export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
