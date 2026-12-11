/** Building blocks for the challenge screens. */
import { View, Text, Pressable } from "react-native";
import { useRouter } from "expo-router";
import { ChevronRight, Users, Zap } from "lucide-react-native";
import { C, inkA, paperA } from "@/lib/theme";
import { PersonAvatar } from "@/components/social";
import type { Face } from "@/lib/challenges";
import {
  FORMAT_LABELS, TIERS, fmtValue, metricLabel, metricUnit, ordinal, timeLabel, tiersReached,
  type ChallengeMember, type ChallengeMetric, type ChallengeSummary, type Standing, type Units,
} from "@shared/challenges";
import { todayStr } from "@/lib/utils";

export function Pill({ label, strong }: { label: string; strong?: boolean }) {
  return (
    <View style={{ backgroundColor: strong ? C.text : inkA(0.06), borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 }}>
      <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: strong ? C.bg : C.text2 }}>{label}</Text>
    </View>
  );
}

/** Overlapping avatars, with "+N" when there are more. */
export function Faces({ faces, total, size = 26 }: { faces: Face[]; total?: number; size?: number }) {
  const shown = faces.slice(0, 6);
  const extra = (total ?? faces.length) - shown.length;
  return (
    <View style={{ flexDirection: "row", alignItems: "center" }}>
      {shown.map((f, i) => (
        <View key={f.id} style={{ marginLeft: i ? -size * 0.3 : 0, borderRadius: size, borderWidth: 2, borderColor: C.bg }}>
          <PersonAvatar person={f} size={size} />
        </View>
      ))}
      {extra > 0 && <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: C.muted, marginLeft: 6 }}>+{extra}</Text>}
    </View>
  );
}

/** One avatar for a person, two overlapping for a pair. */
export function StandingAvatar({ s, members, size = 40 }: { s: Standing; members: ChallengeMember[]; size?: number }) {
  const people = s.memberIds.map(id => members.find(m => m.id === id)).filter(Boolean) as ChallengeMember[];
  if (people.length < 2) return people[0] ? <PersonAvatar person={people[0]} size={size} /> : <EmptyAvatar size={size} />;
  const small = Math.round(size * 0.78);
  return (
    <View style={{ width: small * 1.6, height: size, justifyContent: "center" }}>
      <View style={{ position: "absolute", left: 0 }}><PersonAvatar person={people[0]} size={small} /></View>
      <View style={{ position: "absolute", left: small * 0.6, borderRadius: small, borderWidth: 2, borderColor: C.bg }}>
        <PersonAvatar person={people[1]} size={small} />
      </View>
    </View>
  );
}

function EmptyAvatar({ size }: { size: number }) {
  return <View style={{ width: size, height: size, borderRadius: size / 2, borderWidth: 1.5, borderStyle: "dashed", borderColor: C.faint }} />;
}

/**
 * Top three, stepping up from left to right: third on the left, the leader
 * on the right on the tallest block.
 */
