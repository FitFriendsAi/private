/** Small building blocks shared by the exercise and superset views. */
import { View, Text, Pressable, TextInput } from "react-native";
import { Check, Plus, Minus, Trophy, ArrowRight } from "lucide-react-native";
import { C, inkA } from "@/lib/theme";
import type { FieldSource } from "./model";

export function CheckCircle({ done, onPress, onLongPress, size = 30 }: {
  done: boolean; onPress: () => void; onLongPress?: () => void; size?: number;
}) {
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityLabel={done ? "Mark set not done" : "Mark set done"}
      hitSlop={8}
      style={({ pressed }) => ({
        width: size, height: size, borderRadius: size / 2,
        backgroundColor: done ? C.text : "transparent",
        borderWidth: 1.5, borderColor: done ? C.text : C.faint,
        alignItems: "center", justifyContent: "center", opacity: pressed ? 0.6 : 1,
      })}
    >
      {done ? <Check size={size / 2} color={C.bg} strokeWidth={3} /> : null}
    </Pressable>
  );
}

export function NumberField({ value, source, onChange, boxed, width, decimal, label }: {
  value: string; source: FieldSource; onChange: (v: string) => void;
  boxed: boolean; width: number; decimal?: boolean; label: string;
}) {
  return (
    <TextInput
      value={value}
      onChangeText={onChange}
      keyboardType={decimal ? "decimal-pad" : "number-pad"}
      placeholder="0"
      placeholderTextColor={inkA(0.2)}
      accessibilityLabel={label}
      selectTextOnFocus
      style={{
        width, paddingVertical: boxed ? 9 : 4, paddingHorizontal: 2, borderRadius: 10,
        backgroundColor: boxed ? C.bg : "transparent",
        borderWidth: 1, borderColor: boxed ? C.line : "transparent",
        textAlign: "center", fontFamily: "Sora-Bold", fontSize: 17,
        color: source === "prev" ? inkA(0.4) : C.text,
      }}
    />
  );
}

export function RecordBanner({ title, detail }: { title: string; detail: string }) {
  return (
    <View style={{
      flexDirection: "row", alignItems: "center", gap: 12,
      backgroundColor: C.card, borderRadius: 20, padding: 12, marginBottom: 8,
      borderWidth: 1, borderColor: C.text,
    }}>
      <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: C.text, alignItems: "center", justifyContent: "center" }}>
        <Trophy size={20} color={C.bg} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text }}>{title}</Text>
        <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, marginTop: 2 }} numberOfLines={1}>{detail}</Text>
      </View>
    </View>
  );
}

export function IconButton({ Icon, label, onPress, disabled }: {
  Icon: any; label: string; onPress: () => void; disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityLabel={label}
      style={({ pressed }) => ({ padding: 6, opacity: disabled ? 0.25 : pressed ? 0.6 : 1 })}
    >
      <Icon size={17} color={C.muted} />
    </Pressable>
  );
}

/** "+ Add set" with a smaller "remove the last one" beside it. */
export function AddRemove({ noun, onAdd, onRemove, canRemove }: {
  noun: string; onAdd: () => void; onRemove: () => void; canRemove: boolean;
}) {
  return (
    <View style={{ flexDirection: "row", gap: 8, marginTop: 2 }}>
      <Pressable
        onPress={onAdd}
        style={({ pressed }) => ({
          flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7,
          borderWidth: 1, borderColor: C.line, borderRadius: 18, paddingVertical: 12, opacity: pressed ? 0.6 : 1,
        })}
      >
        <Plus size={15} color={C.text} />
        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text }}>Add {noun}</Text>
      </Pressable>
      <Pressable
        onPress={onRemove}
        disabled={!canRemove}
        accessibilityLabel={`Remove last ${noun}`}
        style={({ pressed }) => ({
          width: 48, alignItems: "center", justifyContent: "center",
          borderWidth: 1, borderColor: C.line, borderRadius: 18, opacity: !canRemove ? 0.3 : pressed ? 0.6 : 1,
        })}
      >
        <Minus size={15} color={C.text} />
      </Pressable>
    </View>
  );
}

export function NextButton({ name, onPress }: { name: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
        backgroundColor: C.text, borderRadius: 18, paddingVertical: 14, paddingHorizontal: 16,
        marginTop: 8, opacity: pressed ? 0.8 : 1,
      })}
    >
      <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.bg, flexShrink: 1 }} numberOfLines={1}>
        Next: {name}
      </Text>
      <ArrowRight size={16} color={C.bg} />
    </Pressable>
  );
}
