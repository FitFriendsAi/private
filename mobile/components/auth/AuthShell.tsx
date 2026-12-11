/** Shared look for the signed-out password screens (always light, like sign-in). */
import { View, Text, TextInput, Pressable, ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, type TextInputProps } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ArrowLeft } from "lucide-react-native";
import { BalunceWordmark } from "@/components/brand/BalunceLogo";

export function AuthShell({ title, sub, onBack, children }: {
  title: string; sub: string; onBack: () => void; children: React.ReactNode;
}) {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: "#FFFFFF" }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        <ScrollView
          contentContainerStyle={{ flexGrow: 1, justifyContent: "center", padding: 28, width: "100%", maxWidth: 440, alignSelf: "center" }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <Pressable onPress={onBack} accessibilityLabel="Back to sign in" hitSlop={10} style={{ alignSelf: "flex-start", marginBottom: 28 }}>
            <ArrowLeft size={22} color="#000000" />
          </Pressable>
          <BalunceWordmark width={150} />
          <Text style={{ fontFamily: "Sora-Bold", fontSize: 26, color: "#000000", letterSpacing: -0.5, marginTop: 32 }}>{title}</Text>
          <Text style={{ fontFamily: "Sora", fontSize: 14, color: "#6A6A6A", lineHeight: 21, marginTop: 8, marginBottom: 28 }}>{sub}</Text>
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function AuthField({ label, ...input }: { label: string } & TextInputProps) {
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={{ fontFamily: "Sora-Medium", fontSize: 12, color: "#888888", marginBottom: 6 }}>{label}</Text>
      <TextInput
        placeholderTextColor="#A0A0A0"
        autoCapitalize="none"
        autoCorrect={false}
        {...input}
        style={{ backgroundColor: "#F0F0F0", borderRadius: 12, padding: 14, color: "#000000", fontFamily: "Sora", fontSize: 15 }}
      />
    </View>
  );
}

export function AuthError({ message }: { message: string }) {
  if (!message) return null;
  return (
    <View style={{ backgroundColor: "#ff4444", borderRadius: 12, padding: 14, marginBottom: 14 }}>
      <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: "#ffffff" }}>{message}</Text>
    </View>
  );
}

export function AuthButton({ label, onPress, busy }: { label: string; onPress: () => void; busy?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      style={({ pressed }) => ({
        backgroundColor: "#000000", borderRadius: 12, paddingVertical: 16, alignItems: "center",
        marginTop: 8, opacity: pressed || busy ? 0.7 : 1,
      })}
    >
      {busy
        ? <ActivityIndicator color="#ffffff" />
        : <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: "#ffffff" }}>{label}</Text>}
    </Pressable>
  );
}
