/**
 * Authentication Service
 * Manages user authentication, role switching, and session state.
 */

import { MOCK_USERS, STORAGE_KEYS, getPersistentMock, setPersistentMock } from "@/lib/mock/index.js";
import { simulateLatency, successResponse, errorResponse } from "./base.js";
import { WORKFLOW_CONFIG } from "@/config/workflow.js";
import { registerStudent } from "./studentService.js";

const SESSION_KEY = "dmi_auth_session_v2";
let memorySession = null;

/**
 * Log in using Student ID or Staff Gmail
 * @param {object} credentials
 * @param {string} [credentials.role]
 * @param {string} credentials.identifier - Student ID or Staff Email
 * @param {string} credentials.password
 * @returns {Promise<{ ok: boolean, data?: object, code?: string, message?: string }>}
 */
export async function login({ identifier, password, rememberMe = true }) {
  await simulateLatency(150, 300);

  const cleanId = (identifier || "").trim().toLowerCase();
  const cleanPass = (password || "").trim();

  // Authenticate against MySQL Database (role is resolved exclusively server-side)
  if (typeof window !== "undefined") {
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ identifier: cleanId, password: cleanPass, rememberMe }),
      });
      const json = await res.json();
      if (res.ok && json.ok && json.data) {
        const safeSession = {
          user: json.data.user,
          role: json.data.role,
          mustChangePassword: Boolean(json.data.mustChangePassword),
          loginTime: json.data.loginTime,
          expiresAt: json.data.expiresAt,
        };
        memorySession = safeSession;
        localStorage.removeItem(SESSION_KEY);
        try {
          sessionStorage.setItem(SESSION_KEY, JSON.stringify(safeSession));
        } catch {}
        window.dispatchEvent(new CustomEvent("dmi_session_updated", { detail: safeSession }));
        return successResponse(safeSession);
      }
      return errorResponse(json.code || "AUTH_FAILED", json.message || "Invalid credentials.");
    } catch (e) {
      console.warn("MySQL login request error:", e);
      return errorResponse("NETWORK_ERROR", "Could not connect to authentication service.");
    }
  }

  return errorResponse("AUTH_FAILED", "Invalid Email / Login ID or password.");
}

/**
 * Changes student or staff password backed by MySQL API
 * @param {string} currentPassword
 * @param {string} newPassword
 * @param {string} [confirmPassword]
 */
export async function changePassword(currentPassword, newPassword, confirmPassword = "") {
  if (!newPassword || newPassword.length < 8) {
    return errorResponse("INVALID_PASSWORD", "Password must be at least 8 characters long.");
  }

  const session = getCurrentSession();
  const studentId = session?.user?.studentId || session?.user?.id || session?.user?.email;

  if (typeof window !== "undefined") {
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-student-id": studentId || "",
        },
        body: JSON.stringify({
          currentPassword,
          newPassword,
          confirmPassword: confirmPassword || newPassword,
          studentId,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data.ok) {
        return errorResponse(data.code || "UPDATE_FAILED", data.message || "Failed to update password.");
      }

      // Update UI session cache (never store tokens or passwords in localStorage)
      if (session?.user) {
        session.mustChangePassword = false;
        session.user.mustChangePassword = false;
        memorySession = session;
        localStorage.removeItem(SESSION_KEY);
        try {
          sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
        } catch {}
        window.dispatchEvent(new CustomEvent("dmi_session_updated", { detail: session }));
      }

      return successResponse(data);
    } catch (err) {
      console.error("changePassword API error:", err);
      return errorResponse("NETWORK_ERROR", "Could not connect to authentication service.");
    }
  }

  return successResponse({ updated: true });
}

/**
 * Retrieves the currently active user session from client storage
 * @returns {object|null}
 */
export function getCurrentSession() {
  if (memorySession) return memorySession;
  if (typeof window !== "undefined") {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        memorySession = parsed;
        return parsed;
      }
      // Remove any legacy localStorage token if present
      if (localStorage.getItem(SESSION_KEY)) {
        localStorage.removeItem(SESSION_KEY);
      }
    } catch {
      // fallback to memorySession
    }
  }
  return memorySession;
}

/**
 * Restores authenticated session from the 7-day HttpOnly cookie via MySQL-backed /api/auth/session.
 */
export async function restoreSessionFromServer() {
  if (typeof window === "undefined") return null;
  try {
    const res = await fetch("/api/auth/session", {
      credentials: "include",
      cache: "no-store",
    });
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        memorySession = null;
        sessionStorage.removeItem(SESSION_KEY);
        localStorage.removeItem(SESSION_KEY);
        return null;
      }
      return getCurrentSession();
    }
    const json = await res.json();
    if (json?.ok && json?.data?.user) {
      const safeSession = {
        user: json.data.user,
        role: json.data.role,
        mustChangePassword: Boolean(json.data.mustChangePassword),
        expiresAt: json.data.expiresAt,
      };
      memorySession = safeSession;
      try {
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(safeSession));
      } catch {}
      return safeSession;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Sets session (useful for test environments or instant mocks)
 */
export function setSessionForTesting(sessionOrUser) {
  if (!sessionOrUser) {
    memorySession = null;
    if (typeof window !== "undefined") localStorage.removeItem(SESSION_KEY);
    return null;
  }
  const session = sessionOrUser.token
    ? sessionOrUser
    : {
        user: sessionOrUser,
        role: sessionOrUser.role,
        token: `mock-jwt-${sessionOrUser.id || sessionOrUser.role}-${Date.now()}`,
        loginTime: new Date().toISOString(),
      };
  memorySession = session;
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } catch (e) {}
  }
  return session;
}

/**
 * Updates fields on the active user session in memory and sessionStorage
 * without clearing or invalidating the authenticated session.
 * @param {object} userPatch
 */
export function updateSessionUser(userPatch = {}) {
  if (!userPatch || typeof userPatch !== "object") return getCurrentSession();
  const current = getCurrentSession();
  if (!current?.user) return current;

  const updatedSession = {
    ...current,
    user: {
      ...current.user,
      ...userPatch,
    },
  };
  memorySession = updatedSession;
  if (typeof window !== "undefined") {
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(updatedSession));
      localStorage.removeItem(SESSION_KEY);
    } catch {}
    window.dispatchEvent(new CustomEvent("dmi_session_updated", { detail: updatedSession }));
  }
  return updatedSession;
}

/**
 * Clears the active session
 */
export async function logout() {
  memorySession = null;
  if (typeof window !== "undefined") {
    localStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(SESSION_KEY);
    try {
      const { pushService } = await import("@/lib/services/pushService.js");
      await Promise.race([
        pushService.unsubscribe(),
        new Promise((resolve) => setTimeout(resolve, 1200)),
      ]);
    } catch {}
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "include",
      });
    } catch {}
    window.dispatchEvent(new CustomEvent("dmi_session_updated", { detail: { loggedOut: true } }));
  }
  return successResponse({ loggedOut: true });
}

/**
 * Dev tool helper to switch role immediately without credentials
 * @param {string} role
 */
export function switchRoleInstantly(role) {
  if (typeof window === "undefined") return null;
  const user = MOCK_USERS.find((u) => u.role === role) || MOCK_USERS[0];
  const session = {
    user,
    role: user.role,
    token: `mock-jwt-${user.role}-${Date.now()}`,
    loginTime: new Date().toISOString(),
  };
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  return session;
}

export const authService = {
  login,
  registerStudent,
  changePassword,
  getCurrentSession,
  restoreSessionFromServer,
  updateSessionUser,
  setSessionForTesting,
  logout,
  switchRoleInstantly,
};

export default authService;
