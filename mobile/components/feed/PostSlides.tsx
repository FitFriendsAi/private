/** What a post shows, one slide at a time: its photos, then any stats cards. */
import { View, Text, Image } from "react-native";
import { Dumbbell, Timer, Layers, TrendingUp, Trophy, Users } from "lucide-react-native";
import { photoUri } from "@/components/social";
import { BadgeEmblem, BADGE_GOLD } from "@/components/badges/BadgeEmblem";
import type { BadgeTier } from "@shared/badges";
import { weekLabel, type BadgesPostData, type ChallengePostData, type FeedPost, type RecapPostData, type WorkoutPostData } from "@shared/posts";

export type Slide =
  | { type: "photo"; url: string }
  | { type: "text" }
  | { type: "workout" }
  | { type: "prs" }
  | { type: "exercises" }
  | { type: "badge"; index: number }
  | { type: "challenge" }
  | { type: "recap" };

export function slidesFor(p: FeedPost): Slide[] {
  const out: Slide[] = p.photos.map(ph => ({ type: "photo" as const, url: ph.url }));
  if (p.kind === "workout") {
    const d = p.data as WorkoutPostData;
    out.push({ type: "workout" });
    if (d.prs.length) out.push({ type: "prs" });
    if (d.exercises.length) out.push({ type: "exercises" });
  } else if (p.kind === "badges") {
    (p.data as BadgesPostData).badges.forEach((_, index) => out.push({ type: "badge", index }));
  } else if (p.kind === "challenge") {
    out.push({ type: "challenge" });
  } else if (p.kind === "recap") {
    out.push({ type: "recap" });
  } else if (!out.length) {
    out.push({ type: "text" });
  }
  return out;
}

const WHITE = "#FFFFFF";
const DIM = "rgba(255,255,255,0.6)";
const FAINT = "rgba(255,255,255,0.12)";
const fmtLb = (n: number) => `${Math.round(n * 10) / 10}`.replace(/\.0$/, "");

function Label({ children }: { children: string }) {
  return <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, letterSpacing: 1.2, color: DIM, textAlign: "center" }}>{children}</Text>;
}

function Stat({ icon: Icon, value, label }: { icon: any; value: string; label: string }) {
  return (
    <View style={{ flex: 1, alignItems: "center", gap: 6, paddingVertical: 14, borderRadius: 18, backgroundColor: FAINT }}>
      <Icon size={18} color={DIM} />
      <Text style={{ fontFamily: "Sora-Bold", fontSize: 22, color: WHITE }}>{value}</Text>
      <Text style={{ fontFamily: "Sora", fontSize: 11, color: DIM }}>{label}</Text>
    </View>
  );
}

