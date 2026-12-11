import { Tabs, Redirect } from "expo-router";
import { View, ActivityIndicator } from "react-native";
import { useAuth } from "@/hooks/use-auth";
import { FloatingTabBar } from "@/components/FloatingTabBar";
import { InstallPrompt } from "@/components/InstallPrompt";
import { C } from "@/lib/theme";

export default function TabLayout() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <View style={{ flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: C.bg }}>
        <ActivityIndicator color={C.text} />
      </View>
    );
  }

  if (!user) return <Redirect href="/login" />;

  // Five tabs are shown by FloatingTabBar; the other screens are opened from Home, "+" or the profile button on Home.
  return (
    <>
    <Tabs
      backBehavior="history"
      tabBar={props => <FloatingTabBar {...props} />}
      screenOptions={{ headerShown: false }}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="progress" />
      <Tabs.Screen name="profile" />
      <Tabs.Screen name="food" />
      <Tabs.Screen name="workouts" />
      <Tabs.Screen name="goals" />
      <Tabs.Screen name="friends" />
      <Tabs.Screen name="settings" />
    </Tabs>
    <InstallPrompt />
    </>
  );
}
