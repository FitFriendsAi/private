// Shared pieces for friends, followers, profile and chat screens.
import { View, Text, Image, Pressable, Platform, Alert, ActivityIndicator, Linking } from "react-native";
import { Link2 } from "lucide-react-native";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import * as ImagePicker from "expo-image-picker";
import { apiRequest, API_BASE } from "@/lib/api";
import { C } from "@/lib/theme";

export interface Person {
  id: number;
  name: string;
  avatarUrl?: string | null;
  initials?: string;
  color?: string;
  bio?: string | null;
  username?: string | null;
}

export interface FollowPerson extends Person {
  streak: number;
  workouts: number;
  iFollow: "none" | "requested" | "following";
  followsMe: boolean;
  requestId?: number;
}

export interface Me {
  id: number;
  email: string;
  name: string;
  username: string | null;
  bio: string | null;
  website: string | null;
  avatarUrl: string | null;
  coverUrl: string | null;
  /** Can review reports */
  isAdmin?: boolean;
}

export const photoUri = (url?: string | null) => (url ? `${API_BASE}${url}` : null);

export function useMe() {
  return useQuery<Me>({ queryKey: ["/api/auth/me-mobile"], queryFn: () => apiRequest("GET", "/api/auth/me-mobile") });
}

export function useFollows() {
  return useQuery<{ followers: FollowPerson[]; following: FollowPerson[]; requests: FollowPerson[]; sent?: number[] }>({
    queryKey: ["/api/follows"],
    queryFn: () => apiRequest("GET", "/api/follows"),
  });
}

/** Total unread messages, for badges. Checks every 30 s. */
export function useUnreadCount() {
  const { data = [] } = useQuery<any[]>({
    queryKey: ["/api/messages"],
    queryFn: () => apiRequest("GET", "/api/messages"),
    refetchInterval: 30_000,
  });
  return data.reduce((n, c) => n + (c.unread ?? 0), 0);
}

/** Follow / unfollow / approve / remove, refreshing every list that shows follow state. */
export function useFollowActions() {
  const qc = useQueryClient();
  const refresh = () => {
    for (const key of ["/api/follows", "/api/friends", "/api/friends/requests", "/api/users/search", "/api/friends/leaderboard"]) {
      qc.invalidateQueries({ queryKey: [key] });
    }
  };
  const fail = (e: any) => Alert.alert("Something went wrong", e?.message ?? "Please try again.");
  const opts = { onSuccess: refresh, onError: fail };
  return {
    follow:   useMutation({ mutationFn: (id: number) => apiRequest("POST", `/api/follows/${id}`), ...opts }),
    unfollow: useMutation({ mutationFn: (id: number) => apiRequest("DELETE", `/api/follows/${id}`), ...opts }),
    approve:  useMutation({ mutationFn: (requestId: number) => apiRequest("PATCH", `/api/friends/${requestId}/accept`), ...opts }),
    remove:   useMutation({ mutationFn: (id: number) => apiRequest("DELETE", `/api/followers/${id}`), ...opts }),
  };
}

const initialOf = (p: Person) => p.initials ?? (p.name?.[0] ?? "?").toUpperCase();

/** Round by default; `square` gives rounded corners (the big profile photo). */
export function PersonAvatar({ person, size = 44, square }: { person: Person; size?: number; square?: boolean }) {
  const uri = photoUri(person.avatarUrl);
  const radius = square ? Math.round(size * 0.16) : size / 2;
  if (uri) {
    return <Image source={{ uri }} style={{ width: size, height: size, borderRadius: radius, backgroundColor: C.card }} />;
  }
  return (
    <View style={{ width: size, height: size, borderRadius: radius, backgroundColor: person.color ?? C.text, alignItems: "center", justifyContent: "center" }}>
      <Text style={{ fontFamily: "Sora-Bold", fontSize: size * 0.38, color: C.bg }}>{initialOf(person)}</Text>
    </View>
  );
}

