// Edit profile: cover photo, profile photo, name and bio.
import { useEffect, useState } from "react";
import { View, Text, ScrollView, Pressable, TextInput, Image, ActivityIndicator, Platform, KeyboardAvoidingView } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, Camera, Trash2 } from "lucide-react-native";
import { apiRequest } from "@/lib/api";
import { C, inkA } from "@/lib/theme";
import { PersonAvatar, pickPhoto, photoUri, useMe, type Me } from "@/components/social";

const BIO_MAX = 160;

export default function EditProfileScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { data: me } = useMe();

  const [name, setName] = useState("");
  const [bio, setBio] = useState("");
  // undefined = unchanged, null = removed, string = new photo
  const [avatar, setAvatar] = useState<string | null | undefined>(undefined);
  const [cover, setCover] = useState<string | null | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (me && !loaded) { setName(me.name); setBio(me.bio ?? ""); setLoaded(true); }
  }, [me, loaded]);

  const avatarShown = avatar !== undefined ? avatar : photoUri(me?.avatarUrl);
  const coverShown = cover !== undefined ? cover : photoUri(me?.coverUrl);
  const dirty = !!me && (name.trim() !== me.name || bio.trim() !== (me.bio ?? "") || avatar !== undefined || cover !== undefined);

  async function choose(kind: "avatar" | "cover") {
    setError("");
    try {
      const data = await pickPhoto(kind);
      if (data) (kind === "avatar" ? setAvatar : setCover)(data);
    } catch (e: any) {
      setError(e?.message ?? "Couldn't use that photo");
    }
  }

  async function save() {
    if (!me || !dirty || saving) return;
    if (!name.trim()) { setError("Name can't be empty"); return; }
    setSaving(true); setError("");
    try {
      const body: Record<string, unknown> = {};
      if (name.trim() !== me.name) body.name = name.trim();
      if (bio.trim() !== (me.bio ?? "")) body.bio = bio.trim() || null;
      if (avatar !== undefined) body.avatar = avatar;
      if (cover !== undefined) body.cover = cover;
      const updated = await apiRequest<Me>("PATCH", "/api/me", body, 60_000);
      qc.setQueryData(["/api/auth/me-mobile"], updated);
      for (const key of ["/api/friends", "/api/follows", "/api/friends/leaderboard"]) qc.invalidateQueries({ queryKey: [key] });
      router.canGoBack() ? router.back() : router.replace("/(tabs)/profile");
    } catch (e: any) {
      setError(e?.message ?? "Couldn't save your profile");
    } finally {
      setSaving(false);
    }
  }

  if (!me) {
    return <SafeAreaView style={{ flex: 1, backgroundColor: C.bg, alignItems: "center", justifyContent: "center" }}><ActivityIndicator color={C.text} /></SafeAreaView>;
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top"]}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <View style={{ width: "100%", maxWidth: 560, alignSelf: "center", flex: 1 }}>
          <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingTop: 8, height: 52 }}>
            <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/profile"))} hitSlop={10} style={{ padding: 6 }} accessibilityLabel="Back">
              <ChevronLeft size={24} color={C.text} />
            </Pressable>
            <Text style={{ flex: 1, textAlign: "center", fontFamily: "Sora-SemiBold", fontSize: 16, color: C.text, marginRight: 36 }}>Edit profile</Text>
          </View>

          <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {/* Cover */}
            <Pressable onPress={() => choose("cover")} accessibilityLabel="Change cover photo"
              style={{ height: 150, borderRadius: 22, overflow: "hidden", backgroundColor: C.card, marginTop: 8 }}>
              {coverShown ? <Image source={{ uri: coverShown }} style={{ width: "100%", height: "100%" }} resizeMode="cover" /> : (
                <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
                  <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted }}>Add a cover photo</Text>
                </View>
              )}
              <View style={{ position: "absolute", right: 12, top: 12, flexDirection: "row", gap: 8 }}>
                {coverShown ? (
                  <Pressable onPress={() => setCover(null)} accessibilityLabel="Remove cover photo"
                    style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center" }}>
                    <Trash2 size={15} color="#fff" />
                  </Pressable>
                ) : null}
                <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center" }}>
                  <Camera size={16} color="#fff" />
                </View>
              </View>
            </Pressable>

            {/* Avatar, overlapping the cover */}
            <View style={{ alignItems: "center", marginTop: -48 }}>
              <Pressable onPress={() => choose("avatar")} accessibilityLabel="Change profile photo">
                <View style={{ padding: 4, borderRadius: 60, backgroundColor: C.bg }}>
                  <PersonAvatar person={{ id: me.id, name: name || me.name, avatarUrl: null, color: C.text }} size={96} />
                  {avatarShown ? <Image source={{ uri: avatarShown }} style={{ position: "absolute", left: 4, top: 4, width: 96, height: 96, borderRadius: 48 }} /> : null}
                </View>
                <View style={{ position: "absolute", right: 2, bottom: 6, width: 32, height: 32, borderRadius: 16, backgroundColor: C.text, borderWidth: 3, borderColor: C.bg, alignItems: "center", justifyContent: "center" }}>
                  <Camera size={14} color={C.bg} />
                </View>
              </Pressable>
              {avatarShown ? (
                <Pressable onPress={() => setAvatar(null)} hitSlop={8} style={{ marginTop: 8 }}>
                  <Text style={{ fontFamily: "Sora-Medium", fontSize: 12, color: C.muted }}>Remove photo</Text>
                </Pressable>
              ) : null}
            </View>

            {/* Fields */}
            <Field label="Name">
              <TextInput value={name} onChangeText={setName} maxLength={60} placeholder="Your name" placeholderTextColor={C.muted}
                style={inputStyle} autoComplete="name" />
            </Field>
            <Field label="Bio" hint={`${bio.length}/${BIO_MAX}`}>
              <TextInput value={bio} onChangeText={t => setBio(t.slice(0, BIO_MAX))} multiline placeholder="Training for my first marathon…"
                placeholderTextColor={C.muted} style={[inputStyle, { height: 96, paddingTop: 14, textAlignVertical: "top" }]} />
            </Field>
            <Field label="Email">
              <Text style={[inputStyle, { color: C.muted, lineHeight: 50 }]} numberOfLines={1}>{me.email}</Text>
            </Field>

            {error ? <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.danger, marginTop: 14 }}>{error}</Text> : null}

            <Pressable onPress={save} disabled={!dirty || saving} accessibilityRole="button"
              style={({ pressed }) => ({
                marginTop: 24, height: 54, borderRadius: 999, backgroundColor: C.text, alignItems: "center", justifyContent: "center",
                opacity: !dirty ? 0.35 : pressed || saving ? 0.7 : 1,
              })}>
              {saving ? <ActivityIndicator color={C.bg} /> : <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: C.bg }}>Save</Text>}
            </Pressable>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const inputStyle: any = {
  height: 50, borderRadius: 14, backgroundColor: C.card, paddingHorizontal: 16,
  fontFamily: "Sora", fontSize: 15, color: C.text, outlineStyle: "none",
};

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <View style={{ marginTop: 18 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 8 }}>
        <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: C.text2 }}>{label}</Text>
        {hint ? <Text style={{ fontFamily: "Sora", fontSize: 11, color: inkA(0.4) }}>{hint}</Text> : null}
      </View>
      {children}
    </View>
  );
}
