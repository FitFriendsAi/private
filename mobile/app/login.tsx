import { useState } from "react";
import {
  View, Text, TextInput, Pressable, KeyboardAvoidingView,
  Platform, ActivityIndicator, ScrollView,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, ApiError } from "@/lib/api";
import { BrandFooter, BRAND_FOOTER_BOTTOM } from "@/components/brand/BrandSplash";
import { BRAND } from "@/components/brand/tokens";

export default function LoginScreen() {
  const router = useRouter();
  const { login } = useAuth();
  const [tab, setTab] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  async function handleSubmit() {
    setErrorMsg("");
    const trimmedEmail = email.trim().toLowerCase();
    const trimmedPass  = password.trim();
    if (!trimmedEmail) { setErrorMsg("Please enter your email address."); return; }
    if (!trimmedPass)  { setErrorMsg("Please enter your password."); return; }
    if (tab === "register" && trimmedPass.length < 8) {
      setErrorMsg("Password must be at least 8 characters.");
      return;
    }
    setSubmitting(true);
    setStatusMsg("Connecting…");
    try {
      if (tab === "login") {
        setStatusMsg("Signing in…");
        await login(trimmedEmail, trimmedPass);
      } else {
        setStatusMsg("Creating account…");
        await apiRequest("POST", "/api/auth/register", {
          email: trimmedEmail,
          password: trimmedPass,
          name: name.trim() || trimmedEmail,
        }, 30_000);
        setStatusMsg("Signing in…");
        await login(trimmedEmail, trimmedPass);
      }
      setStatusMsg("Done!");
      router.replace(tab === "register" ? "/onboarding" : "/(tabs)");
    } catch (err) {
      const msg = err instanceof ApiError
        ? err.message
        : (err as any)?.message ?? "Something went wrong";
      setErrorMsg(msg);
      setStatusMsg("");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: BRAND.paper }} edges={["top", "left", "right"]}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={0}
      >
        <ScrollView
          contentContainerStyle={{ flexGrow: 1, paddingBottom: BRAND_FOOTER_BOTTOM }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* The form sits centered in the space above the brand footer */}
          <View style={{ flex: 1, justifyContent: "center", paddingTop: 12, paddingBottom: 24 }}>
          <View style={{ paddingHorizontal: 28, width: "100%", maxWidth: 440, alignSelf: "center" }}>
          <Text style={{ fontFamily: "Sora-Bold", fontSize: 26, color: BRAND.black, marginBottom: 24 }}>
            {tab === "login" ? "Welcome back" : "Create your account"}
          </Text>

          {/* Tab toggle */}
          <View style={{ flexDirection: "row", backgroundColor: BRAND.white, borderWidth: 1, borderColor: BRAND.line, borderRadius: 14, padding: 4, marginBottom: 28 }}>
            {(["login", "register"] as const).map((t) => (
              <Pressable
                key={t}
                onPress={() => { setTab(t); setErrorMsg(""); }}
                style={{
                  flex: 1, paddingVertical: 10, borderRadius: 10,
                  backgroundColor: tab === t ? "#000000" : "transparent",
                  alignItems: "center",
                }}
              >
                <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: tab === t ? "#ffffff" : "#888888" }}>
                  {t === "login" ? "Sign In" : "Create Account"}
                </Text>
              </Pressable>
            ))}
          </View>

          {/* Error banner */}
          {errorMsg !== "" && (
            <View style={{
              backgroundColor: "#ff4444", borderRadius: 12, padding: 14, marginBottom: 14,
            }}>
              <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: "#ffffff" }}>
                {errorMsg}
              </Text>
            </View>
          )}

          {/* Name field (register only) */}
          {tab === "register" && (
            <View style={{ marginBottom: 14 }}>
              <Text style={{ fontFamily: "Sora-Medium", fontSize: 12, color: "#888888", marginBottom: 6 }}>NAME</Text>
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder="Your name"
                placeholderTextColor="#A0A0A0"
                autoCapitalize="words"
                returnKeyType="next"
                style={{
                  backgroundColor: BRAND.white, borderRadius: 12, padding: 14,
                  color: "#000000", fontFamily: "Sora", fontSize: 15,
                  borderWidth: 1, borderColor: BRAND.line,
                }}
              />
            </View>
          )}

          {/* Email */}
          <View style={{ marginBottom: 14 }}>
            <Text style={{ fontFamily: "Sora-Medium", fontSize: 12, color: "#888888", marginBottom: 6 }}>EMAIL</Text>
            <TextInput
              value={email}
              onChangeText={(t) => { setEmail(t); setErrorMsg(""); }}
              placeholder="you@example.com"
              placeholderTextColor="#A0A0A0"
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="next"
              style={{
                backgroundColor: BRAND.white, borderRadius: 12, padding: 14,
                color: "#000000", fontFamily: "Sora", fontSize: 15,
                borderWidth: 1, borderColor: BRAND.line,
              }}
            />
          </View>

          {/* Password */}
          <View>
            <Text style={{ fontFamily: "Sora-Medium", fontSize: 12, color: "#888888", marginBottom: 6 }}>PASSWORD</Text>
            <TextInput
              value={password}
              onChangeText={(t) => { setPassword(t); setErrorMsg(""); }}
              placeholder="••••••••"
              placeholderTextColor="#A0A0A0"
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="go"
              onSubmitEditing={handleSubmit}
              style={{
                backgroundColor: BRAND.white, borderRadius: 12, padding: 14,
                color: "#000000", fontFamily: "Sora", fontSize: 15,
                borderWidth: 1, borderColor: BRAND.line,
              }}
            />
          </View>

          {/* Submit button, right under the fields */}
          <Pressable
            onPress={handleSubmit}
            disabled={submitting}
            style={({ pressed }) => ({
              backgroundColor: "#000000",
              borderRadius: 12, paddingVertical: 16, marginTop: 20,
              alignItems: "center",
              opacity: pressed || submitting ? 0.7 : 1,
            })}
          >
            {submitting
              ? <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <ActivityIndicator color="#ffffff" />
                  <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: "#ffffff" }}>
                    {statusMsg || "Please wait…"}
                  </Text>
                </View>
              : <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: "#ffffff" }}>
                  {tab === "login" ? "Sign In" : "Create Account"}
                </Text>
            }
          </Pressable>
          {tab === "login" && (
            <Pressable
              onPress={() => router.push({ pathname: "/forgot-password", params: email.trim() ? { email: email.trim() } : {} })}
              hitSlop={8}
              style={{ alignSelf: "center", marginTop: 16 }}
            >
              <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: "#6A6A6A" }}>Forgot password?</Text>
            </Pressable>
          )}
          </View>
          </View>

          {/* Same brand footer as the opening splash */}
          <BrandFooter />
        </ScrollView>

      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
