/** The open view for a single exercise: record banner, stats, then one row per set. */
import { View, Text, Pressable } from "react-native";
import { ChevronUp, ChevronDown, Repeat, X, Lightbulb, TrendingUp } from "lucide-react-native";
import { C, inkA } from "@/lib/theme";
import { gramsToLbs } from "@/lib/utils";
import { exerciseStats, type ActiveEx, type Session, type SetActions } from "./model";
import { CheckCircle, NumberField, RecordBanner, IconButton, AddRemove, BlockNumber } from "./parts";

interface Props {
  number: number;
  current: boolean;   // the exercise you're on: highlight its next set
  item: ActiveEx;
  history?: Session[];
  suggestion?: { weightGrams: number; note: string };
  onDismissSuggestion: () => void;
  actions: SetActions;
  onAddSet: () => void;
  onRemoveLastSet: () => void;
  onMove?: { up?: () => void; down?: () => void };
  onReplace: () => void;
  onRemove: () => void;
}

function Stat({ label, value, unit, sub, children, first }: {
  label: string; value: string; unit?: string; sub?: string; children?: React.ReactNode; first?: boolean;
}) {
  return (
    <View style={{ flex: 1, minWidth: 0, paddingHorizontal: 10, borderLeftWidth: first ? 0 : 1, borderLeftColor: C.line }}>
      <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 9, color: C.muted, letterSpacing: 0.8 }} numberOfLines={1}>{label}</Text>
      <Text style={{ fontFamily: "Sora-Bold", fontSize: 21, color: C.text, marginTop: 6 }} numberOfLines={1}>
        {value}
        {unit ? <Text style={{ fontFamily: "Sora", fontSize: 11, color: C.muted }}> {unit}</Text> : null}
      </Text>
      {sub ? <Text style={{ fontFamily: "Sora", fontSize: 11, color: C.muted }} numberOfLines={1}>{sub}</Text> : null}
      {children}
    </View>
  );
}