/** One slide, filling its box. Stats slides are laid out for a dark background. */
export function SlideView({ slide, post, compact }: { slide: Slide; post: FeedPost; compact?: boolean }) {
  const pad = compact ? 18 : 28;
  switch (slide.type) {
    case "photo":
      return <Image source={{ uri: photoUri(slide.url)! }} resizeMode={compact ? "cover" : "contain"} style={{ flex: 1, width: "100%", backgroundColor: "#000" }} />;

    case "text":
      return (
        <View style={{ flex: 1, justifyContent: "center", padding: pad + 8 }}>
          <Text style={{ fontFamily: "Sora-Bold", fontSize: compact ? 20 : 28, lineHeight: compact ? 28 : 38, color: WHITE, letterSpacing: -0.4 }} numberOfLines={compact ? 6 : 14}>
            {post.body}
          </Text>
        </View>
      );

    case "workout": {
      const d = post.data as WorkoutPostData;
      return (
        <View style={{ flex: 1, justifyContent: "center", padding: pad, gap: compact ? 14 : 22 }}>
          <Label>WORKOUT COMPLETE</Label>
          <Text style={{ fontFamily: "Sora-Bold", fontSize: compact ? 26 : 36, color: WHITE, textAlign: "center", letterSpacing: -0.6 }} numberOfLines={2}>{d.name}</Text>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <Stat icon={Timer} value={d.durationMinutes ? `${d.durationMinutes}` : "—"} label="minutes" />
            <Stat icon={Layers} value={`${d.sets}`} label={d.sets === 1 ? "set" : "sets"} />
            <Stat icon={Dumbbell} value={d.volumeLbs >= 10_000 ? `${Math.round(d.volumeLbs / 1000)}K` : d.volumeLbs.toLocaleString("en-US")} label="lb lifted" />
          </View>
          {d.prs.length > 0 && (
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 }}>
              <TrendingUp size={16} color={BADGE_GOLD} />
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: BADGE_GOLD }}>{d.prs.length} new {d.prs.length === 1 ? "best" : "bests"}</Text>
            </View>
          )}
        </View>
      );
    }

    case "prs": {
      const d = post.data as WorkoutPostData;
      return (
        <View style={{ flex: 1, justifyContent: "center", padding: pad, gap: 16 }}>
          <Label>NEW BESTS</Label>
          {d.prs.slice(0, compact ? 3 : 6).map(pr => (
            <View key={pr.name} style={{ borderRadius: 18, backgroundColor: FAINT, padding: 16, gap: 4 }}>
              <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: DIM }} numberOfLines={1}>{pr.name}</Text>
              <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8 }}>
                <Text style={{ fontFamily: "Sora-Bold", fontSize: 28, color: WHITE }}>{fmtLb(pr.lbs)} lb</Text>
                <Text style={{ fontFamily: "Sora-Medium", fontSize: 14, color: DIM }}>× {pr.reps}</Text>
              </View>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: BADGE_GOLD }}>Up from {fmtLb(pr.previousLbs)} lb</Text>
            </View>
          ))}
        </View>
      );
    }

    case "exercises": {
      const d = post.data as WorkoutPostData;
      return (
        <View style={{ flex: 1, justifyContent: "center", padding: pad, gap: 10 }}>
          <Label>EXERCISES</Label>
          {d.exercises.slice(0, compact ? 5 : 10).map(e => (
            <View key={e.name} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: FAINT }}>
              <Text style={{ flex: 1, fontFamily: "Sora-SemiBold", fontSize: 15, color: WHITE }} numberOfLines={1}>{e.name}</Text>
              <Text style={{ fontFamily: "Sora", fontSize: 13, color: DIM }}>{e.sets} × </Text>
              <Text style={{ fontFamily: "Sora-Bold", fontSize: 14, color: WHITE }}>{e.bestLbs > 0 ? `${fmtLb(e.bestLbs)} lb × ${e.bestReps}` : `${e.bestReps} reps`}</Text>
            </View>
          ))}
        </View>
      );
    }

    case "badge": {
      const b = (post.data as BadgesPostData).badges[slide.index];
      if (!b) return null;
      return (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: pad, gap: 16 }}>
          <Label>{(post.data as BadgesPostData).badges.length > 1 ? `NEW BADGE ${slide.index + 1} OF ${(post.data as BadgesPostData).badges.length}` : "NEW BADGE"}</Label>
          <BadgeEmblem id={b.id} tier={b.tier as BadgeTier} earned color={WHITE} faint={DIM} size={compact ? 110 : 170} />
          <Text style={{ fontFamily: "Sora-Bold", fontSize: compact ? 22 : 30, color: WHITE, textAlign: "center" }}>{b.label}</Text>
          <Text style={{ fontFamily: "Sora", fontSize: 14, color: DIM, textAlign: "center", lineHeight: 20 }}>{b.description}</Text>
        </View>
      );
    }

    case "recap":
      return <RecapCard d={post.data as RecapPostData} compact={compact} pad={pad} />;

    case "challenge": {
      const d = post.data as ChallengePostData;
      const team = d.result === "team";
      return (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: pad, gap: 14 }}>
          <View style={{ width: compact ? 72 : 96, height: compact ? 72 : 96, borderRadius: 48, backgroundColor: BADGE_GOLD, alignItems: "center", justifyContent: "center" }}>
            {team ? <Users size={compact ? 32 : 44} color="#000" /> : <Trophy size={compact ? 32 : 44} color="#000" />}
          </View>
          <Label>{team ? "TEAM GOAL REACHED" : d.format === "duos" ? "1ST PLACE PAIR" : "1ST PLACE"}</Label>
          <Text style={{ fontFamily: "Sora-Bold", fontSize: compact ? 24 : 32, color: WHITE, textAlign: "center", letterSpacing: -0.5 }} numberOfLines={2}>{d.name}</Text>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 16, color: WHITE }}>{d.total}</Text>
          <Text style={{ fontFamily: "Sora", fontSize: 13, color: DIM, textAlign: "center" }}>
            {d.metric} · {d.members} {d.members === 1 ? "person" : "people"}{d.partner ? ` · with ${d.partner}` : ""}
          </Text>
        </View>
      );
    }
  }
}

/** A week in numbers. Also used on the recap screen and story cards. */
export function RecapCard({ d, compact, pad = 24 }: { d: RecapPostData; compact?: boolean; pad?: number }) {
  const big = compact ? 26 : 34;
  const Stat = ({ value, label }: { value: string; label: string }) => (
    <View style={{ width: "50%", paddingVertical: compact ? 8 : 12, alignItems: "center", gap: 2 }}>
      <Text style={{ fontFamily: "Sora-Bold", fontSize: big, color: WHITE, letterSpacing: -0.5 }}>{value}</Text>
      <Text style={{ fontFamily: "Sora", fontSize: 12, color: DIM }}>{label}</Text>
    </View>
  );
  return (
    <View style={{ flex: 1, justifyContent: "center", padding: pad, gap: compact ? 8 : 14 }}>
      <Label>{`WEEK OF ${weekLabel(d.start, d.end).toUpperCase()}`}</Label>
      <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
        <Stat value={`${d.workouts}`} label={d.workouts === 1 ? "workout" : "workouts"} />
        <Stat value={d.volumeLbs >= 10000 ? `${Math.round(d.volumeLbs / 1000)}k` : d.volumeLbs.toLocaleString()} label="lb lifted" />
        <Stat value={`${d.newBests.length}`} label={d.newBests.length === 1 ? "new best" : "new bests"} />
        <Stat value={`${d.streakWeeks}`} label="week streak" />
        {d.steps > 0 && <Stat value={d.steps >= 10000 ? `${Math.round(d.steps / 1000)}k` : d.steps.toLocaleString()} label="steps" />}
        {d.foodDays > 0 && <Stat value={`${d.proteinDays}/${d.foodDays}`} label="days hit protein" />}
      </View>
      {!compact && d.newBests.slice(0, 3).map(b => (
        <View key={b.name} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8, paddingRight: 36, borderTopWidth: 1, borderTopColor: FAINT }}>
          <Text style={{ flex: 1, fontFamily: "Sora-SemiBold", fontSize: 14, color: WHITE }} numberOfLines={1}>{b.name}</Text>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: BADGE_GOLD }}>{b.previousLbs} → {b.e1rmLbs} lb</Text>
        </View>
      ))}
    </View>
  );
}
