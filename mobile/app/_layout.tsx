import "../global.css";
import { useEffect, useState } from "react";
import { Stack } from "expo-router";
import { QueryClientProvider } from "@tanstack/react-query";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { WebSafeTop } from "@/components/WebSafeTop";
import * as SplashScreen from "expo-splash-screen";
import {
  useFonts,
  Sora_400Regular, Sora_500Medium, Sora_600SemiBold, Sora_700Bold,
} from "@expo-google-fonts/sora";
import { BrandSplash } from "@/components/brand/BrandSplash";
import { isDark } from "@/lib/theme";
import { queryClient } from "@/lib/queryClient";
import { StatusBar } from "expo-status-bar";

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    Sora: Sora_400Regular,
    "Sora-Medium": Sora_500Medium,
    "Sora-SemiBold": Sora_600SemiBold,
    "Sora-Bold": Sora_700Bold,
  });

  const [fontTimeout, setFontTimeout] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setFontTimeout(true), 5000);
    return () => clearTimeout(id);
  }, []);

  useEffect(() => {
    if (fontsLoaded || fontTimeout) SplashScreen.hideAsync();
  }, [fontsLoaded, fontTimeout]);

  if (!fontsLoaded && !fontTimeout) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <WebSafeTop>
        <QueryClientProvider client={queryClient}>
          <StatusBar style={isDark ? "light" : "dark"} />
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="login" options={{ headerShown: false }} />
            <Stack.Screen name="forgot-password" options={{ headerShown: false }} />
            <Stack.Screen name="reset-password" options={{ headerShown: false }} />
            <Stack.Screen name="onboarding" options={{ headerShown: false }} />
            <Stack.Screen
              name="routine/[templateId]"
              options={{ headerShown: false, animation: "slide_from_right" }}
            />
            <Stack.Screen
              name="exercise/[exerciseId]"
              options={{ headerShown: false, animation: "slide_from_right" }}
            />
            <Stack.Screen
              name="workout/[workoutId]"
              options={{ headerShown: false, animation: "slide_from_bottom" }}
            />
            <Stack.Screen
              name="workout-detail/[workoutId]"
              options={{ headerShown: false, animation: "slide_from_right" }}
            />
            <Stack.Screen
              name="friend/[userId]"
              options={{ headerShown: false, animation: "slide_from_right" }}
            />
            <Stack.Screen
              name="friend/compare/[userId]"
              options={{ headerShown: false, animation: "slide_from_right" }}
            />
            <Stack.Screen name="blocked" options={{ headerShown: false }} />
            <Stack.Screen name="notifications" options={{ headerShown: false, animation: "slide_from_right" }} />
            <Stack.Screen name="recap" options={{ headerShown: false, animation: "slide_from_right" }} />
            <Stack.Screen name="meals/index" options={{ headerShown: false, animation: "slide_from_right" }} />
            <Stack.Screen name="meals/browse" options={{ headerShown: false, animation: "slide_from_right" }} />
            <Stack.Screen name="meals/generate" options={{ headerShown: false, animation: "slide_from_right" }} />
            <Stack.Screen name="meals/new" options={{ headerShown: false, animation: "slide_from_right" }} />
            <Stack.Screen name="meals/pantry" options={{ headerShown: false, animation: "slide_from_right" }} />
            <Stack.Screen name="meals/shopping" options={{ headerShown: false, animation: "slide_from_right" }} />
            <Stack.Screen name="meals/scan" options={{ headerShown: false, animation: "slide_from_right" }} />
            <Stack.Screen name="meals/prefs" options={{ headerShown: false, animation: "slide_from_right" }} />
            <Stack.Screen name="meals/recipe/[id]" options={{ headerShown: false, animation: "slide_from_right" }} />
            <Stack.Screen name="user/[userId]" options={{ headerShown: false, animation: "slide_from_right" }} />
            <Stack.Screen name="moderation" options={{ headerShown: false }} />
            <Stack.Screen name="post/new" options={{ headerShown: false, animation: "slide_from_bottom" }} />
            <Stack.Screen name="post/[id]" options={{ headerShown: false, animation: "fade" }} />
            <Stack.Screen name="challenge/intro" options={{ headerShown: false, animation: "slide_from_bottom" }} />
            <Stack.Screen name="challenge/new" options={{ headerShown: false, animation: "slide_from_right" }} />
            <Stack.Screen name="challenge/join" options={{ headerShown: false, animation: "slide_from_right" }} />
            <Stack.Screen name="challenge/[id]" options={{ headerShown: false, animation: "slide_from_right" }} />
            <Stack.Screen name="people" options={{ headerShown: false, animation: "slide_from_right" }} />
            <Stack.Screen name="weather" options={{ headerShown: false, animation: "slide_from_right" }} />
            <Stack.Screen name="schedule" options={{ headerShown: false, animation: "slide_from_right" }} />
            <Stack.Screen name="health-sync" options={{ headerShown: false, animation: "slide_from_right" }} />
            <Stack.Screen name="your-data" options={{ headerShown: false, animation: "slide_from_right" }} />
            <Stack.Screen name="edit-profile" options={{ headerShown: false, animation: "slide_from_right" }} />
            <Stack.Screen name="messages/index" options={{ headerShown: false, animation: "slide_from_right" }} />
            <Stack.Screen name="messages/[userId]" options={{ headerShown: false, animation: "slide_from_right" }} />
          </Stack>
          <BrandSplash />
        </QueryClientProvider>
        </WebSafeTop>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
