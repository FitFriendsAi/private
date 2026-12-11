/** Opened from the emailed link: choose a new password, then go straight in. */
import { useState } from "react";
import { useRouter, useLocalSearchParams } from "expo-router";
import { apiRequest, setToken } from "@/lib/api";
import { queryClient } from "@/lib/queryClient";
import { AuthShell, AuthField, AuthError, AuthButton } from "@/components/auth/AuthShell";

export default function ResetPasswordScreen() {
  const router = useRouter();
  const { token } = useLocalSearchParams<{ token?: string }>();
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const back = () => router.replace("/login");

  if (!token) {
    return (
      <AuthShell title="Link not valid" sub="This reset link is incomplete. Ask for a new one from the sign-in screen." onBack={back}>
        <AuthButton label="Get a new link" onPress={() => router.replace("/forgot-password")} />
      </AuthShell>
    );
  }

  async function save() {
    if (password.length < 8) { setError("Password must be at least 8 characters."); return; }
    if (password !== again) { setError("The two passwords don't match."); return; }
    setBusy(true);
    setError("");
    try {
      const res = await apiRequest<{ token: string }>("POST", "/api/auth/reset-password", { token, password }, 30_000);
      await setToken(res.token);
      queryClient.clear();
      router.replace("/(tabs)");
    } catch (e: any) {
      setError(e?.message ?? "Something went wrong. Try again.");
      setBusy(false);
    }
  }

  return (
    <AuthShell title="Choose a new password" sub="At least 8 characters. You'll be signed in when it's saved." onBack={back}>
      <AuthError message={error} />
      <AuthField
        label="NEW PASSWORD" value={password} placeholder="••••••••" secureTextEntry autoFocus
        onChangeText={t => { setPassword(t); setError(""); }} returnKeyType="next"
      />
      <AuthField
        label="CONFIRM PASSWORD" value={again} placeholder="••••••••" secureTextEntry
        onChangeText={t => { setAgain(t); setError(""); }} returnKeyType="go" onSubmitEditing={save}
      />
      <AuthButton label="Save password" onPress={save} busy={busy} />
    </AuthShell>
  );
}
