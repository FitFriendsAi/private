/** The open view for linked exercises, worked through round by round. */
import { useState } from "react";
import { View, Text, Pressable } from "react-native";
import { Check, ChevronUp, ChevronDown, Repeat, X, Unlink } from "lucide-react-native";
import { C } from "@/lib/theme";
import { exerciseStats, groupName, type ActiveEx, type Session, type SetActions } from "./model";
import { NumberField, RecordBanner, IconButton, AddRemove, NextButton } from "./parts";

interface Props {
  items: ActiveEx[];
  letter: string;
  histories: Record<number, Session[]>;
  restLabel: string;
  actions: SetActions;
  onRoundDone: (round: number, done: boolean) => void;
  onAddRound: () => void;
  onRemoveRound: () => void;
  onMove: { up?: () => void; down?: () => void };
  onUnlink: () => void;
  onReplace: (uid: string) => void;
  onRemove: (uid: string) => void;
  next?: { name: string; go: () => void };
}

export function SupersetView({
  items, letter, histories, restLabel, actions, onRoundDone, onAddRound, onRemoveRound,
  onMove, onUnlink, onReplace, onRemove, next,
}: Props) {
  const [openRound, setOpenRound] = useState<number | null>(null);

  const rounds = Math.max(...items.map(a => a.sets.length));
  const isDone = (r: number) => items.every(a => !a.sets[r] || a.sets[r].done);
  const all = Array.from({ length: rounds }, (_, r) => r);
  const doneRounds = all.filter(isDone).length;
  const current = all.find(r => !isDone(r));
  const shown = openRound !== null && openRound < rounds ? openRound : current;

  return (
    <View style={{ marginBottom: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", marginTop: 6 }}>
        <View style={{ borderWidth: 1, borderColor: C.text, borderRadius: 8, paddingHorizontal: 9, paddingVertical: 4 }}>
          <Text style={{ fontFamily: "Sora-Bold", fontSize: 10, color: C.text, letterSpacing: 1 }}>
            {groupName(items.length).toUpperCase()}
          </Text>
        </View>
        <View style={{ flex: 1 }} />
        <IconButton Icon={ChevronUp} label="Move up" onPress={() => onMove.up?.()} disabled={!onMove.up} />
        <IconButton Icon={ChevronDown} label="Move down" onPress={() => onMove.down?.()} disabled={!onMove.down} />
        <IconButton Icon={Unlink} label="Unlink exercises" onPress={onUnlink} />
      </View>

      <Text style={{ fontFamily: "Sora-Bold", fontSize: 20, color: C.text, marginTop: 8, letterSpacing: -0.3 }}>
        {items.length} exercises · {doneRounds} of {rounds} rounds
      </Text>
      <View style={{ flexDirection: "row", gap: 4, marginTop: 10, marginBottom: 12 }}>
        {all.map(r => (
          <View key={r} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: isDone(r) ? C.text : C.line }} />
        ))}
      </View>

      {/* Which exercise is A1, A2… */}
      <View style={{ backgroundColor: C.card, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 6, marginBottom: 8 }}>
        {items.map((a, i) => (
          <View key={a.uid} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 4 }}>
            <Text style={{ width: 22, fontFamily: "Sora-Bold", fontSize: 12, color: C.muted }}>{letter}{i + 1}</Text>
            <Text style={{ flex: 1, minWidth: 0, fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text }}>
              {a.exercise.name}
            </Text>
            <IconButton Icon={Repeat} label={`Replace ${a.exercise.name}`} onPress={() => onReplace(a.uid)} />
            <IconButton Icon={X} label={`Remove ${a.exercise.name}`} onPress={() => onRemove(a.uid)} />
          </View>
        ))}
      </View>

      {items.map(a => {
        const { prIndex } = exerciseStats(histories[a.exercise.id], a.sets);
        return prIndex === null ? null : (
          <RecordBanner
            key={a.uid}
            title="New personal record"
            detail={`${a.exercise.name} · ${a.sets[prIndex].weight} lb × ${a.sets[prIndex].reps}`}
          />
        );
      })}

      {all.map(r => {
        const done = isDone(r);
        if (r !== shown) {
          const summary = items
            .filter(a => a.sets[r])
            .map(a => `${a.sets[r].weight || "0"}×${a.sets[r].reps || "0"}`)
            .join("  ·  ");
          return (
            <Pressable
              key={r}
              onPress={() => setOpenRound(r)}
              style={({ pressed }) => ({
                flexDirection: "row", alignItems: "center", gap: 10,
                backgroundColor: C.card, borderRadius: 18, padding: 14, marginBottom: 6,
                opacity: pressed ? 0.7 : done ? 1 : 0.5,
              })}
            >
              <View style={{
                width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center",
                backgroundColor: done ? C.text : "transparent", borderWidth: 1.5, borderColor: done ? C.text : C.faint,
              }}>
                {done ? <Check size={13} color={C.bg} strokeWidth={3} /> : null}
              </View>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text }}>Round {r + 1}</Text>
              <Text style={{ flex: 1, textAlign: "right", fontFamily: "Sora", fontSize: 12, color: C.muted }} numberOfLines={1}>
                {summary}
              </Text>
            </Pressable>
          );
        }
        return (
          <View key={r} style={{ backgroundColor: C.card, borderRadius: 20, padding: 14, marginBottom: 6, borderWidth: 1.5, borderColor: C.text }}>
            <Text style={{ fontFamily: "Sora-Bold", fontSize: 10, color: C.muted, letterSpacing: 1, marginBottom: 6 }}>
              ROUND {r + 1}{done ? " · DONE" : r === current ? " · NOW" : ""}
            </Text>
            {items.map((a, i) => {
              const s = a.sets[r];
              if (!s) return null;
              return (
                <View key={a.uid} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 5 }}>
                  <Text style={{ width: 22, fontFamily: "Sora-Bold", fontSize: 12, color: C.muted }}>{letter}{i + 1}</Text>
                  <Text style={{ flex: 1, minWidth: 0, fontFamily: "Sora-Medium", fontSize: 12, color: C.text }} numberOfLines={2}>
                    {a.exercise.name}
                  </Text>
                  <NumberField
                    value={s.weight} source={s.done ? "user" : s.weightSource} boxed width={64} decimal
                    label={`${a.exercise.name} weight`} onChange={v => actions.update(a.uid, r, "weight", v)}
                  />
                  <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted }}>×</Text>
                  <NumberField
                    value={s.reps} source={s.done ? "user" : s.repsSource} boxed width={46}
                    label={`${a.exercise.name} reps`} onChange={v => actions.update(a.uid, r, "reps", v)}
                  />
                </View>
              );
            })}
            <Pressable
              onPress={() => { onRoundDone(r, !done); setOpenRound(null); }}
              style={({ pressed }) => ({
                flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 10,
                borderRadius: 16, paddingVertical: 14, opacity: pressed ? 0.8 : 1,
                backgroundColor: done ? "transparent" : C.text, borderWidth: 1, borderColor: done ? C.line : C.text,
              })}
            >
              {!done && <Check size={16} color={C.bg} strokeWidth={3} />}
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: done ? C.text : C.bg }}>
                {done ? `Undo round ${r + 1}` : `Round ${r + 1} done`}
              </Text>
            </Pressable>
            {!done && (
              <Text style={{ fontFamily: "Sora", fontSize: 11, color: C.muted, textAlign: "center", marginTop: 8 }}>
                Rest {restLabel} after the round
              </Text>
            )}
          </View>
        );
      })}

      <AddRemove noun="round" onAdd={onAddRound} onRemove={onRemoveRound} canRemove={rounds > 1} />
      {next && doneRounds === rounds && <NextButton name={next.name} onPress={next.go} />}
    </View>
  );
}
