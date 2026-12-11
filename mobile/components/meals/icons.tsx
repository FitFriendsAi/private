/** Simple outline icons for the meal screens (diets, goals, pantry aisles), instead of emoji. */
import {
  Apple, Ban, Beef, CalendarDays, Carrot, Container, Drumstick, Droplets, Dumbbell, Egg, Fish, Flame, Heart, Milk,
  PiggyBank, Recycle, Salad, ShoppingCart, Snowflake, Sparkles, Sprout, Timer, Wheat, WheatOff,
} from "lucide-react-native";
import { C } from "@/lib/theme";

const ICONS: Record<string, any> = {
  // diets
  none: Ban, vegetarian: Carrot, vegan: Sprout, pescatarian: Fish, low_carb: WheatOff, paleo: Egg, keto: Beef, mediterranean: Salad,
  // goals
  healthy: Heart, plan: CalendarDays, quick: Timer, budget: PiggyBank, muscle: Dumbbell, lean: Flame, waste: Recycle,
  // pantry aisles
  produce: Apple, protein: Drumstick, dairy: Milk, grains: Wheat, canned: Container, spices: Droplets, frozen: Snowflake, other: ShoppingCart,
  // extras
  sparkles: Sparkles,
};

export function MealIcon({ name, size = 18, color = C.text }: { name: string; size?: number; color?: string }) {
  const Icon = ICONS[name] ?? ShoppingCart;
  return <Icon size={size} color={color} strokeWidth={1.5} />;
}
