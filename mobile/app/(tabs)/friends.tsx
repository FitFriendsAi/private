import { useState, useEffect } from "react";
import {
  View, Text, ScrollView, Pressable, Alert, TextInput, Modal, ActivityIndicator,
  KeyboardAvoidingView, Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useTheme } from "@/hooks/use-theme";
import { useAuth } from "@/hooks/use-auth";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api";
import {
  Plus, Heart, MessageCircle, Flame, Dumbbell,
  Target, Zap, Check, UserPlus, Trophy, X, Mail, Smartphone, Send, Search,
} from "lucide-react-native";
import { C, inkA, paperA } from "@/lib/theme";
import { DistanceLeaderboard } from "@/components/activity/DistanceLeaderboard";
import { Image } from "react-native";
import {
  PersonAvatar, FollowButton, confirmUnfollow, photoUri, useFollowActions, useUnreadCount,
} from "@/components/social";

const LIME  = C.text;
const DOT: object = { fontFamily: "Sora-SemiBold" };

// ── Mock feed posts (kept until real social posts are built) ────────
const FEED_POSTS = [
  {
    id: 1, timeAgo: "2h ago",
    title: "Push Day PR! 🔥",
    body: "Finally hit 225 on bench. Months of work paying off!",
    stat: { label: "BENCH PRESS", value: "225", unit: "lbs", bg: C.text, labelColor: C.faint, valueColor: C.bg },
    likes: 12, comments: 3, reactions: ["🔥", "💪", "🤩"],
  },
  {
    id: 2, timeAgo: "5h ago",
    title: "Meal prepped for the week",
    body: "Hit 185g protein every single day this week. Clean eating is a superpower.",
    stat: { label: "WEEKLY PROTEIN", value: "185", unit: "g avg", bg: LIME, labelColor: paperA(0.55), valueColor: C.bg },
    likes: 8, comments: 1, reactions: ["💚", "🥗"],
  },
  {
    id: 3, timeAgo: "1d ago",
    title: "Rest day but still hitting steps 🚶",
    body: "12,000 steps, mobility work, and actually got 8 hours of sleep. Recovery is training.",
    stat: null,
    likes: 5, comments: 0, reactions: ["😴", "👣"],
  },
];

const HOW_POINTS = [
  { icon: Dumbbell, label: "Log a workout",        pts: "+100" },
  { icon: Target,   label: "Hit protein target",    pts: "+50"  },
  { icon: Flame,    label: "Each week in your streak", pts: "+100" },
  { icon: Zap,      label: "Set a personal record", pts: "+200" },
];

// ── Large photo card for the friends carousel ─────────────────────────
function FriendCard({ f, onPress }: { f: any; onPress: () => void }) {
  const uri = photoUri(f.avatarUrl);
  return (
    <Pressable onPress={onPress} accessibilityLabel={f.name}
      style={({ pressed }) => ({ width: 150, height: 200, borderRadius: 26, overflow: "hidden", backgroundColor: f.color, opacity: pressed ? 0.85 : 1 })}>
      {uri ? <Image source={{ uri }} style={{ width: "100%", height: "100%" }} resizeMode="cover" /> : (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ fontFamily: "Sora-Bold", fontSize: 64, color: paperA(0.9) }}>{f.initials}</Text>
        </View>
      )}
      {f.streak > 0 ? (
        <View style={{ position: "absolute", top: 10, right: 10, flexDirection: "row", alignItems: "center", gap: 3, backgroundColor: "rgba(0,0,0,0.45)", borderRadius: 999, paddingHorizontal: 8, paddingVertical: 4 }}>
          <Flame size={11} color="#fff" />
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: "#fff" }}>{f.streak}</Text>
        </View>
      ) : null}
      <View style={{ position: "absolute", left: 10, right: 10, bottom: 10, alignItems: "flex-start" }}>
        <View style={{ backgroundColor: "#fff", borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6, maxWidth: "100%" }}>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: "#111" }} numberOfLines={1}>{f.name.split(" ")[0]}</Text>
        </View>
      </View>
    </Pressable>
  );
}

// ── Main ─────────────────────────────────────────────────────────────
const TABS = ["Feed", "Leaderboard", "Challenges"] as const;
type Tab = typeof TABS[number];