export function ExerciseView({
  number, current, item, history, suggestion, onDismissSuggestion, actions, onAddSet, onRemoveLastSet,
  onMove, onReplace, onRemove,
}: Props) {
  const { uid, exercise, sets } = item;
  const stats = exerciseStats(history, sets);
  const done = sets.filter(s => s.done).length;
  const activeIndex = current ? sets.findIndex(s => !s.done) : -1;
  const record = stats.prIndex !== null ? sets[stats.prIndex] : null;

  return (
    <View style={{ marginBottom: 8 }}>
      {/* Title and exercise actions */}
      <View style={{ flexDirection: "row", alignItems: "flex-start", marginTop: 6, marginBottom: 12 }}>
        <View style={{ flex: 1, minWidth: 0, marginRight: 8 }}>
          <BlockNumber n={number} />
          <Text style={{ fontFamily: "Sora-Bold", fontSize: 24, color: C.text, letterSpacing: -0.5 }}>{exercise.name}</Text>
          {exercise.primaryMuscle ? (
            <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, textTransform: "capitalize", marginTop: 2 }}>
              {exercise.primaryMuscle}
            </Text>
          ) : null}
        </View>
        <View style={{ flexDirection: "row", marginTop: 2 }}>
          {onMove && (
            <>
              <IconButton Icon={ChevronUp} label="Move up" onPress={() => onMove.up?.()} disabled={!onMove.up} />
              <IconButton Icon={ChevronDown} label="Move down" onPress={() => onMove.down?.()} disabled={!onMove.down} />
            </>
          )}
          <IconButton Icon={Repeat} label="Replace exercise" onPress={onReplace} />
          <IconButton Icon={X} label="Remove exercise" onPress={onRemove} />
        </View>
      </View>

      {record && (
        <RecordBanner title="New personal record" detail={`${record.weight} lb × ${record.reps}`} />
      )}

      <View style={{ flexDirection: "row", backgroundColor: C.card, borderRadius: 20, paddingVertical: 14, paddingHorizontal: 4, marginBottom: 8 }}>
        <Stat first label="SETS" value={`${done}`} unit={`/ ${sets.length}`}>
          <View style={{ flexDirection: "row", gap: 3, marginTop: 6 }}>
            {sets.map((s, i) => (
              <View key={i} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: s.done ? C.text : C.line }} />
            ))}
          </View>
        </Stat>
        <Stat
          label="LAST TIME"
          value={stats.lastTop ? String(stats.lastTop.weight) : "—"}
          unit={stats.lastTop ? "lb" : undefined}
          sub={stats.lastTop ? `${stats.lastCount} × ${stats.lastTop.reps}` : "First time"}
        />
        <Stat
          label="BEST · 30 DAYS"
          value={stats.best30 ? String(stats.best30.weight) : "—"}
          unit={stats.best30 ? "lb" : undefined}
          sub={stats.best30 ? `× ${stats.best30.reps}` : undefined}
        />
      </View>

      {stats.gain !== null ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 4, marginBottom: 10 }}>
          <TrendingUp size={14} color={C.text} />
          <Text style={{ fontFamily: "Sora-Medium", fontSize: 12, color: C.text, flex: 1 }}>
            +{stats.gain} lb on your top set since last time
          </Text>
        </View>
      ) : suggestion ? (
        <Pressable
          onPress={onDismissSuggestion}
          accessibilityLabel="Dismiss suggestion"
          style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 4, marginBottom: 10 }}
        >
          <Lightbulb size={14} color={C.muted} />
          <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, flex: 1 }}>
            Suggested: {gramsToLbs(suggestion.weightGrams)} lb. {suggestion.note}
          </Text>
          <X size={12} color={C.muted} />
        </Pressable>
      ) : null}

      {/* One row per set. Long-press the circle to remove that set. */}
      {sets.map((s, si) => {
        const active = si === activeIndex;
        const prev = stats.last?.setsData[si];
        return (
          <View key={si} style={{
            backgroundColor: C.card, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 12, marginBottom: 6,
            borderWidth: 1.5, borderColor: active ? C.text : C.card, overflow: "hidden",
          }}>
            <Text pointerEvents="none" style={{
              position: "absolute", right: 8, top: 2,
              fontFamily: "Sora-Bold", fontSize: 46, color: inkA(0.07), letterSpacing: -2,
            }}>
              {String(si + 1).padStart(2, "0")}
            </Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <CheckCircle
                done={s.done}
                onPress={() => actions.toggle(uid, si)}
                onLongPress={() => actions.removeSet(uid, si)}
              />
              <NumberField
                value={s.weight} source={s.done ? "user" : s.weightSource} boxed={active} width={70} decimal
                label={`Set ${si + 1} weight`} onChange={v => actions.update(uid, si, "weight", v)}
              />
              <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted }}>lb ×</Text>
              <NumberField
                value={s.reps} source={s.done ? "user" : s.repsSource} boxed={active} width={50}
                label={`Set ${si + 1} reps`} onChange={v => actions.update(uid, si, "reps", v)}
              />
              <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted }}>reps</Text>
              {stats.prIndex === si && (
                <View style={{ backgroundColor: C.text, borderRadius: 8, paddingHorizontal: 7, paddingVertical: 3 }}>
                  <Text style={{ fontFamily: "Sora-Bold", fontSize: 9, color: C.bg }}>PR</Text>
                </View>
              )}
            </View>
            {active && prev ? (
              <Text style={{ fontFamily: "Sora", fontSize: 11, color: C.muted, marginTop: 8, marginLeft: 38 }}>
                Set {si + 1} last time: {gramsToLbs(prev.weightGrams)} lb × {prev.reps}
              </Text>
            ) : null}
          </View>
        );
      })}

      <AddRemove noun="set" onAdd={onAddSet} onRemove={onRemoveLastSet} canRemove={sets.length > 1} />
    </View>
  );
}