/** Black "Follow" when you can follow; outlined when you already do or have asked. */
export function FollowButton({ state, followsMe, onPress, busy, compact }: {
  state: "none" | "requested" | "following";
  followsMe?: boolean;
  onPress: () => void;
  busy?: boolean;
  compact?: boolean;
}) {
  const solid = state === "none";
  const label = state === "following" ? "Following" : state === "requested" ? "Requested" : followsMe ? "Follow back" : "Follow";
  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      style={({ pressed }) => ({
        minWidth: compact ? 84 : 104, paddingHorizontal: 14, height: compact ? 32 : 36, borderRadius: 999,
        alignItems: "center", justifyContent: "center",
        backgroundColor: solid ? C.text : "transparent",
        borderWidth: solid ? 0 : 1, borderColor: C.line,
        opacity: pressed || busy ? 0.6 : 1,
      })}
    >
      {busy ? <ActivityIndicator size="small" color={solid ? C.bg : C.text} /> : (
        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: solid ? C.bg : state === "requested" ? C.muted : C.text }}>{label}</Text>
      )}
    </Pressable>
  );
}

/** Ask, then unfollow — removing access to their stats shouldn't be a single mis-tap. */
export function confirmUnfollow(name: string, onYes: () => void) {
  const msg = `Stop following ${name}? You'll no longer see their workouts and progress.`;
  if (Platform.OS === "web") {
    if (window.confirm(msg)) onYes();
  } else {
    Alert.alert("Unfollow", msg, [{ text: "Cancel", style: "cancel" }, { text: "Unfollow", style: "destructive", onPress: onYes }]);
  }
}

/** Scale an image (data URL) so its longest side is at most `max` px. Web only; elsewhere returns it unchanged. */
export async function shrink(dataUrl: string, max: number): Promise<string> {
  if (Platform.OS !== "web" || typeof document === "undefined") return dataUrl;
  const img = new (window as any).Image() as HTMLImageElement;
  await new Promise<void>((ok, bad) => { img.onload = () => ok(); img.onerror = () => bad(new Error("Couldn't read that image")); img.src = dataUrl; });
  const scale = Math.min(1, max / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.82);
}

/** Let the user choose a photo; returns a small JPEG data URL, or null if they cancelled. */
export async function pickPhoto(kind: "avatar" | "cover" | "meal"): Promise<string | null> {
  if (Platform.OS !== "web") {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") {
      Alert.alert("Permission needed", "Allow photo library access to choose a photo.");
      return null;
    }
  }
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ImagePicker.MediaTypeOptions.Images,
    allowsEditing: Platform.OS !== "web",
    aspect: kind === "avatar" ? [1, 1] : kind === "meal" ? [4, 3] : [16, 9],
    quality: Platform.OS === "web" ? 1 : 0.5,
    base64: true,
  });
  const asset = result.canceled ? null : result.assets[0];
  if (!asset) return null;
  const raw = asset.uri.startsWith("data:") ? asset.uri : asset.base64 ? `data:${asset.mimeType ?? "image/jpeg"};base64,${asset.base64}` : null;
  if (!raw) return null;
  return shrink(raw, kind === "avatar" ? 480 : kind === "meal" ? 1100 : 1400);
}

/** "https://www.example.com/me" → "example.com/me" for display */
export const prettyUrl = (url: string) => url.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/$/, "");

/** Website link that opens in a new tab / the browser */
export function WebsiteLink({ url, size = 13 }: { url: string; size?: number }) {
  return (
    <Pressable onPress={() => Linking.openURL(url)} hitSlop={6} style={{ flexDirection: "row", alignItems: "center", gap: 5, alignSelf: "flex-start" }}
      accessibilityRole="link" accessibilityLabel={`Website ${prettyUrl(url)}`}>
      <Link2 size={size} color={C.text} />
      <Text style={{ fontFamily: "Sora-Medium", fontSize: size, color: C.text, textDecorationLine: "underline" }} numberOfLines={1}>{prettyUrl(url)}</Text>
    </Pressable>
  );
}

export function timeAgo(when: string | Date): string {
  const d = new Date(when);
  const mins = Math.floor((Date.now() - d.getTime()) / 60_000);
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d`;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
