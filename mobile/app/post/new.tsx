/** Write a post (text and up to 4 photos), and choose what gets shared automatically. */
import { useState } from "react";
import { View, Text, Pressable, TextInput, ScrollView, Image, ActivityIndicator, Platform, Alert, Switch, KeyboardAvoidingView } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as ImagePicker from "expo-image-picker";
import { X, ImagePlus, Dumbbell, Award, Trophy, Globe, Users } from "lucide-react-native";
import { apiRequest } from "@/lib/api";
import { C, inkA } from "@/lib/theme";
import { FEED_KEY } from "@/lib/posts";
import { shrink, useMe, PersonAvatar } from "@/components/social";
import { MAX_BODY, MAX_PHOTOS, type Audience, type AutoPostPrefs, type FeedPost } from "@shared/posts";

async function pickPhotos(room: number): Promise<string[]> {
  if (Platform.OS !== "web") {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") { Alert.alert("Permission needed", "Allow photo library access to add photos."); return []; }
  }
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ImagePicker.MediaTypeOptions.Images,
    allowsMultipleSelection: true,
    selectionLimit: room,
    quality: Platform.OS === "web" ? 1 : 0.45,
    base64: true,
  });
  if (result.canceled) return [];
  const out: string[] = [];
  for (const a of result.assets.slice(0, room)) {
    const raw = a.uri.startsWith("data:") ? a.uri : a.base64 ? `data:${a.mimeType ?? "image/jpeg"};base64,${a.base64}` : null;
    if (raw) out.push(await shrink(raw, 1440));
  }
  return out;
}

const AUTO = [
  { key: "workouts" as const, icon: Dumbbell, title: "Finished workouts", sub: "With any new bests" },
  { key: "badges" as const, icon: Award, title: "New badges", sub: "When you earn one" },
  { key: "challenges" as const, icon: Trophy, title: "Challenge wins", sub: "First place or a team goal reached" },
];

