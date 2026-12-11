/** Ask for a password reset link by email. */
import { useState } from "react";
import { Text } from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { apiRequest } from "@/lib/api";
import { AuthShell, AuthField, AuthError, AuthButton } from "@/components/auth/AuthShell";

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ email?: string }>();
  const [email, setEmail] = useState(params.email ?? "");
  const [sentTo, setSentTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const back = () => router.replace("/login");

  async function send() {
    const value = email.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(value)) { setError("Enter the email you signed up with."); return; }
    setBusy(true);
    setError("");
    try {
      await apiRequest("POST", "/api/auth/forgot-password", { email: value }, 30_000);
      setSentTo(value);
    } catch (e: any) {
      setError(e?.message ?? "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (sentTo) {
    return (
      <AuthShell
        title="Check your email"
        sub={`If ${sentTo} has a Balunce account, a reset link is on its way. It works once and expires in an hour. Check your spam folder if it doesn't show up in a few minutes.`}
        onBack={back}
      >
        <AuthButton label="Back to sign in" onPress={back} />
        <Text
          onPress={() => setSentTo("")}
          style={{ fontFamily: "Sora-Medium", fontSize: 13, color: "#6A6A6A", textAlign: "center", marginTop: 18 }}
        >
          Use a different email
        </Text>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Forgot password?" sub="Enter your email and we'll send you a link to choose a new one." onBack={back}>
      <AuthError message={error} />
      <AuthField
        label="EMAIL"
        value={email}
        onChangeText={t => { setEmail(t); setError(""); }}
        placeholder="you@example.com"
        keyboardType="email-address"
        returnKeyType="send"
        onSubmitEditing={send}
        autoFocus={!email}
      />
      <AuthButton label="Send reset link" onPress={send} busy={busy} />
    </AuthShell>
  );
}
