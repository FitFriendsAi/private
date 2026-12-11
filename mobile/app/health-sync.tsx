/**
 * Apple Health sync without a native app: the user builds a small Apple
 * Shortcut that reads today's totals from Health and posts them here with a
 * private key. This page makes the key and walks through the Shortcut.
 */
import { useState } from "react";
import { View, Text, ScrollView, Pressable, Platform } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, Copy, Check } from "lucide-react-native";
import { apiRequest } from "@/lib/api";
import { C, inkA } from "@/lib/theme";
import { useUnits } from "@/lib/weather";
import { distUnit, ACTIVITY_KEY } from "@/lib/activity";

interface Status { connected: boolean; lastSyncAt: string | null }

export default function HealthSyncScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const units = useUnits();
  const [creds, setCreds] = useState<{ token: string; endpoint: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const { data: status } = useQuery<Status>({
    queryKey: ["/api/activity/apple-health"],
    queryFn: () => apiRequest("GET", "/api/activity/apple-health"),
    refetchInterval: 10_000,
  });

  const makeKey = async () => {
    setBusy(true);
    try {
      setCreds(await apiRequest("POST", "/api/activity/apple-health/token"));
      qc.invalidateQueries({ queryKey: ["/api/activity/apple-health"] });
    } finally { setBusy(false); }
  };
  const turnOff = async () => {
    setBusy(true);
    try {
      await apiRequest("DELETE", "/api/activity/apple-health/token");
      setCreds(null);
      qc.invalidateQueries({ queryKey: ["/api/activity/apple-health"] });
      qc.invalidateQueries({ queryKey: [ACTIVITY_KEY] });
    } finally { setBusy(false); }
  };

  const back = () => (router.canGoBack() ? router.back() : router.replace("/(tabs)"));
  const lastSync = status?.lastSyncAt
    ? new Date(status.lastSyncAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
    : null;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top"]}>
      <ScrollView contentContainerStyle={{ padding: 22, paddingBottom: 60, width: "100%", maxWidth: 560, alignSelf: "center" }}>
        <Pressable onPress={back} hitSlop={10} accessibilityLabel="Back" style={{ marginLeft: -6, marginBottom: 14, width: 32, height: 32, justifyContent: "center" }}>
          <ChevronLeft size={24} color={C.text} strokeWidth={1.75} />
        </Pressable>
        <Text style={{ fontFamily: "Sora-Bold", fontSize: 28, color: C.text, letterSpacing: -0.8 }}>Apple Health</Text>
        <Text style={{ fontFamily: "Sora", fontSize: 14, color: C.text2, lineHeight: 21, marginTop: 8 }}>
          Bring in your steps, sleep, walking and running distance, and active calories from your iPhone and Apple Watch.
          Apps that save to Apple Health, like Garmin Connect, Oura and Whoop, come along too. It uses Apple's free Shortcuts app, which takes about 5 minutes to set up.
        </Text>

        {/* Status */}
        <View style={{ backgroundColor: C.card, borderRadius: 18, padding: 16, marginTop: 20 }}>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text }}>
            {status?.connected ? (lastSync ? `Synced · ${lastSync}` : "Waiting for the first sync") : "Not set up"}
          </Text>
          <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, marginTop: 4, lineHeight: 18 }}>
            {status?.connected
              ? lastSync ? "Numbers from Apple Health replace what you typed for the same day." : "Run the Shortcut once and this updates within a few seconds."
              : "Make a sync key, then follow the steps below."}
          </Text>
          <View style={{ flexDirection: "row", gap: 10, marginTop: 14 }}>
            <Pressable onPress={makeKey} disabled={busy}
              style={({ pressed }) => ({ backgroundColor: C.text, borderRadius: 999, paddingHorizontal: 18, paddingVertical: 10, opacity: pressed || busy ? 0.7 : 1 })}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.bg }}>{status?.connected ? "Make a new key" : "Make a sync key"}</Text>
            </Pressable>
            {status?.connected && (
              <Pressable onPress={turnOff} disabled={busy}
                style={({ pressed }) => ({ borderRadius: 999, paddingHorizontal: 18, paddingVertical: 10, borderWidth: 1, borderColor: inkA(0.2), opacity: pressed || busy ? 0.7 : 1 })}>
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: C.text }}>Turn off</Text>
              </Pressable>
            )}
          </View>
          {status?.connected && !creds && (
            <Text style={{ fontFamily: "Sora", fontSize: 11, color: C.muted, marginTop: 10, lineHeight: 16 }}>
              Your key is only shown once. A new key stops the old one from working.
            </Text>
          )}
        </View>

        {creds && (
          <View style={{ marginTop: 14, gap: 10 }}>
            <CopyField label="Address" value={creds.endpoint} />
            <CopyField label="Key (keep this private)" value={creds.token} />
          </View>
        )}

        {/* Steps */}
        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 11, color: C.muted, letterSpacing: 0.8, marginTop: 28, marginBottom: 6 }}>SET UP THE SHORTCUT ON YOUR IPHONE</Text>
        <Step n={1} title="Make a new shortcut">Open the Shortcuts app, tap +, and name it "Balunce sync".</Step>
        <Step n={2} title="Steps">
          Add "Find Health Samples": Type is Steps, Start Date is Today. Then add "Calculate Statistics" (Sum) for those samples.
        </Step>
        <Step n={3} title="Distance and calories">
          Repeat step 2 for "Walking + Running Distance" and for "Active Energy". Each gets its own Find Health Samples and Calculate Statistics (Sum).
        </Step>
        <Step n={4} title="Sleep">
          Add "Find Health Samples": Type is Sleep Analysis, End Date is Today, Value is not In Bed, and Value is not Awake. Then add "Get Details of Health Samples" (Duration), then "Calculate Statistics" (Sum).
        </Step>
        <Step n={5} title="Today's date">
          Add "Format Date" for Current Date, with Date Format set to Custom: yyyy-MM-dd
        </Step>
        <Step n={6} title="Send it">
          {`Add "Get Contents of URL" with the address above. Set Method to POST, and add a Header named X-Import-Token with your key as its value. Set Request Body to JSON with these fields:
• date (Text): Formatted Date
• steps (Number): the Steps sum
• distance (Number): the Distance sum
• distanceUnit (Text): ${distUnit(units)} (match the unit Health shows you)
• activeCalories (Number): the Active Energy sum
• sleep (Text): the Sleep sum`}
        </Step>
        <Step n={7} title="Test it">Tap ▶ to run it. "Synced" should appear at the top of this page.</Step>
        <Step n={8} title="Run it every day">
          In the Automation tab, tap + and choose Time of Day. Pick 9:00 PM, Daily, and Run Immediately, then choose "Balunce sync". You can add a second automation in the morning so last night's sleep shows up early.
        </Step>
        <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, lineHeight: 18, marginTop: 14 }}>
          Each sync replaces that day's numbers with the latest totals, so running it more than once a day is fine.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <View style={{ flexDirection: "row", gap: 12, paddingVertical: 12, borderTopWidth: 1, borderTopColor: C.line }}>
      <Text style={{ fontFamily: "Sora-Bold", fontSize: 14, color: C.text, width: 18 }}>{n}</Text>
      <View style={{ flex: 1 }}>
        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text }}>{title}</Text>
        <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.text2, lineHeight: 20, marginTop: 3 }}>{children}</Text>
      </View>
    </View>
  );
}

function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      if (Platform.OS === "web" && navigator.clipboard) { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1500); }
    } catch { /* the value is selectable as a fallback */ }
  };
  return (
    <View style={{ backgroundColor: C.card, borderRadius: 14, padding: 14 }}>
      <Text style={{ fontFamily: "Sora", fontSize: 11, color: C.muted }}>{label}</Text>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginTop: 4 }}>
        <Text selectable style={{ flex: 1, fontFamily: "Sora-Medium", fontSize: 13, color: C.text }}>{value}</Text>
        <Pressable onPress={copy} hitSlop={8} accessibilityLabel={`Copy ${label}`}>
          {copied ? <Check size={18} color={C.text} /> : <Copy size={18} color={C.muted} />}
        </Pressable>
      </View>
    </View>
  );
}
