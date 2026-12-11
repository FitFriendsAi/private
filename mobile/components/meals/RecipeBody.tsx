/** Ingredients, nutrition and method; shared by saved recipes and AI suggestions. */
import { View, Text, Pressable } from "react-native";
import { Check, Clock, Pencil, Users } from "lucide-react-native";
import { C } from "@/lib/theme";
import { MacroTiles, SectionLabel } from "@/components/meals/bits";
import { usePantry } from "@/lib/meals";
import { pantryHas, type Ingredient, type Macros } from "@shared/meals";

export function RecipeBody({ description, minutes, servings, macros, ingredients, steps, onEditIngredient }: {
  description?: string | null; minutes: number | null; servings: number; macros: Macros; ingredients: Ingredient[]; steps: string[];
  /** When given, each ingredient can be tapped to change it */
  onEditIngredient?: (index: number) => void;
}) {
  const { data: pantry } = usePantry();
  const have = (i: Ingredient) => !!pantry?.some(p => pantryHas(p.name, i.name));
  const haveCount = ingredients.filter(have).length;
  const usda = ingredients.filter(i => i.source === "usda").length;
  const products = ingredients.filter(i => i.source === "product").length;

  return (
    <View style={{ gap: 22 }}>
      {description ? <Text style={{ fontFamily: "Sora", fontSize: 15, color: C.text2, lineHeight: 22 }}>{description}</Text> : null}
      <View style={{ flexDirection: "row", gap: 18 }}>
        {minutes ? <Meta Icon={Clock} text={`${minutes} min`} /> : null}
        <Meta Icon={Users} text={`${servings} ${servings === 1 ? "serving" : "servings"}`} />
      </View>
      <MacroTiles m={macros} label="Per serving" />

      <View>
        <SectionLabel>Ingredients</SectionLabel>
        {pantry?.length ? (
          <Text style={{ fontFamily: "Sora", fontSize: 12.5, color: C.muted, marginBottom: 10 }}>You have {haveCount} of {ingredients.length} in your pantry</Text>
        ) : null}
        <View style={{ gap: 2 }}>
          {ingredients.map((i, n) => (
            <Pressable key={n} disabled={!onEditIngredient} onPress={() => onEditIngredient?.(n)} accessibilityLabel={onEditIngredient ? `Edit ${i.text}` : undefined}
              style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 9, borderBottomWidth: n < ingredients.length - 1 ? 1 : 0, borderBottomColor: C.line }}>
              <View style={{ width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: have(i) ? C.text : "transparent", borderWidth: have(i) ? 0 : 1.5, borderColor: C.line }}>
                {have(i) ? <Check size={13} color={C.bg} strokeWidth={3} /> : null}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: "Sora", fontSize: 14.5, color: C.text }}>{i.text}</Text>
                {i.source === "product" ? <Text style={{ fontFamily: "Sora", fontSize: 11.5, color: C.muted, marginTop: 1 }}>📦 Your product, from its label</Text> : null}
              </View>
              <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted }}>{Math.round(i.calories)} kcal</Text>
              {onEditIngredient ? <Pencil size={14} color={C.muted} /> : null}
            </Pressable>
          ))}
        </View>
        <Text style={{ fontFamily: "Sora", fontSize: 11.5, color: C.muted, marginTop: 10, lineHeight: 16 }}>
          {usda || products
            ? `Nutrition: ${[products ? `${products} from product labels` : "", usda ? `${usda} from USDA FoodData Central` : ""].filter(Boolean).join(", ")}${products + usda < ingredients.length ? "; the rest are estimates" : ""}.`
            : "Nutrition values are estimates."}
        </Text>
      </View>

      {steps.length ? (
        <View>
          <SectionLabel>Method</SectionLabel>
          <View style={{ gap: 14 }}>
            {steps.map((s, n) => (
              <View key={n} style={{ flexDirection: "row", gap: 12 }}>
                <Text style={{ fontFamily: "Sora-Bold", fontSize: 14, color: C.muted, width: 20 }}>{n + 1}</Text>
                <Text style={{ flex: 1, fontFamily: "Sora", fontSize: 14.5, color: C.text, lineHeight: 21 }}>{s}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}

const Meta = ({ Icon, text }: { Icon: any; text: string }) => (
  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
    <Icon size={15} color={C.muted} /><Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: C.text2 }}>{text}</Text>
  </View>
);
