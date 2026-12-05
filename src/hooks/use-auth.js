"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import * as authService from "@/lib/services/authService.js";
import { getHomeRoute } from "@/config/roles.js";

export function useAuth() {
  const router = useRouter();
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);

  const refreshSession = useCallback(() => {
    const current = authService.getCurrentSession();
    setSession(current);
    setLoading(false);
  }, []);

  useEffect(() => {
    const initTimer = setTimeout(() => {
      refreshSession();
    }, 0);

    // Listen for storage changes across tabs or dev panel switches
    const handleStorage = (e) => {
      if (e.key === "dmi_auth_session_v2") {
        refreshSession();
      }
    };
    window.addEventListener("storage", handleStorage);
    window.addEventListener("dmi_session_updated", refreshSession);
    return () => {
      clearTimeout(initTimer);
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener("dmi_session_updated", refreshSession);
    };
  }, [refreshSession]);

  const login = useCallback(
    async (identifierOrOptions, legacyIdentifier, legacyPassword, legacyRemember = true) => {
      const payload =
        typeof identifierOrOptions === "object" && identifierOrOptions !== null
          ? identifierOrOptions
          : legacyPassword !== undefined
          ? { identifier: legacyIdentifier, password: legacyPassword, rememberMe: legacyRemember }
          : { identifier: identifierOrOptions, password: legacyIdentifier, rememberMe: true };

      const res = await authService.login(payload);
      if (res.ok) {
        setSession(res.data);
        return { success: true, session: res.data };
      }
      return { success: false, message: res.message || "Invalid credentials." };
    },
    []
  );

  const logout = useCallback(async () => {
    await authService.logout();
    setSession(null);
    router.push("/login");
  }, [router]);

  const switchRole = useCallback(
    (newRole) => {
      const newSession = authService.switchRoleInstantly(newRole);
      setSession(newSession);
      const home = getHomeRoute(newRole);
      router.push(home);
      return newSession;
    },
    [router]
  );

  return {
    session,
    user: session?.user || null,
    role: session?.role || null,
    loading,
    login,
    logout,
    switchRole,
    refreshSession,
  };
}

export default useAuth;
