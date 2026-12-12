/**
 * Your data: start fresh (moves your history into an archive) and the list of
 * archives, each of which can be looked through, downloaded, restored or
 * deleted for good.
 */
import { useState } from "react";
import { View, Text, ScrollView, Pressable, Platform, ActivityIndicator, Alert, TextInput } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, Archive, Download, RotateCcw, Trash2, Sparkles, Mail } from "lucide-react-native";
import { apiRequest, getToken, API_BASE, clearToken } from "@/lib/api";
import { todayStr } from "@/lib/utils";
import { C, inkA } from "@/lib/theme";

interface Summary {
  firstDate: string | null; lastDate: string | null;
  workouts: number; volumeLbs: number; foodDays: number; weighIns: number;
  startWeightLbs: number | null; startWeightDate: string | null;
  endWeightLbs: number | null; endWeightDate: string | null;
  photos: number; badges: number; goals: number;
  topLifts: { name: string; bestLbs: number; sessions: number }[];
}
interface DataArchive { id: number; createdAt: string; summary: Summary }

const fmtDay = (ymd: string | null, year = true) => ymd
  ? new Date(ymd.slice(0, 10) + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", ...(year ? { year: "numeric" } : {}) })
  : "—";

const ARCHIVED = ["Workouts and lifts", "Food log, water and supplements", "Weigh-ins and progress photos", "Goals and badges", "Coach plans and check-ins", "Steps, sleep, runs and past to-dos"];
const KEPT = ["Your profile, friends and messages", "Routines and custom exercises", "Saved meals and custom foods", "Calorie and macro targets", "Settings and daily goals"];

async function downloadArchive(a: DataArchive) {
  if (Platform.OS !== "web") {
    Alert.alert("Download on the website", "Open Balunce in a web browser to download your archive.");
    return;
  }
  const token = await getToken();
  const res = await fetch(`${API_BASE}/api/archives/${a.id}/download`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) throw new Error("Couldn't download the archive.");
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `balunce-archive-${a.createdAt.slice(0, 10)}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <View style={{ width: "33.33%", paddingVertical: 8 }}>
      <Text style={{ fontFamily: "Sora-Bold", fontSize: 18, color: C.text }}>{value}</Text>
      <Text style={{ fontFamily: "Sora", fontSize: 11, color: C.muted, marginTop: 1 }}>{label}</Text>
    </View>
  );
}

function SmallButton({ icon: Icon, label, onPress, danger, busy }: { icon: any; label: string; onPress: () => void; danger?: boolean; busy?: boolean }) {
  const color = danger ? C.danger : C.text;
  return (
    <Pressable onPress={onPress} disabled={busy} hitSlop={4}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: danger ? "rgba(239,68,68,0.35)" : inkA(0.15), opacity: pressed || busy ? 0.6 : 1 })}>
      {busy ? <ActivityIndicator size="small" color={color} style={{ transform: [{ scale: 0.7 }] }} /> : <Icon size={14} color={color} />}
      <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color }}>{label}</Text>
    </Pressable>
  );
}

function ArchiveCard({ a, onRestore, onDelete, restoring, deleting }: {
  a: DataArchive; onRestore: () => void; onDelete: () => void; restoring: boolean; deleting: boolean;
}) {
  const s = a.summary;
  const [confirm, setConfirm] = useState<"restore" | "delete" | null>(null);
  const [downloading, setDownloading] = useState(false);
  const weight = s.startWeightLbs != null && s.endWeightLbs != null
    ? `${s.startWeightLbs} → ${s.endWeightLbs} lb` : null;
  return (
    <View style={{ backgroundColor: C.card, borderRadius: 18, padding: 16, marginTop: 12 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Archive size={16} color={C.text} />
        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text, flex: 1 }}>Archived {fmtDay(a.createdAt)}</Text>
      </View>
      <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, marginTop: 4 }}>
        {s.firstDate ? `${fmtDay(s.firstDate)} – ${fmtDay(s.lastDate)}` : "No dated entries"}
      </Text>

      <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 8 }}>
        <Stat value={s.workouts.toLocaleString()} label="workouts" />
        <Stat value={s.foodDays.toLocaleString()} label="days of food" />
        <Stat value={s.weighIns.toLocaleString()} label="weigh-ins" />
        <Stat value={s.volumeLbs >= 10_000 ? `${Math.round(s.volumeLbs / 1000)}k` : s.volumeLbs.toLocaleString()} label="lb lifted" />
        <Stat value={s.photos.toLocaleString()} label="photos" />
        <Stat value={s.badges.toLocaleString()} label="badges" />
      </View>
      {weight && (
        <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.text2, marginTop: 4 }}>
          Weight {weight} ({fmtDay(s.startWeightDate, false)} – {fmtDay(s.endWeightDate, false)})
        </Text>
      )}
      {s.topLifts.length > 0 && (
        <View style={{ marginTop: 10, gap: 4 }}>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 10, color: C.muted, letterSpacing: 0.6 }}>BEST LIFTS</Text>
          {s.topLifts.slice(0, 5).map(l => (
            <View key={l.name} style={{ flexDirection: "row" }}>
              <Text numberOfLines={1} style={{ fontFamily: "Sora", fontSize: 12, color: C.text, flex: 1 }}>{l.name}</Text>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: C.text }}>{l.bestLbs} lb</Text>
            </View>
          ))}
        </View>
      )}

      {confirm ? (
        <View style={{ marginTop: 14, padding: 12, borderRadius: 14, backgroundColor: confirm === "delete" ? "rgba(239,68,68,0.08)" : inkA(0.05) }}>
          <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.text, lineHeight: 18 }}>
            {confirm === "restore"
              ? "Put this history back? Anything you've logged since stays. Where both have the same day, your newer entry is kept."
              : "Delete this archive for good? It can't be undone. Download it first if you might want it later."}
          </Text>
          <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
            <SmallButton icon={confirm === "restore" ? RotateCcw : Trash2} danger={confirm === "delete"}
              label={confirm === "restore" ? "Yes, restore" : "Delete for good"} busy={restoring || deleting}
              onPress={() => (confirm === "restore" ? onRestore() : onDelete())} />
            <Pressable onPress={() => setConfirm(null)} style={{ paddingHorizontal: 12, paddingVertical: 8 }}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: C.muted }}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 14 }}>
          <SmallButton icon={Download} label="Download" busy={downloading}
            onPress={async () => {
              setDownloading(true);
              try { await downloadArchive(a); } catch (e: any) { Alert.alert("Download failed", e?.message ?? "Please try again."); }
              finally { setDownloading(false); }
            }} />
          <SmallButton icon={RotateCcw} label="Restore" onPress={() => setConfirm("restore")} />
          <SmallButton icon={Trash2} label="Delete" danger onPress={() => setConfirm("delete")} />
        </View>
      )}
    </View>
  );
}

export default function YourDataScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const back = () => (router.canGoBack() ? router.back() : router.replace("/(tabs)/settings"));
  const [confirmFresh, setConfirmFresh] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [password, setPassword] = useState("");

  const { data: archives = [], isLoading } = useQuery<DataArchive[]>({
    queryKey: ["/api/archives"],
    queryFn: () => apiRequest("GET", "/api/archives"),
  });

  // Everything else on screen changes too: refetch it all
  const refreshAll = () => qc.invalidateQueries();

  const fresh = useMutation({
    mutationFn: () => apiRequest<DataArchive>("POST", "/api/archives", { confirm: true, today: todayStr() }, 120_000),
    onSuccess: () => { setConfirmFresh(false); setError(null); setMessage("Fresh start done. Your history is saved in the archive below."); refreshAll(); },
    onError: (e: any) => setError(e?.message ?? "Couldn't start fresh."),
  });
  const restore = useMutation({
    mutationFn: (id: number) => apiRequest("POST", `/api/archives/${id}/restore`, undefined, 120_000),
    onSuccess: () => { setError(null); setMessage("Restored. Your history is back."); refreshAll(); },
    onError: (e: any) => setError(e?.message ?? "Couldn't restore."),
  });
  const remove = useMutation({
    mutationFn: (id: number) => apiRequest("DELETE", `/api/archives/${id}`),
    onSuccess: () => { setError(null); setMessage("Archive deleted."); qc.invalidateQueries({ queryKey: ["/api/archives"] }); },
    onError: (e: any) => setError(e?.message ?? "Couldn't delete."),
  });

  // Sign-in email
  const { data: me } = useQuery<{ email: string }>({
    queryKey: ["/api/auth/me-mobile"],
    queryFn: () => apiRequest("GET", "/api/auth/me-mobile"),
  });
  const [editingEmail, setEditingEmail] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [emailPassword, setEmailPassword] = useState("");
  const [emailDone, setEmailDone] = useState<string | null>(null);
  const changeEmail = useMutation({
    mutationFn: () => apiRequest<{ email: string }>("POST", "/api/account/email", { email: newEmail.trim(), password: emailPassword }, 30_000),
    onSuccess: (updated) => {
      qc.setQueryData(["/api/auth/me-mobile"], (old: any) => ({ ...(old ?? {}), ...updated }));
      setEmailDone(`Your sign-in email is now ${updated.email}.`);
      setEditingEmail(false); setNewEmail(""); setEmailPassword("");
    },
  });

  const deleteAccount = useMutation({
    mutationFn: () => apiRequest("POST", "/api/account/delete", { password }, 120_000),
    onSuccess: async () => { await clearToken(); qc.clear(); router.replace("/login" as any); },
  });

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top"]}>
      <ScrollView contentContainerStyle={{ padding: 22, paddingBottom: 60, width: "100%", maxWidth: 560, alignSelf: "center" }}>
        <Pressable onPress={back} hitSlop={10} accessibilityLabel="Back" style={{ marginLeft: -6, marginBottom: 14, width: 32, height: 32, justifyContent: "center" }}>
          <ChevronLeft size={24} color={C.text} strokeWidth={1.75} />
        </Pressable>
        <Text style={{ fontFamily: "Sora-Bold", fontSize: 28, color: C.text, letterSpacing: -0.8 }}>Your data</Text>
        <Text style={{ fontFamily: "Sora", fontSize: 14, color: C.text2, lineHeight: 21, marginTop: 8 }}>
          Start over from zero whenever you like. Nothing is thrown away: your history goes into an archive you can look back at, download or restore.
        </Text>

        {message && <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: C.text, marginTop: 16 }}>{message}</Text>}
        {error && <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: C.danger, marginTop: 16 }}>{error}</Text>}

        {/* Fresh start */}
        <View style={{ backgroundColor: C.card, borderRadius: 18, padding: 16, marginTop: 20 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Sparkles size={16} color={C.text} />
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text }}>Fresh start</Text>
          </View>
          <View style={{ flexDirection: "row", gap: 16, marginTop: 12 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 10, color: C.muted, letterSpacing: 0.6, marginBottom: 6 }}>MOVES TO THE ARCHIVE</Text>
              {ARCHIVED.map(t => <Text key={t} style={{ fontFamily: "Sora", fontSize: 12, color: C.text, lineHeight: 19 }}>· {t}</Text>)}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 10, color: C.muted, letterSpacing: 0.6, marginBottom: 6 }}>STAYS</Text>
              {KEPT.map(t => <Text key={t} style={{ fontFamily: "Sora", fontSize: 12, color: C.text, lineHeight: 19 }}>· {t}</Text>)}
            </View>
          </View>
          {confirmFresh ? (
            <View style={{ marginTop: 14, padding: 12, borderRadius: 14, backgroundColor: inkA(0.05) }}>
              <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.text, lineHeight: 18 }}>
                Your app will look brand new: streaks, badges, points and charts start from zero. You can restore everything from the archive later.
              </Text>
              <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
                <Pressable onPress={() => fresh.mutate()} disabled={fresh.isPending}
                  style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: C.text, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 9, opacity: pressed || fresh.isPending ? 0.7 : 1 })}>
                  {fresh.isPending && <ActivityIndicator size="small" color={C.bg} style={{ transform: [{ scale: 0.7 }] }} />}
                  <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.bg }}>{fresh.isPending ? "Archiving…" : "Yes, start fresh"}</Text>
                </Pressable>
                <Pressable onPress={() => setConfirmFresh(false)} style={{ paddingHorizontal: 12, paddingVertical: 9 }}>
                  <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.muted }}>Cancel</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <Pressable onPress={() => { setMessage(null); setError(null); setConfirmFresh(true); }}
              style={({ pressed }) => ({ alignSelf: "flex-start", marginTop: 14, backgroundColor: C.text, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 9, opacity: pressed ? 0.8 : 1 })}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.bg }}>Start fresh</Text>
            </Pressable>
          )}
        </View>

        {/* Archives */}
        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: C.muted, letterSpacing: 0.8, marginTop: 28 }}>ARCHIVES</Text>
        {isLoading ? (
          <ActivityIndicator color={C.muted} style={{ marginTop: 16 }} />
        ) : archives.length === 0 ? (
          <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.muted, marginTop: 8 }}>No archives yet. They appear here after a fresh start.</Text>
        ) : archives.map(a => (
          <ArchiveCard key={a.id} a={a}
            restoring={restore.isPending && restore.variables === a.id}
            deleting={remove.isPending && remove.variables === a.id}
            onRestore={() => restore.mutate(a.id)}
            onDelete={() => remove.mutate(a.id)} />
        ))}

        {/* Sign-in email */}
        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: C.muted, letterSpacing: 0.8, marginTop: 36 }}>SIGN-IN EMAIL</Text>
        <View style={{ backgroundColor: C.card, borderRadius: 18, padding: 16, marginTop: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Mail size={16} color={C.text} strokeWidth={1.5} />
            <Text selectable style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.text, flex: 1 }}>{me?.email ?? "…"}</Text>
          </View>
          <Text style={{ fontFamily: "Sora", fontSize: 12.5, color: C.text2, lineHeight: 19, marginTop: 8 }}>
            This is the address you sign in with, and where password reset links go.
          </Text>
          {emailDone && !editingEmail ? <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: C.text, marginTop: 10 }}>{emailDone}</Text> : null}
          {editingEmail ? (
            <View style={{ marginTop: 14, gap: 10 }}>
              <TextInput value={newEmail} onChangeText={setNewEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" placeholder="New email address" placeholderTextColor={C.muted}
                accessibilityLabel="New email address" style={{ fontFamily: "Sora", fontSize: 15, color: C.text, backgroundColor: inkA(0.06), borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, outlineStyle: "none" } as any} />
              <TextInput value={emailPassword} onChangeText={setEmailPassword} secureTextEntry autoCapitalize="none" placeholder="Your current password" placeholderTextColor={C.muted}
                accessibilityLabel="Current password" style={{ fontFamily: "Sora", fontSize: 15, color: C.text, backgroundColor: inkA(0.06), borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, outlineStyle: "none" } as any} />
              {changeEmail.isError ? <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.danger }}>{(changeEmail.error as any)?.message ?? "Couldn't change your email."}</Text> : null}
              <View style={{ flexDirection: "row", gap: 10, alignItems: "center" }}>
                <Pressable onPress={() => changeEmail.mutate()} disabled={!newEmail.trim() || !emailPassword || changeEmail.isPending}
                  style={({ pressed }) => ({ backgroundColor: C.text, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 10, opacity: !newEmail.trim() || !emailPassword || changeEmail.isPending ? 0.5 : pressed ? 0.8 : 1 })}>
                  {changeEmail.isPending ? <ActivityIndicator color={C.bg} /> : <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13.5, color: C.bg }}>Save email</Text>}
                </Pressable>
                <Pressable onPress={() => { setEditingEmail(false); setNewEmail(""); setEmailPassword(""); changeEmail.reset(); }} style={{ paddingHorizontal: 12, paddingVertical: 9 }}>
                  <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.muted }}>Cancel</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <Pressable onPress={() => { setEmailDone(null); changeEmail.reset(); setEditingEmail(true); }}
              style={({ pressed }) => ({ alignSelf: "flex-start", marginTop: 14, borderRadius: 999, borderWidth: 1, borderColor: inkA(0.15), paddingHorizontal: 16, paddingVertical: 9, opacity: pressed ? 0.8 : 1 })}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text }}>Change email</Text>
            </Pressable>
          )}
        </View>

        {/* Delete account */}
        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: C.muted, letterSpacing: 0.8, marginTop: 36 }}>DELETE ACCOUNT</Text>
        <View style={{ borderRadius: 18, borderWidth: 1, borderColor: inkA(0.12), padding: 16, marginTop: 8 }}>
          <Text style={{ fontFamily: "Sora", fontSize: 13.5, color: C.text2, lineHeight: 20 }}>
            Permanently delete your account and everything in it: workouts, food, photos, recipes, pantry, posts and messages. This can't be undone. Download any archive you want to keep first.
          </Text>
          {deleting ? (
            <View style={{ marginTop: 14, gap: 10 }}>
              <TextInput value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" placeholder="Enter your password to confirm" placeholderTextColor={C.muted}
                accessibilityLabel="Password" style={{ fontFamily: "Sora", fontSize: 15, color: C.text, backgroundColor: inkA(0.06), borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, outlineStyle: "none" } as any} />
              {deleteAccount.isError ? <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.danger }}>{(deleteAccount.error as any)?.message ?? "Couldn't delete your account."}</Text> : null}
              <View style={{ flexDirection: "row", gap: 10, alignItems: "center" }}>
                <Pressable onPress={() => deleteAccount.mutate()} disabled={!password || deleteAccount.isPending}
                  style={({ pressed }) => ({ backgroundColor: C.danger, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 10, opacity: !password || deleteAccount.isPending ? 0.5 : pressed ? 0.8 : 1 })}>
                  {deleteAccount.isPending ? <ActivityIndicator color="#fff" /> : <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13.5, color: "#fff" }}>Delete my account</Text>}
                </Pressable>
                <Pressable onPress={() => { setDeleting(false); setPassword(""); deleteAccount.reset(); }} style={{ paddingHorizontal: 12, paddingVertical: 9 }}>
                  <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.muted }}>Cancel</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <Pressable onPress={() => { setMessage(null); setError(null); deleteAccount.reset(); setDeleting(true); }}
              style={({ pressed }) => ({ alignSelf: "flex-start", marginTop: 14, borderRadius: 999, borderWidth: 1.5, borderColor: C.danger, paddingHorizontal: 16, paddingVertical: 9, opacity: pressed ? 0.8 : 1 })}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.danger }}>Delete account</Text>
            </Pressable>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