export function Podium({ rows, members, metric, units }: { rows: Standing[]; members: ChallengeMember[]; metric: ChallengeMetric; units: Units }) {
  const top = rows.slice(0, 3).reverse();
  const HEIGHTS = [124, 94, 70]; // by place: 1st, 2nd, 3rd
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8, paddingHorizontal: 4 }}>
      {top.map((s) => {
        const place = rows.indexOf(s); // 0 = leader
        const lead = place === 0;
        return (
          <View key={s.key} style={{ flex: 1, alignItems: "center" }}>
            <StandingAvatar s={s} members={members} size={lead ? 52 : 44} />
            <Text numberOfLines={1} style={{ fontFamily: lead ? "Sora-Bold" : "Sora-SemiBold", fontSize: 12, color: C.text, marginTop: 6, marginBottom: 8, maxWidth: "100%" }}>
              {s.isMine ? (s.memberIds.length > 1 ? "Your pair" : "You") : s.memberIds.length > 1 ? s.name : s.name.split(" ")[0]}
            </Text>
            <View style={{
              width: "100%", height: HEIGHTS[place], borderTopLeftRadius: 16, borderTopRightRadius: 16,
              backgroundColor: lead ? C.text : C.card, borderWidth: lead ? 0 : 1, borderBottomWidth: 0, borderColor: C.line,
              alignItems: "center", justifyContent: "center", paddingHorizontal: 4,
            }}>
              <Text style={{ fontFamily: "Sora-Bold", fontSize: lead ? 34 : 28, color: lead ? C.bg : C.text, lineHeight: lead ? 38 : 32 }}>{s.rank}</Text>
              <Text numberOfLines={1} style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: lead ? paperA(0.75) : C.text2 }}>
                {fmtValue(metric, s.total, units, true)} {metricUnit(metric, units, s.total)}
              </Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

/** Bronze → Diamond medals, filled up to `reached`. */
export function TierStrip({ value, target, metric, units, compact }: { value: number; target: number; metric: ChallengeMetric; units: Units; compact?: boolean }) {
  const reached = tiersReached(value, target);
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
      {TIERS.map((t, i) => {
        const on = i < reached;
        const next = i === reached;
        const size = compact ? 18 : 34;
        return (
          <View key={t.name} style={{ flex: compact ? 0 : 1, alignItems: "center", marginRight: compact ? 4 : 0 }}>
            <View style={{
              width: size, height: size, borderRadius: size / 2, alignItems: "center", justifyContent: "center",
              backgroundColor: on ? t.color : "transparent", borderWidth: on ? 0 : 1.5, borderColor: next ? t.color : C.line,
              borderStyle: on || next ? "solid" : "dashed",
            }}>
              {!compact && <Text style={{ fontFamily: "Sora-Bold", fontSize: 11, color: on ? "#fff" : next ? t.color : C.faint }}>{t.name[0]}</Text>}
            </View>
            {!compact && (
              <>
                <Text style={{ fontFamily: on || next ? "Sora-SemiBold" : "Sora", fontSize: 10, color: on || next ? C.text : C.muted, marginTop: 4 }}>{t.name}</Text>
                <Text style={{ fontFamily: "Sora", fontSize: 9, color: C.muted }}>{fmtValue(metric, target * t.at, units, true)}</Text>
              </>
            )}
          </View>
        );
      })}
    </View>
  );
}

export function ProgressBar({ value, target, height = 8 }: { value: number; target: number; height?: number }) {
  const f = target > 0 ? Math.min(1, value / target) : 0;
  return (
    <View style={{ height, borderRadius: height, backgroundColor: inkA(0.08), overflow: "hidden" }}>
      <View style={{ width: `${f * 100}%`, height: "100%", borderRadius: height, backgroundColor: C.text }} />
    </View>
  );
}

/** A challenge in the list on the Friends tab. */
export function ChallengeCard({ s, units }: { s: ChallengeSummary; units: Units }) {
  const router = useRouter();
  const c = s.challenge;
  const m = c.metrics[0];
  const today = todayStr();
  const team = c.format === "team";
  const target = team ? m.goal?.target ?? 0 : 0;
  const headline = s.status === "upcoming" ? "Not started yet"
    : team ? `${Math.min(100, Math.round(((s.teamTotal ?? 0) / Math.max(target, 1)) * 100))}% of the team goal`
    : s.myRank ? (s.myRank === 1 ? (s.status === "ended" ? "You won!" : "1st place") : `${ordinal(s.myRank)} of ${s.entries}`) : "—";
  return (
    <Pressable onPress={() => router.push(`/challenge/${c.id}` as any)}
      style={({ pressed }) => ({ backgroundColor: C.card, borderRadius: 20, borderWidth: 1, borderColor: C.line, padding: 16, gap: 12, opacity: pressed ? 0.85 : 1 })}>
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 10 }}>
        <View style={{ flex: 1, gap: 6 }}>
          <Text style={{ fontFamily: "Sora-Bold", fontSize: 17, color: C.text }} numberOfLines={1}>{c.name}</Text>
          <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
            <Pill label={FORMAT_LABELS[c.format]} />
            <Pill label={timeLabel(c, today)} strong={s.status === "active"} />
          </View>
        </View>
        <ChevronRight size={18} color={C.muted} style={{ marginTop: 2 }} />
      </View>

      <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between" }}>
        <View>
          <Text style={{ fontFamily: "Sora-Bold", fontSize: 22, color: C.text, letterSpacing: -0.4 }}>{headline}</Text>
          <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, marginTop: 2 }}>
            {team
              ? `${fmtValue(m, s.teamTotal ?? 0, units)} / ${fmtValue(m, target, units)} ${metricUnit(m, units)}${m.kind === "reps" ? ` · ${m.exerciseName ?? "reps"}` : ""}`
              : `${fmtValue(m, s.myTotal, units)} ${metricUnit(m, units, s.myTotal)}${m.kind === "reps" ? ` · ${m.exerciseName ?? "reps"}` : ""}`}
          </Text>
        </View>
        <Faces faces={s.faces} total={s.memberCount} />
      </View>
      {team && <ProgressBar value={s.teamTotal ?? 0} target={target} />}

      {s.passedBy.length > 0 && s.status === "active" && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: C.text, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9 }}>
          <Zap size={14} color={C.bg} />
          <Text style={{ flex: 1, fontFamily: "Sora-SemiBold", fontSize: 12, color: C.bg }} numberOfLines={1}>
            {s.passedBy.join(", ")} passed you
          </Text>
        </View>
      )}
      {s.needsPartner && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Users size={14} color={C.muted} />
          <Text style={{ fontFamily: "Sora-Medium", fontSize: 12, color: C.muted }}>Waiting for a partner. Share the code.</Text>
        </View>
      )}
    </Pressable>
  );
}

export function Segmented<T extends string>({ options, value, onChange, labels }: { options: readonly T[]; value: T; onChange: (v: T) => void; labels?: Partial<Record<T, string>> }) {
  return (
    <View style={{ flexDirection: "row", backgroundColor: inkA(0.06), borderRadius: 14, padding: 4 }}>
      {options.map(o => (
        <Pressable key={o} onPress={() => onChange(o)}
          style={{ flex: 1, paddingVertical: 9, borderRadius: 11, alignItems: "center", backgroundColor: value === o ? C.text : "transparent" }}>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: value === o ? C.bg : C.text2 }}>{labels?.[o] ?? o}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress}
      style={({ pressed }) => ({
        paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999, borderWidth: 1,
        borderColor: on ? C.text : C.line, backgroundColor: on ? C.text : "transparent", opacity: pressed ? 0.7 : 1,
      })}>
      <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: on ? C.bg : C.text }}>{label}</Text>
    </Pressable>
  );
}
