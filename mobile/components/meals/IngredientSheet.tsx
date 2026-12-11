/** Change one ingredient: its weight, or swap it for a real product you scan, search or have in your pantry. */
import { useState } from "react";
import { View, Text, Pressable } from "react-native";
import { Package, Trash2 } from "lucide-react-native";
import { C } from "@/lib/theme";
import { BigButton, Field, SectionLabel, Sheet } from "@/components/meals/bits";
import { ProductPicker } from "@/components/meals/ProductPicker";
import { ingredientFromProduct, productLabel, rescaleIngredient, type Ingredient, type Product } from "@shared/meals";

export function IngredientSheet({ ingredient, onSave, onRemove, onClose }: {
  ingredient: Ingredient; onSave: (i: Ingredient) => void; onRemove?: () => void; onClose: () => void;
}) {
  const [ing, setIng] = useState(ingredient);
  const [grams, setGrams] = useState(String(ingredient.grams || ""));
  const [picking, setPicking] = useState(false);
  const [product, setProduct] = useState<Product | null>(null); // known per-100 g only right after picking
  const g = Math.max(1, Math.round(Number(grams) || 0));

  const apply = (nextGrams: number) => {
    setGrams(String(nextGrams));
    setIng(product ? ingredientFromProduct(product, nextGrams) : rescaleIngredient(ingredient, nextGrams));
  };
  const chose = (p: Product) => {
    const start = ingredient.grams || p.servingG || 100;
    setProduct(p); setPicking(false); setGrams(String(Math.round(start)));
    setIng(ingredientFromProduct(p, start));
  };

  return (
    <Sheet open onClose={onClose} title="Ingredient">
      <View style={{ backgroundColor: C.card, borderRadius: 14, padding: 14, gap: 4 }}>
        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text }}>{ing.text}</Text>
        <Text style={{ fontFamily: "Sora", fontSize: 12.5, color: C.muted }}>
          {Math.round(ing.calories)} kcal · {Math.round(ing.proteinG)}g protein · {Math.round(ing.carbsG)}g carbs · {Math.round(ing.fatG)}g fat
        </Text>
        <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted }}>
          {ing.source === "product" ? "From the product's label" : ing.source === "usda" ? "From USDA FoodData Central" : "An estimate"}
        </Text>
      </View>

      <SectionLabel>Amount (grams)</SectionLabel>
      <Field value={grams} onChangeText={t => { const d = t.replace(/[^0-9]/g, ""); setGrams(d); if (d) apply(Math.max(1, Number(d))); }} keyboardType="number-pad" maxLength={5} placeholder="100" />
      {product?.servingG || ingredient.product ? (
        <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted }}>
          {product?.servingG ? `One serving on the label is ${product.servingG} g.` : ""}
        </Text>
      ) : null}

      <BigButton Icon={Package} outline label={ing.source === "product" ? "Choose a different product" : "Use a specific product"} onPress={() => setPicking(true)} />
      <BigButton label="Save" onPress={() => onSave({ ...ing, grams: g })} disabled={!grams} />
      {onRemove ? (
        <Pressable onPress={onRemove} style={{ flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", paddingVertical: 8 }}>
          <Trash2 size={16} color={C.danger} /><Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.danger }}>Remove ingredient</Text>
        </Pressable>
      ) : null}
      {picking ? <ProductPicker open onClose={() => setPicking(false)} onPick={chose} /> : null}
    </Sheet>
  );
}

/** A new ingredient from a product: pick it, then set the weight. */
export function AddProductIngredient({ onAdd, onClose }: { onAdd: (i: Ingredient) => void; onClose: () => void }) {
  const [ing, setIng] = useState<Ingredient | null>(null);
  if (ing) return <IngredientSheet ingredient={ing} onSave={onAdd} onRemove={undefined} onClose={onClose} />;
  return <ProductPicker open onClose={onClose} title="Add a product" onPick={p => setIng(ingredientFromProduct(p, p.servingG || 100))} />;
}
