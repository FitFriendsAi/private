/** One challenge: leaderboard (podium + list), day-by-day table, goals and team progress. */
import { useMemo, useState } from "react";
import { View, Text, Pressable, ScrollView, ActivityIndicator, Modal, RefreshControl } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, Share2, MoreHorizontal, Zap, X, LogOut, Trash2, Copy, CalendarClock, Info, Users, Hand, UserMinus } from "lucide-react-native";
import { apiRequest } from "@/lib/api";
import { C, inkA, paperA } from "@/lib/theme";
import { useUnits } from "@/lib/weather";
import { CHALLENGES_KEY, fmtShortDate, shareChallenge, useChallenge } from "@/lib/challenges";
import { Chip, Pill, Podium, ProgressBar, Segmented, StandingAvatar, TierStrip } from "@/components/challenges/parts";
import { PersonAvatar } from "@/components/social";
import { NudgeSheet } from "@/components/social/Nudge";
import {
  FORMAT_LABELS, challengeStatus, fmtValue, goalWindow, metricLabel, metricShort, metricUnit, standings, timeLabel, totalIn,
  type ChallengeDetail, type ChallengeMetric, type Units,
} from "@shared/challenges";

type View_ = "Leaderboard" | "Table" | "Goals" | "Team";

export default function ChallengeScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const units = useUnits();
  const params = useLocalSearchParams<{ id: string; created?: string }>();
  const id = Number(params.id);
  const { data: d, isLoading, isError, error, refetch, isRefetching } = useChallenge(id);
  const [metric, setMetric] = useState(0);
  const [view, setView] = useState<View_ | null>(null);
  const [menu, setMenu] = useState(false);
  const [confirm, setConfirm] = useState<"leave" | "delete" | "people" | null>(null);
  const [kick, setKick] = useState<{ id: number; name: string } | null>(null);
  const [nudge, setNudge] = useState<{ id: number; name: string } | null>(null);
  const [shareNote, setShareNote] = useState("");
  const [showCreated, setShowCreated] = useState(params.created === "1");
  const [passedDismissed, setPassedDismissed] = useState(false);

  const back = () => (router.canGoBack() ? router.back() : router.replace("/(tabs)/friends" as any));

  const leave = useMutation({
    mutationFn: () => apiRequest("POST", `/api/challenges/${id}/leave`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: [CHALLENGES_KEY] }); setMenu(false); back(); },
  });
  const removeMember = useMutation({
    mutationFn: (userId: number) => apiRequest("DELETE", `/api/challenges/${id}/members/${userId}`),
    onSuccess: () => { setKick(null); refetch(); qc.invalidateQueries({ queryKey: [CHALLENGES_KEY] }); },
  });
  const remove = useMutation({
    mutationFn: () => apiRequest("DELETE", `/api/challenges/${id}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: [CHALLENGES_KEY] }); setMenu(false); back(); },
  });

  const share = async () => {
    if (!d) return;
    const r = await shareChallenge(d.challenge);
    setShareNote(r === "copied" ? "Invite copied" : r === "failed" ? `Code: ${d.challenge.code}` : "");
    if (r !== "shared") setTimeout(() => setShareNote(""), 2500);
  };

  if (isLoading || !d) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
        <Header onBack={back} />
        {isError
          ? <Text style={{ fontFamily: "Sora-Medium", fontSize: 14, color: C.muted, textAlign: "center", marginTop: 60 }}>{(error as Error)?.message || "Couldn't load this challenge."}</Text>
          : <ActivityIndicator color={C.text} style={{ marginTop: 60 }} />}
      </SafeAreaView>
    );
  }

  const c = d.challenge;
  const m = c.metrics[Math.min(metric, c.metrics.length - 1)];
  const mi = c.metrics.indexOf(m);
  const status = challengeStatus(c, d.today);
  const team = c.format === "team";
  const views: View_[] = team ? ["Team", "Table"] : m.goal ? ["Leaderboard", "Table", "Goals"] : ["Leaderboard", "Table"];
  const current = view && views.includes(view) ? view : views[0];
  const isOwner = c.ownerId === d.me;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top"]}>
      <Header onBack={back} title={c.name} onShare={share} onMore={() => { setConfirm(null); setMenu(true); }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 48, gap: 16 }}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={C.text} />}>
        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
            <Pill label={FORMAT_LABELS[c.format]} />
            <Pill label={timeLabel(c, d.today)} strong={status === "active"} />
            <Pill label={`${fmtShortDate(c.startDate)} – ${fmtShortDate(c.endDate)}`} />
          </View>
          {c.description ? <Text style={{ fontFamily: "Sora", fontSize: 14, color: C.text2, lineHeight: 20 }}>{c.description}</Text> : null}
        </View>

        {showCreated && (
          <View style={{ backgroundColor: C.text, borderRadius: 20, padding: 18, gap: 12 }}>
            <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: paperA(0.6), letterSpacing: 0.8 }}>INVITE CODE</Text>
                <Text style={{ fontFamily: "Sora-Bold", fontSize: 34, color: C.bg, letterSpacing: 6, marginTop: 2 }}>{c.code}</Text>
              </View>
              <Pressable onPress={() => setShowCreated(false)} hitSlop={10}><X size={18} color={paperA(0.6)} /></Pressable>
            </View>
            <Text style={{ fontFamily: "Sora", fontSize: 13, color: paperA(0.75), lineHeight: 19 }}>
              Your challenge is ready. Send the code to friends so they can join from Friends → Challenges.
            </Text>
            <Pressable onPress={share} style={({ pressed }) => ({ backgroundColor: C.bg, borderRadius: 999, paddingVertical: 12, alignItems: "center", flexDirection: "row", justifyContent: "center", gap: 8, opacity: pressed ? 0.85 : 1 })}>
              <Share2 size={16} color={C.text} />
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text }}>Share invite</Text>
            </Pressable>
          </View>
        )}
        {shareNote ? <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text, textAlign: "center" }}>{shareNote}</Text> : null}

        {d.passedBy.length > 0 && !passedDismissed && status === "active" && (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: C.text, borderRadius: 16, padding: 14 }}>
            <Zap size={18} color={C.bg} />
            <Text style={{ flex: 1, fontFamily: "Sora-SemiBold", fontSize: 13, color: C.bg, lineHeight: 18 }}>
              {d.passedBy.join(", ")} {d.passedBy.length === 1 ? "just passed" : "passed"} you in {metricLabel(c.metrics[0]).toLowerCase()}. Time to take it back.
            </Text>
            <Pressable onPress={() => setPassedDismissed(true)} hitSlop={10}><X size={16} color={paperA(0.6)} /></Pressable>
          </View>
        )}

        {c.metrics.length > 1 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {c.metrics.map((x, i) => <Chip key={i} label={metricShort(x)} on={i === mi} onPress={() => setMetric(i)} />)}
          </ScrollView>
        )}

        {status === "upcoming" ? (
          <Upcoming d={d} />
        ) : (
          <>
            <Segmented options={views} value={current} onChange={setView} />
            {current === "Leaderboard" && <Leaderboard d={d} mi={mi} m={m} units={units} />}
            {current === "Table" && <Table d={d} mi={mi} m={m} units={units} />}
            {current === "Goals" && <Goals d={d} mi={mi} m={m} units={units} />}
            {current === "Team" && <Team d={d} mi={mi} m={m} units={units} />}
          </>
        )}

        <View style={{ flexDirection: "row", gap: 8, alignItems: "flex-start", paddingHorizontal: 4 }}>
          <Info size={13} color={C.muted} style={{ marginTop: 2 }} />
          <Text style={{ flex: 1, fontFamily: "Sora", fontSize: 11, color: C.muted, lineHeight: 16 }}>
            Scores update on their own from logged workouts, steps and runs, counting everything from {fmtShortDate(c.startDate)}, even before someone joined. Warm-up sets don't count.
          </Text>
        </View>
      </ScrollView>

      <Modal visible={menu} transparent animationType="fade" onRequestClose={() => setMenu(false)}>
        <Pressable onPress={() => setMenu(false)} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)" }} />
        <View style={{ backgroundColor: C.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 16, paddingBottom: 36, gap: 4 }}>
          {confirm === "people" ? (
            <View style={{ gap: 4 }}>
              <Text style={{ fontFamily: "Sora-Bold", fontSize: 18, color: C.text, padding: 4, paddingBottom: 8 }}>
                {kick ? `Remove ${kick.name.split(" ")[0]}?` : "People"}
              </Text>
              {kick ? (
                <View style={{ gap: 14, padding: 4 }}>
                  <Text style={{ fontFamily: "Sora", fontSize: 14, color: C.text2, lineHeight: 20 }}>
                    They'll drop off the leaderboard. They could rejoin with the code, so make a new challenge if you need to keep someone out.
                  </Text>
                  {removeMember.isError && <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: C.danger }}>{(removeMember.error as Error).message}</Text>}
                  <View style={{ flexDirection: "row", gap: 10 }}>
                    <Pressable onPress={() => setKick(null)} style={{ flex: 1, borderRadius: 999, borderWidth: 1, borderColor: C.line, paddingVertical: 13, alignItems: "center" }}>
                      <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text }}>Cancel</Text>
                    </Pressable>
                    <Pressable onPress={() => removeMember.mutate(kick.id)} disabled={removeMember.isPending}
                      style={{ flex: 1, borderRadius: 999, backgroundColor: C.danger, paddingVertical: 13, alignItems: "center" }}>
                      {removeMember.isPending ? <ActivityIndicator color="#fff" /> : <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: "#fff" }}>Remove</Text>}
                    </Pressable>
                  </View>
                </View>
              ) : (
                <ScrollView style={{ maxHeight: 420 }}>
                  {d.members.filter(p => p.id !== d.me).map(p => (
                    <View key={p.id} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8, paddingHorizontal: 4 }}>
                      <PersonAvatar person={p} size={38} />
                      <Text style={{ flex: 1, fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text }} numberOfLines={1}>{p.name}</Text>
                      <Pressable onPress={() => { setMenu(false); setConfirm(null); setNudge(p); }} accessibilityLabel={`Nudge ${p.name}`}
                        style={{ flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, borderWidth: 1, borderColor: C.line, paddingHorizontal: 12, paddingVertical: 7 }}>
                        <Hand size={14} color={C.text} />
                        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: C.text }}>Nudge</Text>
                      </Pressable>
                      {isOwner && (
                        <Pressable onPress={() => setKick(p)} hitSlop={6} accessibilityLabel={`Remove ${p.name}`} style={{ padding: 6 }}>
                          <UserMinus size={18} color={C.danger} />
                        </Pressable>
                      )}
                    </View>
                  ))}
                </ScrollView>
              )}
            </View>
          ) : confirm ? (
            <View style={{ gap: 14, padding: 4 }}>
              <Text style={{ fontFamily: "Sora-Bold", fontSize: 18, color: C.text }}>{confirm === "delete" ? "Delete this challenge?" : "Leave this challenge?"}</Text>
              <Text style={{ fontFamily: "Sora", fontSize: 14, color: C.text2, lineHeight: 20 }}>
                {confirm === "delete"
                  ? "It's removed for everyone in it. Their workouts and steps aren't touched."
                  : isOwner && d.members.length > 1
                    ? "You'll drop off the leaderboard, and the next person who joined takes over the challenge. You can rejoin with the code."
                    : d.members.length === 1 ? "You're the only one in it, so it'll be deleted." : "You'll drop off the leaderboard. You can rejoin with the code."}
              </Text>
              {(leave.isError || remove.isError) && <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: C.danger }}>{((leave.error || remove.error) as Error).message}</Text>}
              <View style={{ flexDirection: "row", gap: 10 }}>
                <Pressable onPress={() => setConfirm(null)} style={{ flex: 1, borderRadius: 999, borderWidth: 1, borderColor: C.line, paddingVertical: 13, alignItems: "center" }}>
                  <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text }}>Cancel</Text>
                </Pressable>
                <Pressable onPress={() => (confirm === "delete" ? remove.mutate() : leave.mutate())} disabled={leave.isPending || remove.isPending}
                  style={{ flex: 1, borderRadius: 999, backgroundColor: C.danger, paddingVertical: 13, alignItems: "center" }}>
                  {leave.isPending || remove.isPending ? <ActivityIndicator color="#fff" /> :
                    <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: "#fff" }}>{confirm === "delete" ? "Delete" : "Leave"}</Text>}
                </Pressable>
              </View>
            </View>
          ) : (
            <>
              <MenuRow icon={Copy} label={`Share code ${c.code}`} onPress={() => { setMenu(false); share(); }} />
              {d.members.length > 1 && <MenuRow icon={Users} label={isOwner ? "People · nudge or remove" : "People · nudge"} onPress={() => setConfirm("people")} />}
              <MenuRow icon={LogOut} label="Leave challenge" danger onPress={() => setConfirm("leave")} />
              {isOwner && <MenuRow icon={Trash2} label="Delete challenge" danger onPress={() => setConfirm("delete")} />}
            </>
          )}
        </View>
      </Modal>
      {nudge ? <NudgeSheet person={nudge} onClose={() => setNudge(null)} /> : null}
    </SafeAreaView>
  );
}

function Header({ onBack, title, onShare, onMore }: { onBack: () => void; title?: string; onShare?: () => void; onMore?: () => void }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 6, gap: 6 }}>
      <Pressable onPress={onBack} hitSlop={10} style={{ width: 40, height: 40, justifyContent: "center" }} accessibilityLabel="Back">
        <ChevronLeft size={26} color={C.text} />
      </Pressable>
      <Text style={{ flex: 1, fontFamily: "Sora-Bold", fontSize: 20, color: C.text }} numberOfLines={1}>{title ?? ""}</Text>
      {onShare && <IconButton icon={Share2} onPress={onShare} label="Share" />}
      {onMore && <IconButton icon={MoreHorizontal} onPress={onMore} label="More" />}
    </View>
  );
}

function IconButton({ icon: Icon, onPress, label }: { icon: any; onPress: () => void; label: string }) {
  return (
    <Pressable onPress={onPress} hitSlop={6} accessibilityLabel={label}
      style={({ pressed }) => ({ width: 38, height: 38, borderRadius: 19, backgroundColor: inkA(0.06), alignItems: "center", justifyContent: "center", opacity: pressed ? 0.6 : 1 })}>
      <Icon size={18} color={C.text} />
    </Pressable>
  );
}

function MenuRow({ icon: Icon, label, onPress, danger }: { icon: any; label: string; onPress: () => void; danger?: boolean }) {
  const color = danger ? C.danger : C.text;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 14, padding: 14, borderRadius: 14, backgroundColor: pressed ? inkA(0.05) : "transparent" })}>
      <Icon size={18} color={color} />
      <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color }}>{label}</Text>
    </Pressable>
  );
}

type Props = { d: ChallengeDetail; mi: number; m: ChallengeMetric; units: Units };

function Leaderboard({ d, mi, m, units }: Props) {
  const rows = useMemo(() => standings(d, mi), [d, mi]);
  const duos = d.challenge.format === "duos";
  const first = (id: number) => d.members.find(x => x.id === id)?.name.split(" ")[0] ?? "";
  return (
    <View style={{ gap: 14 }}>
      {rows.length >= 2 && <Podium rows={rows} members={d.members} metric={m} units={units} />}
      <View style={{ backgroundColor: C.card, borderRadius: 20, borderWidth: 1, borderColor: C.line, overflow: "hidden", marginTop: rows.length >= 2 ? -14 : 0 }}>
        {rows.map((s, i) => (
          <View key={s.key} style={{
            flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12,
            backgroundColor: s.isMine ? inkA(0.06) : "transparent", borderTopWidth: i ? 1 : 0, borderTopColor: C.line,
          }}>
            <Text style={{ width: 24, textAlign: "center", fontFamily: "Sora-Bold", fontSize: 15, color: s.rank <= 3 || s.isMine ? C.text : C.muted }}>{s.rank}</Text>
            <StandingAvatar s={s} members={d.members} size={38} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: s.isMine ? "Sora-Bold" : "Sora-Medium", fontSize: 15, color: C.text }} numberOfLines={1}>
                {s.name}{s.isMine && !duos ? " (you)" : ""}
              </Text>
              {duos && (
                <Text style={{ fontFamily: "Sora", fontSize: 11, color: C.muted, marginTop: 1 }} numberOfLines={1}>
                  {s.parts.length < 2
                    ? `${first(s.parts[0]?.userId)} · looking for a partner`
                    : s.parts.map(p => `${first(p.userId)} ${fmtValue(m, p.total, units, true)}`).join(" · ")}
                  {s.isMine ? " · your pair" : ""}
                </Text>
              )}
            </View>
            <View style={{ alignItems: "flex-end" }}>
              <Text style={{ fontFamily: "Sora-Bold", fontSize: 17, color: C.text }}>{fmtValue(m, s.total, units)}</Text>
              <Text style={{ fontFamily: "Sora", fontSize: 10, color: C.muted }}>{metricUnit(m, units, s.total)}</Text>
            </View>
          </View>
        ))}
      </View>
      {rows.length <= 1 && (
        <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: C.muted, textAlign: "center", paddingHorizontal: 20 }}>
          {duos ? "Share the code so another pair can take you on." : "Share the code so friends can join and compete."}
        </Text>
      )}
    </View>
  );
}

/** Every day, everyone, one table. Newest day on top. */
function Table({ d, mi, m, units }: Props) {
  const cols = useMemo(() => [...d.members]
    .map(x => ({ x, total: (d.values[mi]?.[x.id] ?? []).reduce((a, b) => a + b, 0) }))
    .sort((a, b) => b.total - a.total), [d, mi]);
  const days = [...d.days].reverse();
  const leader = cols[0]?.total > 0 ? cols[0].x.id : null;
  const W = 76, DATE_W = 92, ROW_H = 40;
  const fmtDay = (ymd: string) => new Date(`${ymd}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", weekday: "short" });
  return (
    <View style={{ backgroundColor: C.card, borderRadius: 20, borderWidth: 1, borderColor: C.line, overflow: "hidden", flexDirection: "row" }}>
      {/* Dates stay put while the people scroll sideways */}
      <View style={{ width: DATE_W, borderRightWidth: 1, borderRightColor: C.line }}>
        <View style={{ height: 78, justifyContent: "flex-end", padding: 10 }}>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: C.muted }}>Date</Text>
        </View>
        {days.map(day => (
          <View key={day} style={{ height: ROW_H, justifyContent: "center", paddingHorizontal: 10, borderTopWidth: 1, borderTopColor: C.line, backgroundColor: day === d.today ? inkA(0.05) : "transparent" }}>
            <Text style={{ fontFamily: day === d.today ? "Sora-Bold" : "Sora-Medium", fontSize: 11, color: day === d.today ? C.text : C.text2 }}>{day === d.today ? "Today" : fmtDay(day)}</Text>
          </View>
        ))}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View>
          <View style={{ flexDirection: "row", height: 78 }}>
            {cols.map(({ x, total }) => (
              <View key={x.id} style={{ width: W, alignItems: "center", justifyContent: "flex-end", paddingBottom: 8, gap: 4, backgroundColor: x.id === d.me ? inkA(0.05) : "transparent" }}>
                <PersonAvatar person={x} size={24} />
                <Text numberOfLines={1} style={{ fontFamily: x.id === leader ? "Sora-Bold" : "Sora-SemiBold", fontSize: 11, color: C.text, maxWidth: W - 8 }}>
                  {x.id === d.me ? "You" : x.name.split(" ")[0]}
                </Text>
                <Text style={{ fontFamily: "Sora-Bold", fontSize: 11, color: x.id === leader ? C.text : C.muted }}>{fmtValue(m, total, units, true)}</Text>
              </View>
            ))}
          </View>
          {days.map(day => {
            const i = d.days.indexOf(day);
            return (
              <View key={day} style={{ flexDirection: "row", height: ROW_H, borderTopWidth: 1, borderTopColor: C.line, backgroundColor: day === d.today ? inkA(0.05) : "transparent" }}>
                {cols.map(({ x }) => {
                  const v = d.values[mi]?.[x.id]?.[i] ?? 0;
                  return (
                    <View key={x.id} style={{ width: W, alignItems: "center", justifyContent: "center", backgroundColor: x.id === d.me ? inkA(0.05) : "transparent" }}>
                      <Text style={{ fontFamily: v ? "Sora-SemiBold" : "Sora", fontSize: 13, color: v ? C.text : C.faint }}>{v ? fmtValue(m, v, units, true) : "0"}</Text>
                    </View>
                  );
                })}
              </View>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

/** Each person's progress toward the goal in the current window. */
function Goals({ d, mi, m, units }: Props) {
  const goal = m.goal!;
  const w = goalWindow(d.challenge, goal.per, d.today);
  const rows = d.members
    .map(x => ({ x, v: totalIn(d, mi, x.id, w) }))
    .sort((a, b) => b.v - a.v);
  const mine = rows.find(r => r.x.id === d.me);
  const met = rows.filter(r => r.v >= goal.target).length;
  return (
    <View style={{ gap: 14 }}>
      <View style={{ backgroundColor: C.card, borderRadius: 20, borderWidth: 1, borderColor: C.line, padding: 18, gap: 14 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <CalendarClock size={14} color={C.muted} />
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: C.muted }}>
            {w.label.toUpperCase()}{goal.per === "week" ? ` · ${fmtShortDate(w.start)} – ${fmtShortDate(w.end)}` : ""}
          </Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6 }}>
          <Text style={{ fontFamily: "Sora-Bold", fontSize: 36, color: C.text, letterSpacing: -1 }}>{fmtValue(m, mine?.v ?? 0, units)}</Text>
          <Text style={{ fontFamily: "Sora-Medium", fontSize: 14, color: C.muted }}>/ {fmtValue(m, goal.target, units)} {metricUnit(m, units)}</Text>
        </View>
        <ProgressBar value={mine?.v ?? 0} target={goal.target} height={10} />
        {goal.per === "challenge" && <TierStrip value={mine?.v ?? 0} target={goal.target} metric={m} units={units} />}
        <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted }}>{met} of {rows.length} hit the goal{goal.per === "challenge" ? "" : goal.per === "day" ? " today" : " this week"}.</Text>
      </View>

      <View style={{ backgroundColor: C.card, borderRadius: 20, borderWidth: 1, borderColor: C.line, overflow: "hidden" }}>
        {rows.map(({ x, v }, i) => {
          const pct = Math.round((v / goal.target) * 100);
          return (
            <View key={x.id} style={{ padding: 14, gap: 8, borderTopWidth: i ? 1 : 0, borderTopColor: C.line, backgroundColor: x.id === d.me ? inkA(0.05) : "transparent" }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                <PersonAvatar person={x} size={30} />
                <Text style={{ flex: 1, fontFamily: x.id === d.me ? "Sora-Bold" : "Sora-Medium", fontSize: 14, color: C.text }} numberOfLines={1}>{x.id === d.me ? `${x.name} (you)` : x.name}</Text>
                {goal.per === "challenge" && <TierStrip compact value={v} target={goal.target} metric={m} units={units} />}
                <Text style={{ fontFamily: "Sora-Bold", fontSize: 13, color: pct >= 100 ? C.text : C.text2, minWidth: 44, textAlign: "right" }}>{pct}%</Text>
              </View>
              <ProgressBar value={v} target={goal.target} height={6} />
            </View>
          );
        })}
      </View>
    </View>
  );
}

/** The group's shared target, with milestones and who chipped in. */
function Team({ d, mi, m, units }: Props) {
  const goal = m.goal;
  const w = goal ? goalWindow(d.challenge, goal.per, d.today) : { label: "Whole challenge", start: d.challenge.startDate, end: d.challenge.endDate };
  const parts = d.members.map(x => ({ x, v: totalIn(d, mi, x.id, w) })).sort((a, b) => b.v - a.v);
  const total = parts.reduce((a, p) => a + p.v, 0);
  const target = goal?.target ?? 0;
  const pct = target ? Math.round((total / target) * 100) : 0;
  return (
    <View style={{ gap: 14 }}>
      <View style={{ backgroundColor: C.text, borderRadius: 20, padding: 18, gap: 12 }}>
        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: paperA(0.6), letterSpacing: 0.8 }}>
          TEAM · {w.label.toUpperCase()}{goal?.per === "week" ? ` · ${fmtShortDate(w.start)} – ${fmtShortDate(w.end)}` : ""}
        </Text>
        <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6, flexWrap: "wrap" }}>
          <Text style={{ fontFamily: "Sora-Bold", fontSize: 38, color: C.bg, letterSpacing: -1 }}>{fmtValue(m, total, units)}</Text>
          <Text style={{ fontFamily: "Sora-Medium", fontSize: 14, color: paperA(0.6) }}>/ {fmtValue(m, target, units)} {metricUnit(m, units)}</Text>
        </View>
        <View style={{ height: 10, borderRadius: 10, backgroundColor: paperA(0.15), overflow: "hidden" }}>
          <View style={{ width: `${Math.min(100, pct)}%`, height: "100%", borderRadius: 10, backgroundColor: C.bg }} />
        </View>
        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.bg }}>
          {pct >= 100 ? "Goal smashed. Nice work, team." : `${pct}% there · ${fmtValue(m, Math.max(0, target - total), units)} ${metricUnit(m, units)} to go`}
        </Text>
      </View>
      {target > 0 && (
        <View style={{ backgroundColor: C.card, borderRadius: 20, borderWidth: 1, borderColor: C.line, padding: 16 }}>
          <Text style={{ fontFamily: "Sora-Bold", fontSize: 14, color: C.text, marginBottom: 12 }}>Milestones</Text>
          <TierStrip value={total} target={target} metric={m} units={units} />
        </View>
      )}
      <View style={{ backgroundColor: C.card, borderRadius: 20, borderWidth: 1, borderColor: C.line, overflow: "hidden" }}>
        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: C.muted, letterSpacing: 0.8, padding: 14, paddingBottom: 4 }}>{d.members.length} {d.members.length === 1 ? "MEMBER" : "MEMBERS"}</Text>
        {parts.map(({ x, v }) => (
          <View key={x.id} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: x.id === d.me ? inkA(0.05) : "transparent" }}>
            <PersonAvatar person={x} size={34} />
            <View style={{ flex: 1, gap: 6 }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <Text style={{ fontFamily: x.id === d.me ? "Sora-Bold" : "Sora-Medium", fontSize: 14, color: C.text }} numberOfLines={1}>{x.id === d.me ? "You" : x.name}</Text>
                <Text style={{ fontFamily: "Sora-Bold", fontSize: 14, color: C.text }}>{fmtValue(m, v, units)}</Text>
              </View>
              <ProgressBar value={v} target={Math.max(total, 1)} height={5} />
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

function Upcoming({ d }: { d: ChallengeDetail }) {
  return (
    <View style={{ gap: 14 }}>
      <View style={{ backgroundColor: C.card, borderRadius: 20, borderWidth: 1, borderColor: C.line, padding: 24, alignItems: "center", gap: 8 }}>
        <CalendarClock size={28} color={C.text} strokeWidth={1.6} />
        <Text style={{ fontFamily: "Sora-Bold", fontSize: 18, color: C.text }}>Starts {fmtShortDate(d.challenge.startDate)}</Text>
        <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.muted, textAlign: "center", lineHeight: 19 }}>
          The leaderboard opens on day one. Until then, get people in with the code {d.challenge.code}.
        </Text>
      </View>
      <View style={{ backgroundColor: C.card, borderRadius: 20, borderWidth: 1, borderColor: C.line, overflow: "hidden" }}>
        {d.members.map((x, i) => (
          <View key={x.id} style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderTopWidth: i ? 1 : 0, borderTopColor: C.line }}>
            <PersonAvatar person={x} size={34} />
            <Text style={{ flex: 1, fontFamily: "Sora-Medium", fontSize: 14, color: C.text }}>{x.id === d.me ? `${x.name} (you)` : x.name}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}