export default function FriendsScreen() {
  const { palette } = useTheme();
  const { user }    = useAuth();
  const router      = useRouter();
  const qc          = useQueryClient();
  const followActions = useFollowActions();
  const unread      = useUnreadCount();
  const { card, cardBorder: border, text, muted, bg } = palette;
  const [tab, setTab]               = useState<Tab>("Feed");
  const [board, setBoard]           = useState<"points" | "distance">("points");
  const [showAddModal, setShowAddModal]   = useState(false);
  const [modalTab, setModalTab]           = useState<"add" | "invite">("add");
  const [addEmail, setAddEmail]           = useState("");
  const [addError, setAddError]           = useState("");
  // Search-by-name state
  const [searchQuery, setSearchQuery]     = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [addMode, setAddMode]             = useState<"search" | "email">("search");
  // Invite state
  const [inviteMethod, setInviteMethod]   = useState<"email" | "sms">("email");
  const [inviteContact, setInviteContact] = useState("");
  const [inviteNote, setInviteNote]       = useState("");
  const [inviteError, setInviteError]     = useState("");
  const [inviteSent, setInviteSent]       = useState(false);

  // Debounce search query by 350ms
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery), 350);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  function openModal(defaultTab: "add" | "invite" = "add") {
    setModalTab(defaultTab);
    setAddEmail(""); setAddError("");
    setSearchQuery(""); setDebouncedSearch(""); setAddMode("search");
    setInviteContact(""); setInviteNote(""); setInviteError(""); setInviteSent(false);
    setShowAddModal(true);
  }
  function closeModal() {
    setShowAddModal(false);
  }

  const myInitial = (user?.name?.[0] ?? "Y").toUpperCase();

  // ── Data ──
  const { data: friends = [], isLoading: loadingFriends } = useQuery<any[]>({
    queryKey: ["/api/friends"],
    queryFn:  () => apiRequest("GET", "/api/friends"),
  });

  const { data: pendingRequests = [] } = useQuery<any[]>({
    queryKey: ["/api/friends/requests"],
    queryFn:  () => apiRequest("GET", "/api/friends/requests"),
  });

  const sendRequestMutation = useMutation({
    mutationFn: (email: string) => apiRequest("POST", "/api/friends/request", { email }),
    onSuccess: () => {
      closeModal();
      qc.invalidateQueries({ queryKey: ["/api/follows"] });
      Alert.alert("Follow request sent");
    },
    onError: (err: any) => {
      setAddError(err?.message ?? "Could not send request");
    },
  });

  const sendInviteMutation = useMutation({
    mutationFn: (body: { method: "email" | "sms"; contact: string; personalNote?: string }) =>
      apiRequest("POST", "/api/invite", body),
    onSuccess: () => {
      setInviteSent(true);
      setInviteError("");
    },
    onError: (err: any) => {
      const msg = err?.message ?? "Could not send invitation";
      // If already registered, offer to switch to Add Friend flow
      if (err?.alreadyRegistered) {
        setInviteError(msg);
      } else {
        setInviteError(msg);
      }
    },
  });

  const acceptMutation = useMutation({
    mutationFn: (id: number) => apiRequest("PATCH", `/api/friends/${id}/accept`),
    onSuccess: () => { for (const k of ["/api/friends", "/api/friends/requests", "/api/follows", "/api/users/search"]) qc.invalidateQueries({ queryKey: [k] }); },
  });

  const removeMutation = useMutation({
    mutationFn: (friendId: number) => apiRequest("DELETE", `/api/friends/${friendId}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["/api/friends"] }); },
  });

  // Search platform users by name / email (empty query = browse all)
  const { data: searchResults = [], isFetching: searchLoading } = useQuery<any[]>({
    queryKey: ["/api/users/search", debouncedSearch],
    queryFn:  () => apiRequest("GET", `/api/users/search?q=${encodeURIComponent(debouncedSearch)}`),
    enabled:  showAddModal && modalTab === "add" && addMode === "search",
  });

  // My own real points/streak (buildFriendCard allows self-lookup)
  const { data: myCard } = useQuery<any>({
    queryKey: ["/api/friends", user?.id],
    queryFn:  () => apiRequest("GET", `/api/friends/${user?.id}`),
    enabled:  !!user?.id,
  });
  const MY_PTS    = myCard?.points ?? 0;
  const MY_STREAK = myCard?.streak ?? 0;

  // Leaderboard: real friends + me
  const leaderboard = [
    ...friends,
    { id: user?.id ?? 0, name: user?.name ?? "You", initials: myInitial, avatarUrl: myCard?.avatarUrl, color: C.text, streak: MY_STREAK, points: MY_PTS, isMe: true },
  ].sort((a: any, b: any) => (b.points ?? 0) - (a.points ?? 0));

  const myRank     = leaderboard.findIndex((e: any) => e.isMe) + 1;
  const above      = leaderboard[myRank - 2];
  const ptsToNext  = above ? (above.points ?? 0) - MY_PTS : 0;
  const ptsProgress = above ? MY_PTS / (above.points ?? 1) : 1;
  const MEDAL = ["🥇", "🥈", "🥉"];

  function goToProfile(friendId: number) {
    router.push(`/friend/${friendId}` as any);
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: bg }} edges={["top"]}>

      {/* ── Header ── */}
      <View style={{
        flexDirection: "row", alignItems: "flex-start",
        justifyContent: "space-between",
        paddingHorizontal: 16, paddingTop: 16, paddingBottom: 12,
      }}>
        <View>
          <Text style={{ fontFamily: "Sora-Bold", fontSize: 28, color: text }}>Friends</Text>
          <Pressable onPress={() => router.push("/people" as any)} hitSlop={6}>
            <Text style={{ fontFamily: "Sora", fontSize: 13, color: muted, marginTop: 1 }}>
              Followers & following →
            </Text>
          </Pressable>
        </View>
        <View style={{ flexDirection: "row", gap: 8 }}>
        <Pressable
          onPress={() => router.push("/messages" as any)}
          accessibilityLabel={unread ? `Chats, ${unread} unread` : "Chats"}
          style={({ pressed }) => ({
            width: 40, height: 40, borderRadius: 20,
            backgroundColor: C.card, borderWidth: 1, borderColor: border,
            alignItems: "center", justifyContent: "center", opacity: pressed ? 0.7 : 1,
          })}
        >
          <MessageCircle size={18} color={text} />
          {unread > 0 ? (
            <View style={{ position: "absolute", top: -3, right: -3, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, backgroundColor: C.danger, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: bg }}>
              <Text style={{ fontFamily: "Sora-Bold", fontSize: 9, color: "#fff" }}>{unread > 9 ? "9+" : unread}</Text>
            </View>
          ) : null}
        </Pressable>
        <Pressable
          onPress={() => openModal("add")}
          style={({ pressed }) => ({
            width: 40, height: 40, borderRadius: 20,
            backgroundColor: C.card, borderWidth: 1, borderColor: border,
            alignItems: "center", justifyContent: "center", opacity: pressed ? 0.7 : 1,
          })}
        >
          <UserPlus size={18} color={text} />
        </Pressable>
        {/* Your own profile, same button as on Home */}
        <Pressable
          onPress={() => router.navigate("/(tabs)/profile")}
          accessibilityLabel="Profile"
          style={({ pressed }) => ({
            width: 40, height: 40, borderRadius: 20,
            backgroundColor: C.card, borderWidth: 1, borderColor: border,
            alignItems: "center", justifyContent: "center", opacity: pressed ? 0.7 : 1,
          })}
        >
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: text }}>
            {(user?.name ?? "").slice(0, 1).toUpperCase()}
          </Text>
        </Pressable>
        </View>
      </View>

      {/* ── Pending requests banner ── */}
      {pendingRequests.length > 0 && (
        <View style={{ marginHorizontal: 16, marginBottom: 12, backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: LIME, padding: 12, gap: 8 }}>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: LIME, letterSpacing: 0.8 }}>
            FOLLOW REQUESTS ({pendingRequests.length})
          </Text>
          {pendingRequests.map((req: any) => (
            <View key={req.id} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <PersonAvatar person={{ id: req.senderId, name: req.senderName, avatarUrl: req.avatarUrl, initials: req.initials, color: req.color }} size={36} />
              <Text style={{ flex: 1, fontFamily: "Sora-Medium", fontSize: 14, color: text }}>{req.senderName}</Text>
              <Pressable onPress={() => acceptMutation.mutate(req.id)}
                style={({ pressed }) => ({ backgroundColor: LIME, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 6, opacity: pressed ? 0.7 : 1 })}>
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: C.bg }}>Approve</Text>
              </Pressable>
              <Pressable onPress={() => followActions.remove.mutate(req.senderId)} accessibilityLabel={`Decline ${req.senderName}`} hitSlop={6}
                style={({ pressed }) => ({ width: 28, height: 28, borderRadius: 14, borderWidth: 1, borderColor: border, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.6 : 1 })}>
                <X size={12} color={text} />
              </Pressable>
            </View>
          ))}
        </View>
      )}

      {/* ── 3-tab toggle ── */}
      <View style={{
        flexDirection: "row", backgroundColor: C.card,
        borderRadius: 16, padding: 4,
        marginHorizontal: 16, marginBottom: 16,
      }}>
        {TABS.map(t => (
          <Pressable
            key={t}
            onPress={() => setTab(t)}
            style={({ pressed }) => ({
              flex: 1, paddingVertical: 9, borderRadius: 12, alignItems: "center",
              backgroundColor: tab === t ? C.text : "transparent",
              opacity: pressed ? 0.8 : 1,
            })}
          >
            <Text style={{
              fontFamily: "Sora-SemiBold", fontSize: 13,
              color: tab === t ? C.bg : C.muted,
            }}>
              {t}
            </Text>
          </Pressable>
        ))}
      </View>

      {/* ── Content ── */}
      <ScrollView
        contentContainerStyle={{ paddingBottom: 48 }}
        showsVerticalScrollIndicator={false}
      >

        {/* ════════════ FEED ════════════ */}
        {tab === "Feed" && (
          <View>
            {/* Friends carousel */}
            <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", paddingHorizontal: 16, marginBottom: 12 }}>
              <Text style={{ fontFamily: "Sora-Bold", fontSize: 18, color: text }}>Following</Text>
              {friends.length > 0 ? (
                <Pressable onPress={() => router.push("/people?tab=following" as any)} hitSlop={8}>
                  <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: muted }}>See all</Text>
                </Pressable>
              ) : null}
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 22, gap: 12 }}
            >
              <Pressable onPress={() => openModal("add")} accessibilityLabel="Find people to follow"
                style={({ pressed }) => ({
                  width: 110, height: 200, borderRadius: 26, borderWidth: 1.5, borderStyle: "dashed", borderColor: C.faint,
                  alignItems: "center", justifyContent: "center", gap: 8, opacity: pressed ? 0.7 : 1,
                })}>
                <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: C.card, alignItems: "center", justifyContent: "center" }}>
                  <Plus size={20} color={text} />
                </View>
                <Text style={{ fontFamily: "Sora-Medium", fontSize: 12, color: muted, textAlign: "center" }}>Find{"\n"}people</Text>
              </Pressable>
              {loadingFriends ? (
                <ActivityIndicator color={LIME} style={{ alignSelf: "center", marginLeft: 20 }} />
              ) : (
                friends.map((f: any) => <FriendCard key={f.id} f={f} onPress={() => goToProfile(f.id)} />)
              )}
            </ScrollView>

            {/* Posts */}
            <View style={{ paddingHorizontal: 16, gap: 12 }}>
              {friends.length === 0 && !loadingFriends ? (
                <View style={{ backgroundColor: card, borderRadius: 20, borderWidth: 1, borderColor: border, padding: 28 }}>
                  {/* Icon + message */}
                  <View style={{ alignItems: "center", marginBottom: 20 }}>
                    <View style={{
                      width: 56, height: 56, borderRadius: 28,
                      backgroundColor: C.card, borderWidth: 1, borderColor: border,
                      alignItems: "center", justifyContent: "center", marginBottom: 12,
                    }}>
                      <UserPlus size={24} color={muted} strokeWidth={1.5} />
                    </View>
                    <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: text, marginBottom: 4 }}>
                      Not following anyone yet
                    </Text>
                    <Text style={{ fontFamily: "Sora", fontSize: 13, color: muted, textAlign: "center" }}>
                      Follow people already on Balunce or invite someone new
                    </Text>
                  </View>
                  {/* Buttons — full width row */}
                  <View style={{ flexDirection: "row", gap: 10 }}>
                    <Pressable
                      onPress={() => openModal("add")}
                      style={({ pressed }) => ({
                        flex: 1, backgroundColor: C.card, borderRadius: 14,
                        borderWidth: 1, borderColor: border,
                        paddingVertical: 13, alignItems: "center", justifyContent: "center",
                        flexDirection: "row", gap: 6,
                        opacity: pressed ? 0.7 : 1,
                      })}
                    >
                      <UserPlus size={14} color={text} />
                      <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: text }}>Find people</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => openModal("invite")}
                      style={({ pressed }) => ({
                        flex: 1, backgroundColor: LIME, borderRadius: 14,
                        paddingVertical: 13, alignItems: "center", justifyContent: "center",
                        flexDirection: "row", gap: 6,
                        opacity: pressed ? 0.7 : 1,
                      })}
                    >
                      <Send size={14} color={C.bg} />
                      <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.bg }}>Invite Friends</Text>
                    </Pressable>
                  </View>
                </View>
              ) : (
                FEED_POSTS.map((post, idx) => {
                  const friend = friends[idx % Math.max(friends.length, 1)];
                  if (!friend) return null;
                  return (
                    <Pressable key={post.id} onPress={() => goToProfile(friend.id)} style={{ backgroundColor: card, borderRadius: 20, borderWidth: 1, borderColor: border, padding: 16 }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 12 }}>
                        <PersonAvatar person={friend} size={40} />
                        <View>
                          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: text }}>{friend.name}</Text>
                          <Text style={{ fontFamily: "Sora", fontSize: 11, color: muted }}>{post.timeAgo}</Text>
                        </View>
                      </View>

                      <Text style={{ fontFamily: "Sora-Bold", fontSize: 15, color: text, marginBottom: 4 }}>
                        {post.title}
                      </Text>
                      <Text style={{ fontFamily: "Sora", fontSize: 13, color: muted, lineHeight: 19, marginBottom: 12 }}>
                        {post.body}
                      </Text>

                      {post.stat && (
                        <View style={{
                          backgroundColor: post.stat.bg, borderRadius: 14,
                          paddingHorizontal: 16, paddingVertical: 14,
                          flexDirection: "row", alignItems: "center",
                          justifyContent: "space-between", marginBottom: 14,
                        }}>
                          <Text style={{ fontFamily: "Sora-Bold", fontSize: 10, color: post.stat.labelColor, letterSpacing: 0.8 }}>
                            {post.stat.label}
                          </Text>
                          <View style={{ flexDirection: "row", alignItems: "baseline", gap: 4 }}>
                            <Text style={{ ...(DOT as any), fontSize: 28, color: post.stat.valueColor }}>
                              {post.stat.value}
                            </Text>
                            <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: post.stat.labelColor }}>
                              {post.stat.unit}
                            </Text>
                          </View>
                        </View>
                      )}

                      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                        <View style={{ flexDirection: "row", gap: 16 }}>
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                            <Heart size={16} color={muted} />
                            <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: muted }}>{post.likes}</Text>
                          </View>
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                            <MessageCircle size={16} color={muted} />
                            <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: muted }}>{post.comments}</Text>
                          </View>
                        </View>
                        <View style={{ flexDirection: "row", gap: 4 }}>
                          {post.reactions.map((r, i) => (
                            <Text key={i} style={{ fontSize: 18 }}>{r}</Text>
                          ))}
                        </View>
                      </View>
                    </Pressable>
                  );
                })
              )}
            </View>
          </View>
        )}

        {/* ════════════ LEADERBOARD ════════════ */}
        {tab === "Leaderboard" && (
          <View style={{ paddingHorizontal: 16, gap: 12 }}>
            {/* Points or distance */}
            <View style={{ flexDirection: "row", backgroundColor: inkA(0.07), borderRadius: 12, padding: 3 }}>
              {(["points", "distance"] as const).map(m => (
                <Pressable key={m} onPress={() => setBoard(m)}
                  style={{ flex: 1, paddingVertical: 8, borderRadius: 9, alignItems: "center", backgroundColor: board === m ? C.text : "transparent" }}>
                  <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: board === m ? C.bg : C.text }}>{m === "points" ? "Points" : "Distance"}</Text>
                </Pressable>
              ))}
            </View>
            {board === "distance" ? <DistanceLeaderboard /> : (<>

            {/* Your rank card */}
            <View style={{ backgroundColor: C.text, borderRadius: 20, padding: 18 }}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: C.muted, letterSpacing: 0.8 }}>
                YOUR RANK
              </Text>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 4 }}>
                <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8 }}>
                  <Text style={{ ...(DOT as any), fontSize: 48, color: C.bg, lineHeight: 54 }}>
                    #{myRank}
                  </Text>
                  <Text style={{ fontFamily: "Sora-Bold", fontSize: 14, color: C.faint }}>
                    THIS WEEK
                  </Text>
                </View>
                {ptsToNext > 0 && (
                  <View style={{ backgroundColor: C.line, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 6 }}>
                    <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: C.faint }}>
                      {ptsToNext.toLocaleString()} pts to #{myRank - 1}
                    </Text>
                  </View>
                )}
              </View>
              <View style={{ flexDirection: "row", alignItems: "baseline", gap: 4, marginTop: 2 }}>
                <Text style={{ ...(DOT as any), fontSize: 24, color: C.bg }}>{MY_PTS.toLocaleString()}</Text>
                <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: C.muted }}>pts</Text>
              </View>
              <View style={{ marginTop: 12 }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 5 }}>
                  <Text style={{ fontFamily: "Sora", fontSize: 11, color: C.muted }}>Progress to next rank</Text>
                  <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: C.line }}>
                    {Math.round(ptsProgress * 100)}%
                  </Text>
                </View>
                <View style={{ height: 6, backgroundColor: paperA(0.2), borderRadius: 3 }}>
                  <View style={{ height: 6, borderRadius: 3, backgroundColor: C.bg, width: `${Math.min(ptsProgress * 100, 100)}%` as any }} />
                </View>
              </View>
            </View>

            {loadingFriends ? (
              <ActivityIndicator color={LIME} style={{ paddingVertical: 40 }} />
            ) : (
              <View style={{ backgroundColor: card, borderRadius: 20, borderWidth: 1, borderColor: border, overflow: "hidden" }}>
                {leaderboard.map((entry: any, i) => (
                  <Pressable
                    key={entry.id}
                    onPress={() => !entry.isMe && goToProfile(entry.id)}
                    style={({ pressed }) => ({
                      flexDirection: "row", alignItems: "center", padding: 14, gap: 12,
                      backgroundColor: entry.isMe ? inkA(0.06) : pressed ? inkA(0.03) : "transparent",
                      borderBottomWidth: i < leaderboard.length - 1 ? 1 : 0,
                      borderBottomColor: border,
                    })}
                  >
                    <View style={{ width: 28, alignItems: "center" }}>
                      {i < 3 ? (
                        <Text style={{ fontSize: 20 }}>{MEDAL[i]}</Text>
                      ) : (
                        <Text style={{ fontFamily: "Sora-Bold", fontSize: 16, color: entry.isMe ? text : muted }}>
                          {i + 1}
                        </Text>
                      )}
                    </View>

                    <PersonAvatar person={entry} size={44} />

                    <View style={{ flex: 1 }}>
                      <Text style={{ fontFamily: entry.isMe ? "Sora-Bold" : "Sora-Medium", fontSize: 15, color: text }}>
                        {entry.isMe ? `${entry.name} (you)` : entry.name}
                      </Text>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 5, marginTop: 2 }}>
                        <Flame size={11} color={C.text} />
                        <Text style={{ fontFamily: "Sora", fontSize: 12, color: muted }}>
                          {entry.streak ?? 0} week streak
                        </Text>
                      </View>
                    </View>

                    <View style={{ alignItems: "flex-end" }}>
                      <Text style={{ ...(DOT as any), fontSize: 20, color: text }}>
                        {(entry.points ?? 0).toLocaleString()}
                      </Text>
                      <Text style={{ fontFamily: "Sora", fontSize: 10, color: muted }}>pts</Text>
                    </View>
                  </Pressable>
                ))}
                {leaderboard.length <= 1 && (
                  <View style={{ padding: 32, alignItems: "center", gap: 8 }}>
                    <Trophy size={28} color={muted} strokeWidth={1.5} />
                    <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: muted, textAlign: "center" }}>
                      Add friends to compete on the leaderboard
                    </Text>
                  </View>
                )}
              </View>
            )}

            {/* How points work */}
            <View style={{ backgroundColor: card, borderRadius: 20, borderWidth: 1, borderColor: border, padding: 16 }}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: muted, letterSpacing: 0.8, marginBottom: 12 }}>
                HOW POINTS WORK
              </Text>
              {HOW_POINTS.map((row, i) => (
                <View key={i} style={{
                  flexDirection: "row", alignItems: "center", justifyContent: "space-between",
                  paddingVertical: 9, borderTopWidth: i > 0 ? 1 : 0, borderTopColor: border,
                }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                    <row.icon size={15} color={muted} />
                    <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: text }}>{row.label}</Text>
                  </View>
                  <Text style={{ fontFamily: "Sora-Bold", fontSize: 13, color: LIME }}>{row.pts} pts</Text>
                </View>
              ))}
            </View>
            </>)}
          </View>
        )}

        {/* ════════════ CHALLENGES ════════════ */}
        {tab === "Challenges" && (
          <View style={{ paddingHorizontal: 16, gap: 12 }}>
            <Pressable
              onPress={() => Alert.alert("Start a Challenge", "Coming soon!")}
              style={({ pressed }) => ({
                borderWidth: 1.5, borderStyle: "dashed", borderColor: C.line,
                borderRadius: 18, paddingVertical: 16,
                flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
                opacity: pressed ? 0.7 : 1,
              })}
            >
              <Plus size={16} color={muted} />
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: muted }}>
                Start a challenge with friends
              </Text>
            </Pressable>

            <View style={{ backgroundColor: card, borderRadius: 20, borderWidth: 1, borderColor: border, padding: 32, alignItems: "center", gap: 10 }}>
              <Trophy size={32} color={muted} strokeWidth={1.5} />
              <Text style={{ fontFamily: "Sora-Medium", fontSize: 14, color: muted, textAlign: "center" }}>
                Challenges coming soon!{"\n"}Add friends to get started.
              </Text>
            </View>
          </View>
        )}

      </ScrollView>

      {/* ── Add / Invite Modal ── */}
      <Modal visible={showAddModal} transparent animationType="slide" onRequestClose={closeModal}>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
          <Pressable onPress={closeModal} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.65)" }} />
          <View style={{
            backgroundColor: C.card, borderTopLeftRadius: 28, borderTopRightRadius: 28,
            borderWidth: 1, borderColor: border, paddingHorizontal: 20, paddingTop: 20, paddingBottom: 40,
          }}>
            {/* Header */}
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}>
              <Text style={{ fontFamily: "Sora-Bold", fontSize: 20, color: text }}>
                {modalTab === "add" ? "Add Friend" : "Invite to Balunce"}
              </Text>
              <Pressable onPress={closeModal} hitSlop={8} style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}>
                <X size={22} color={muted} />
              </Pressable>
            </View>

            {/* Tab switcher */}
            <View style={{
              flexDirection: "row", backgroundColor: C.card, borderRadius: 14,
              padding: 4, marginBottom: 20,
            }}>
              {(["add", "invite"] as const).map(t => (
                <Pressable
                  key={t}
                  onPress={() => {
                    setModalTab(t);
                    setAddError(""); setInviteError(""); setInviteSent(false);
                  }}
                  style={({ pressed }) => ({
                    flex: 1, paddingVertical: 10, borderRadius: 11, alignItems: "center",
                    backgroundColor: modalTab === t ? C.text : "transparent",
                    opacity: pressed ? 0.8 : 1,
                  })}
                >
                  <Text style={{
                    fontFamily: "Sora-SemiBold", fontSize: 13,
                    color: modalTab === t ? C.bg : muted,
                  }}>
                    {t === "add" ? "Add Friend" : "Invite"}
                  </Text>
                </Pressable>
              ))}
            </View>

            {/* ── ADD FRIEND tab ── */}
            {modalTab === "add" && (
              <>
                {/* Search / Email toggle */}
                <View style={{ flexDirection: "row", backgroundColor: C.card, borderRadius: 12, padding: 3, marginBottom: 16 }}>
                  {(["search", "email"] as const).map(m => (
                    <Pressable
                      key={m}
                      onPress={() => { setAddMode(m); setAddError(""); }}
                      style={({ pressed }) => ({
                        flex: 1, paddingVertical: 8, borderRadius: 10, alignItems: "center",
                        backgroundColor: addMode === m ? C.line : "transparent",
                        opacity: pressed ? 0.8 : 1,
                      })}
                    >
                      <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: addMode === m ? text : muted }}>
                        {m === "search" ? "Browse Users" : "By Email"}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                {addMode === "search" ? (
                  /* ── SEARCH MODE ── */
                  <>
                    {/* Search input */}
                    <View style={{
                      flexDirection: "row", alignItems: "center",
                      backgroundColor: C.card, borderRadius: 14,
                      borderWidth: 1, borderColor: border, paddingHorizontal: 14,
                      marginBottom: 12, gap: 10,
                    }}>
                      <Search size={16} color={muted} />
                      <TextInput
                        value={searchQuery}
                        onChangeText={t => { setSearchQuery(t); setAddError(""); }}
                        placeholder="Search by name, @username or email…"
                        placeholderTextColor={C.faint}
                        autoCapitalize="none"
                        style={{
                          flex: 1, paddingVertical: 14,
                          fontFamily: "Sora", fontSize: 15, color: text,
                        }}
                      />
                      {searchLoading && <ActivityIndicator size="small" color={muted} />}
                    </View>

                    {addError ? (
                      <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.danger, marginBottom: 10 }}>{addError}</Text>
                    ) : null}

                    {/* Results list — scrollable, shown immediately */}
                    {searchLoading && searchResults.length === 0 ? (
                      <ActivityIndicator color={LIME} style={{ paddingVertical: 32 }} />
                    ) : searchResults.length === 0 ? (
                      <View style={{ alignItems: "center", paddingVertical: 24, gap: 8 }}>
                        <Text style={{ fontFamily: "Sora-Medium", fontSize: 14, color: muted }}>No users found</Text>
                        <Pressable onPress={() => setAddMode("email")}>
                          <Text style={{ fontFamily: "Sora", fontSize: 13, color: muted }}>
                            Know their email? <Text style={{ color: LIME, fontFamily: "Sora-SemiBold" }}>Try adding by email →</Text>
                          </Text>
                        </Pressable>
                      </View>
                    ) : (
                      <ScrollView
                        style={{ maxHeight: 320 }}
                        showsVerticalScrollIndicator={false}
                        nestedScrollEnabled
                      >
                        {searchResults.map((u: any, i: number) => (
                          <View key={u.id} style={{
                            flexDirection: "row", alignItems: "center", gap: 12,
                            paddingVertical: 10, paddingHorizontal: 4,
                            borderBottomWidth: i < searchResults.length - 1 ? 1 : 0,
                            borderBottomColor: border,
                          }}>
                            <PersonAvatar person={u} size={42} />
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <Text style={{ fontFamily: "Sora-Medium", fontSize: 15, color: text }} numberOfLines={1}>{u.name}</Text>
                              {u.username || u.followsMe ? (
                                <Text style={{ fontFamily: "Sora", fontSize: 11, color: muted }} numberOfLines={1}>
                                  {[u.username && `@${u.username}`, u.followsMe && "Follows you"].filter(Boolean).join(" · ")}
                                </Text>
                              ) : null}
                            </View>
                            {u.friendshipStatus === "pending_received" ? (
                              <Pressable
                                onPress={() => acceptMutation.mutate(u.friendshipId)}
                                style={({ pressed }) => ({
                                  backgroundColor: LIME, borderRadius: 999, paddingHorizontal: 14, height: 32, justifyContent: "center",
                                  opacity: pressed ? 0.7 : 1,
                                })}
                              >
                                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.bg }}>Approve</Text>
                              </Pressable>
                            ) : (
                              <FollowButton
                                compact
                                state={u.friendshipStatus === "friends" ? "following" : u.friendshipStatus === "pending_sent" ? "requested" : "none"}
                                followsMe={u.followsMe}
                                busy={(followActions.follow.isPending && followActions.follow.variables === u.id) || (followActions.unfollow.isPending && followActions.unfollow.variables === u.id)}
                                onPress={() => {
                                  if (u.friendshipStatus === "friends") confirmUnfollow(u.name, () => followActions.unfollow.mutate(u.id));
                                  else if (u.friendshipStatus === "pending_sent") followActions.unfollow.mutate(u.id);
                                  else followActions.follow.mutate(u.id);
                                }}
                              />
                            )}
                          </View>
                        ))}
                      </ScrollView>
                    )}

                    <Pressable onPress={() => setModalTab("invite")} style={{ marginTop: 16, alignItems: "center" }}>
                      <Text style={{ fontFamily: "Sora", fontSize: 12, color: muted }}>
                        Not on Balunce yet? <Text style={{ color: LIME, fontFamily: "Sora-SemiBold" }}>Send an invite →</Text>
                      </Text>
                    </Pressable>
                  </>
                ) : (
                  /* ── EMAIL MODE ── */
                  <>
                    <Text style={{ fontFamily: "Sora", fontSize: 13, color: muted, marginBottom: 12 }}>
                      Enter the email address of someone already on Balunce.
                    </Text>
                    <TextInput
                      value={addEmail}
                      onChangeText={t => { setAddEmail(t); setAddError(""); }}
                      placeholder="friend@email.com"
                      placeholderTextColor={C.faint}
                      autoCapitalize="none"
                      keyboardType="email-address"
                      style={{
                        backgroundColor: C.card, borderRadius: 14, padding: 14,
                        fontFamily: "Sora", fontSize: 15, color: text,
                        borderWidth: 1, borderColor: addError ? C.danger : border, marginBottom: 8,
                      }}
                    />
                    {addError ? <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.danger, marginBottom: 10 }}>{addError}</Text> : null}
                    <Pressable
                      onPress={() => {
                        if (!addEmail.trim()) { setAddError("Enter an email address"); return; }
                        sendRequestMutation.mutate(addEmail.trim().toLowerCase());
                      }}
                      disabled={sendRequestMutation.isPending}
                      style={({ pressed }) => ({
                        backgroundColor: LIME, borderRadius: 14, paddingVertical: 16,
                        alignItems: "center", marginTop: 8,
                        opacity: pressed || sendRequestMutation.isPending ? 0.7 : 1,
                      })}
                    >
                      {sendRequestMutation.isPending
                        ? <ActivityIndicator color={C.bg} />
                        : <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.bg }}>Send Friend Request</Text>}
                    </Pressable>
                    <Pressable onPress={() => setModalTab("invite")} style={{ marginTop: 14, alignItems: "center" }}>
                      <Text style={{ fontFamily: "Sora", fontSize: 12, color: muted }}>
                        Not on Balunce yet? <Text style={{ color: LIME, fontFamily: "Sora-SemiBold" }}>Send an invite →</Text>
                      </Text>
                    </Pressable>
                  </>
                )}
              </>
            )}

            {/* ── INVITE tab ── */}
            {modalTab === "invite" && (
              <>
                {inviteSent ? (
                  /* Success state */
                  <View style={{ alignItems: "center", paddingVertical: 24, gap: 12 }}>
                    <View style={{
                      width: 64, height: 64, borderRadius: 32,
                      backgroundColor: C.card, borderWidth: 1.5, borderColor: C.text,
                      alignItems: "center", justifyContent: "center",
                    }}>
                      <Send size={28} color={C.text} />
                    </View>
                    <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 18, color: C.text }}>Invitation sent!</Text>
                    <Text style={{ fontFamily: "Sora", fontSize: 13, color: muted, textAlign: "center" }}>
                      Your invite was sent to {inviteContact}.
                      They'll get a link to join Balunce.
                    </Text>
                    <Pressable
                      onPress={() => { setInviteContact(""); setInviteNote(""); setInviteSent(false); }}
                      style={({ pressed }) => ({
                        backgroundColor: C.card, borderRadius: 14, paddingVertical: 12, paddingHorizontal: 24,
                        borderWidth: 1, borderColor: border, marginTop: 8,
                        opacity: pressed ? 0.7 : 1,
                      })}
                    >
                      <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: text }}>Send another</Text>
                    </Pressable>
                  </View>
                ) : (
                  <>
                    <Text style={{ fontFamily: "Sora", fontSize: 13, color: muted, marginBottom: 14 }}>
                      Invite someone who isn't on Balunce yet. They'll receive a link to create an account.
                    </Text>

                    {/* Email / SMS toggle */}
                    <View style={{
                      flexDirection: "row", gap: 10, marginBottom: 16,
                    }}>
                      {(["email", "sms"] as const).map(m => {
                        const selected = inviteMethod === m;
                        const Icon = m === "email" ? Mail : Smartphone;
                        return (
                          <Pressable
                            key={m}
                            onPress={() => { setInviteMethod(m); setInviteContact(""); setInviteError(""); }}
                            style={({ pressed }) => ({
                              flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center",
                              gap: 7, paddingVertical: 11, borderRadius: 14,
                              backgroundColor: selected ? C.line : C.card,
                              borderWidth: 1.5, borderColor: selected ? C.text2 : border,
                              opacity: pressed ? 0.8 : 1,
                            })}
                          >
                            <Icon size={15} color={selected ? C.text2 : muted} />
                            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: selected ? C.text2 : muted }}>
                              {m === "email" ? "Email" : "Text (SMS)"}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>

                    {/* Contact input */}
                    <TextInput
                      value={inviteContact}
                      onChangeText={t => { setInviteContact(t); setInviteError(""); }}
                      placeholder={inviteMethod === "email" ? "friend@email.com" : "555-867-5309"}
                      placeholderTextColor={C.faint}
                      autoCapitalize="none"
                      keyboardType={inviteMethod === "email" ? "email-address" : "phone-pad"}
                      style={{
                        backgroundColor: C.card, borderRadius: 14, padding: 14,
                        fontFamily: "Sora", fontSize: 15, color: text,
                        borderWidth: 1, borderColor: inviteError ? C.danger : border, marginBottom: 8,
                      }}
                    />

                    {/* Personal note */}
                    <TextInput
                      value={inviteNote}
                      onChangeText={setInviteNote}
                      placeholder="Add a personal note… (optional)"
                      placeholderTextColor={C.faint}
                      multiline
                      maxLength={280}
                      style={{
                        backgroundColor: C.card, borderRadius: 14, padding: 14,
                        fontFamily: "Sora", fontSize: 14, color: text,
                        borderWidth: 1, borderColor: border, marginBottom: 8,
                        minHeight: 72, textAlignVertical: "top",
                      }}
                    />
                    <Text style={{ fontFamily: "Sora", fontSize: 11, color: muted, textAlign: "right", marginBottom: 12 }}>
                      {inviteNote.length}/280
                    </Text>

                    {inviteError ? (
                      <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.danger, marginBottom: 10 }}>{inviteError}</Text>
                    ) : null}

                    <Pressable
                      disabled={sendInviteMutation.isPending}
                      onPress={() => {
                        const contact = inviteContact.trim();
                        if (!contact) { setInviteError(`Enter a${inviteMethod === "email" ? "n email address" : " phone number"}`); return; }
                        sendInviteMutation.mutate({
                          method: inviteMethod,
                          contact,
                          personalNote: inviteNote.trim() || undefined,
                        });
                      }}
                      style={({ pressed }) => ({
                        backgroundColor: LIME, borderRadius: 14, paddingVertical: 16,
                        flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
                        opacity: pressed || sendInviteMutation.isPending ? 0.7 : 1,
                      })}
                    >
                      {sendInviteMutation.isPending
                        ? <ActivityIndicator color={C.bg} />
                        : <>
                            <Send size={16} color={C.bg} />
                            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.bg }}>
                              Send {inviteMethod === "email" ? "Email" : "Text"} Invite
                            </Text>
                          </>}
                    </Pressable>
                  </>
                )}
              </>
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>

    </SafeAreaView>
  );
}
