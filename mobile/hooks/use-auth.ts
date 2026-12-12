import { useState, useEffect, useCallback } from "react";
import { router } from "expo-router";
import { replayBrandSplash, SPLASH_COVER_MS } from "@/components/brand/BrandSplash";
import { apiRequest, setToken, clearToken, getToken } from "@/lib/api";
import { queryClient } from "@/lib/queryClient";

export interface AuthUser {
  id: number;
  email: string;
  name: string;
}

interface LoginResponse {
  token: string;
  user: AuthUser;
}

export function useAuth() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  // On mount, try to restore session from stored token
  useEffect(() => {
    (async () => {
      try {
        const token = await getToken();
        if (!token) { setLoading(false); return; }
        const me = await apiRequest<AuthUser>("GET", "/api/auth/me-mobile", undefined, 30_000);
        setUser(me);
      } catch {
        await clearToken();
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const { token, user } = await apiRequest<LoginResponse>("POST", "/api/auth/login-mobile", {
      email,
      password,
    }, 30_000);
    await setToken(token);
    setUser(user);
    queryClient.clear();
  }, []);

  // Signing out plays the splash again: it covers the screen, the app switches to the
  // sign-in screen underneath, and the splash fades out onto it.
  const logout = useCallback(async () => {
    replayBrandSplash();
    await new Promise(resolve => setTimeout(resolve, SPLASH_COVER_MS));
    await clearToken();
    setUser(null);
    queryClient.clear();
    router.replace("/login");
  }, []);

  return { user, loading, login, logout };
}