export default function NewPost() {
  const router = useRouter();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const [body, setBody] = useState("");
  const [photos, setPhotos] = useState<string[]>([]);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState("");
  const [audience, setAudience] = useState<Audience>("everyone");
  const prefs = useQuery<AutoPostPrefs>({ queryKey: ["/api/post-prefs"], queryFn: () => apiRequest("GET", "/api/post-prefs") });
  const setPref = useMutation({
    mutationFn: (p: Partial<AutoPostPrefs>) => apiRequest<AutoPostPrefs>("PATCH", "/api/post-prefs", p),
    onMutate: (p) => qc.setQueryData<AutoPostPrefs>(["/api/post-prefs"], old => (old ? { ...old, ...p } : old)),
    onSettled: () => qc.invalidateQueries({ queryKey: ["/api/post-prefs"] }),
  });

  const post = useMutation({
    mutationFn: () => apiRequest<FeedPost>("POST", "/api/posts", { body, photos, audience }, 60_000),
    onSuccess: (p) => {
      qc.setQueryData<FeedPost[]>([FEED_KEY], old => [p, ...(old ?? [])]);
      qc.invalidateQueries({ queryKey: [FEED_KEY, "everyone"] });
      qc.invalidateQueries({ queryKey: [FEED_KEY, "author"] });
      close();
    },
    onError: (e: Error) => setError(e.message),
  });

  const close = () => (router.canGoBack() ? router.back() : router.replace("/(tabs)/friends" as any));
  const add = async () => {
    setPicking(true); setError("");
    try { const more = await pickPhotos(MAX_PHOTOS - photos.length); setPhotos(p => [...p, ...more].slice(0, MAX_PHOTOS)); }
    catch (e: any) { setError(e?.message ?? "Couldn't add that photo."); }
    finally { setPicking(false); }
  };
  const canPost = (body.trim().length > 0 || photos.length > 0) && !post.isPending;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top", "bottom"]}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 10, gap: 12 }}>
          <Pressable onPress={close} hitSlop={10} accessibilityLabel="Cancel"><X size={24} color={C.text} /></Pressable>
          <Text style={{ flex: 1, fontFamily: "Sora-Bold", fontSize: 18, color: C.text }}>New post</Text>
          <Pressable onPress={() => post.mutate()} disabled={!canPost}
            style={({ pressed }) => ({ backgroundColor: C.text, borderRadius: 999, paddingHorizontal: 20, paddingVertical: 10, opacity: !canPost ? 0.3 : pressed ? 0.8 : 1 })}>
            {post.isPending ? <ActivityIndicator color={C.bg} size="small" /> : <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.bg }}>Post</Text>}
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={{ padding: 16, gap: 18 }} keyboardShouldPersistTaps="handled">
          <View style={{ flexDirection: "row", gap: 12 }}>
            {me && <PersonAvatar person={me} size={40} />}
            <TextInput value={body} onChangeText={setBody} placeholder="How did training go?" placeholderTextColor={C.muted}
              multiline maxLength={MAX_BODY} autoFocus
              style={{ flex: 1, minHeight: 110, fontFamily: "Sora", fontSize: 16, lineHeight: 23, color: C.text, textAlignVertical: "top", paddingTop: 8 }} />
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
            {photos.map((p, i) => (
              <View key={i} style={{ width: 120, height: 150, borderRadius: 14, overflow: "hidden", backgroundColor: C.card }}>
                <Image source={{ uri: p }} style={{ width: "100%", height: "100%" }} resizeMode="cover" />
                <Pressable onPress={() => setPhotos(ps => ps.filter((_, j) => j !== i))} hitSlop={6} accessibilityLabel="Remove photo"
                  style={{ position: "absolute", top: 6, right: 6, width: 26, height: 26, borderRadius: 13, backgroundColor: "rgba(0,0,0,0.6)", alignItems: "center", justifyContent: "center" }}>
                  <X size={14} color="#fff" />
                </Pressable>
              </View>
            ))}
            {photos.length < MAX_PHOTOS && (
              <Pressable onPress={add} disabled={picking}
                style={({ pressed }) => ({ width: 120, height: 150, borderRadius: 14, borderWidth: 1.5, borderStyle: "dashed", borderColor: C.line, alignItems: "center", justifyContent: "center", gap: 6, opacity: pressed ? 0.7 : 1 })}>
                {picking ? <ActivityIndicator color={C.text} /> : <ImagePlus size={24} color={C.text2} />}
                <Text style={{ fontFamily: "Sora-Medium", fontSize: 12, color: C.text2 }}>{photos.length ? "Add more" : "Add photos"}</Text>
                <Text style={{ fontFamily: "Sora", fontSize: 10, color: C.muted }}>{photos.length}/{MAX_PHOTOS}</Text>
              </Pressable>
            )}
          </ScrollView>

          {error ? <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: C.danger }}>{error}</Text> : null}
          <View style={{ gap: 8 }}>
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text }}>Who can see this</Text>
            <AudienceToggle value={audience} onChange={setAudience} />
            <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted }}>
              {audience === "everyone" ? "Anyone on Balunce, in the Everyone feed and on your profile." : "Only people who follow you."}
            </Text>
          </View>

          <View style={{ backgroundColor: C.card, borderRadius: 20, borderWidth: 1, borderColor: C.line, padding: 16, gap: 4, marginTop: 6 }}>
            <Text style={{ fontFamily: "Sora-Bold", fontSize: 15, color: C.text }}>Share automatically</Text>
            <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, marginBottom: 8 }}>Posted for you. Delete any of them anytime.</Text>
            {AUTO.map(a => (
              <View key={a.key} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 }}>
                <View style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: inkA(0.06), alignItems: "center", justifyContent: "center" }}>
                  <a.icon size={16} color={C.text} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text }}>{a.title}</Text>
                  <Text style={{ fontFamily: "Sora", fontSize: 11, color: C.muted }}>{a.sub}</Text>
                </View>
                <Switch value={prefs.data?.[a.key] ?? true} disabled={!prefs.data}
                  onValueChange={v => setPref.mutate({ [a.key]: v })}
                  trackColor={{ true: C.text, false: C.line }} thumbColor={C.bg} {...(Platform.OS === "web" ? { activeThumbColor: C.bg } as any : {})} />
              </View>
            ))}
            <View style={{ borderTopWidth: 1, borderTopColor: C.line, marginTop: 6, paddingTop: 12, gap: 8 }}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text }}>Who sees automatic posts</Text>
              <AudienceToggle value={prefs.data?.audience ?? "followers"} disabled={!prefs.data}
                onChange={a => setPref.mutate({ audience: a })} />
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function AudienceToggle({ value, onChange, disabled }: { value: Audience; onChange: (a: Audience) => void; disabled?: boolean }) {
  return (
    <View style={{ flexDirection: "row", backgroundColor: inkA(0.06), borderRadius: 12, padding: 3, opacity: disabled ? 0.5 : 1 }}>
      {([["everyone", "Everyone", Globe], ["followers", "Followers", Users]] as const).map(([key, label, Icon]) => {
        const on = value === key;
        return (
          <Pressable key={key} onPress={() => onChange(key)} disabled={disabled} accessibilityRole="radio" accessibilityState={{ selected: on }}
            style={{ flex: 1, flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "center", paddingVertical: 9, borderRadius: 9, backgroundColor: on ? C.text : "transparent" }}>
            <Icon size={14} color={on ? C.bg : C.muted} />
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: on ? C.bg : C.muted }}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
