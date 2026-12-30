/**
 * Real Web Push Notification Service (VAPID + Service Worker + MySQL)
 * Handles explicit user opt-in/opt-out and device push subscriptions without duplicate SW registrations.
 */

import { successResponse, errorResponse } from "./base.js";

const ENV_VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "";

let lastDiagnosticAttempt = {
  status: "WAITING",
  code: null,
  message: "No subscription attempt yet in this session.",
  permissionBefore: null,
  permissionAfter: null,
  timestamp: null,
};

export function isSecureOrigin() {
  if (typeof window === "undefined") return false;
  return Boolean(window.isSecureContext);
}

export function isSupported() {
  if (typeof window === "undefined") return false;
  return (
    "Notification" in window &&
    "serviceWorker" in navigator &&
    "PushManager" in window
  );
}

export function getPermission() {
  if (!isSupported()) return "unsupported";
  return Notification.permission;
}

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function getServiceWorkerRegistration() {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    throw new Error("Service workers are not supported in this browser.");
  }

  let reg = await navigator.serviceWorker.getRegistration("/");
  if (!reg) {
    reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  }

  if (reg.waiting) {
    reg.waiting.postMessage({ type: "SKIP_WAITING" });
  }

  const readyReg = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise((_, reject) =>
      setTimeout(
        () => reject(new Error("Service Worker did not activate within 10s. Open the production HTTPS build and reload.")),
        10000
      )
    ),
  ]);

  return readyReg || reg;
}

export async function getCurrentSubscription() {
  if (!isSupported()) return null;
  try {
    const reg = await navigator.serviceWorker.getRegistration("/");
    if (!reg) return null;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

let __inFlightStatusPromise = null;
let __lastStatusResult = null;
let __lastStatusAt = 0;
const STATUS_CACHE_TTL_MS = 5000;

export function invalidateStatusCache() {
  __lastStatusResult = null;
  __lastStatusAt = 0;
}

export async function getStatus({ force = false } = {}) {
  const supported = isSupported();
  const permission = getPermission();

  if (!supported) {
    return successResponse({
      supported: false,
      permission: "unsupported",
      subscribed: false,
      hasCurrentDevice: false,
      deviceCount: 0,
    });
  }

  if (!force && __lastStatusResult && Date.now() - __lastStatusAt < STATUS_CACHE_TTL_MS) {
    return __lastStatusResult;
  }

  if (!force && __inFlightStatusPromise) {
    return __inFlightStatusPromise;
  }

  __inFlightStatusPromise = (async () => {
    try {
      const localSub = await getCurrentSubscription();
      const endpointParam = localSub?.endpoint ? `?endpoint=${encodeURIComponent(localSub.endpoint)}` : "";
      const res = await fetch(`/api/push/subscribe${endpointParam}`, {
        method: "GET",
        credentials: "include",
      });

      if (res.ok) {
        const json = await res.json();
        const serverData = json?.data || {};
        const hasCurrentDevice = Boolean(localSub && serverData.hasCurrentDevice);
        const result = successResponse({
          supported: true,
          permission,
          subscribed: Boolean(serverData.subscribed),
          hasCurrentDevice,
          hasLocalBrowserSub: Boolean(localSub),
          deviceCount: Number(serverData.deviceCount || 0),
          publicKey: json?.publicKey || serverData.publicKey || ENV_VAPID_PUBLIC_KEY,
        });
        __lastStatusResult = result;
        __lastStatusAt = Date.now();
        return result;
      }
    } catch {
      // non-fatal network fallback
    } finally {
      __inFlightStatusPromise = null;
    }
    return null;
  })();

  const serverRes = await __inFlightStatusPromise;
  if (serverRes) return serverRes;

  const localSub = await getCurrentSubscription();
  const iosNeedsInstall =
    typeof window !== "undefined" &&
    typeof navigator !== "undefined" &&
    (/iPad|iPhone|iPod/.test(navigator.userAgent || "") ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) &&
    !(
      window.navigator.standalone === true ||
      window.matchMedia?.("(display-mode: standalone)")?.matches
    );
  return successResponse({
    supported: true,
    requiresInstallation: iosNeedsInstall,
    permission,
    subscribed: false,
    hasCurrentDevice: false,
    serverVerified: false,
    hasLocalBrowserSub: Boolean(localSub),
    deviceCount: 0,
    publicKey: ENV_VAPID_PUBLIC_KEY,
  });
}

export async function requestPermission() {
  if (!isSupported()) {
    return errorResponse("UNSUPPORTED", "Push notifications are not supported on this browser.");
  }

  try {
    const permission = await Notification.requestPermission();
    return successResponse({ permission });
  } catch (err) {
    return errorResponse("PERMISSION_ERROR", err.message || "Failed to request notification permission.");
  }
}

let __inFlightSubscribePromise = null;

export async function subscribe({ forceRefresh = false } = {}) {
  if (__inFlightSubscribePromise) {
    return __inFlightSubscribePromise;
  }
  __inFlightSubscribePromise = _subscribeInternal({ forceRefresh }).finally(() => {
    __inFlightSubscribePromise = null;
  });
  return __inFlightSubscribePromise;
}

async function _subscribeInternal({ forceRefresh = false } = {}) {
  if (!isSecureOrigin()) {
    lastDiagnosticAttempt = {
      status: "FAIL",
      code: "INSECURE_CONTEXT",
      message: "Push notifications require HTTPS (or localhost).",
      permissionBefore: getPermission(),
      permissionAfter: getPermission(),
      timestamp: new Date().toISOString(),
    };
    return errorResponse("INSECURE_CONTEXT", "Push notifications require a secure HTTPS connection.");
  }

  if (!isSupported()) {
    lastDiagnosticAttempt = {
      status: "FAIL",
      code: "UNSUPPORTED",
      message: "Notification, ServiceWorker, or PushManager API missing.",
      permissionBefore: "unsupported",
      permissionAfter: "unsupported",
      timestamp: new Date().toISOString(),
    };
    return errorResponse("UNSUPPORTED", "Push notifications are not supported on this device/browser.");
  }

  const permissionBefore = Notification.permission;
  let permission = permissionBefore;
  if (permission === "denied") {
    lastDiagnosticAttempt = {
      status: "FAIL",
      code: "PERMISSION_DENIED",
      message: "Browser permission is already denied.",
      permissionBefore,
      permissionAfter: permission,
      timestamp: new Date().toISOString(),
    };
    return errorResponse(
      "PERMISSION_DENIED",
      "Notifications are blocked in your browser settings. Please allow notifications for this site to receive alerts."
    );
  }

  if (permission !== "granted") {
    const req = await Notification.requestPermission();
    permission = req;
    if (permission !== "granted") {
      const code = permission === "denied" ? "PERMISSION_DENIED" : "PERMISSION_DISMISSED";
      lastDiagnosticAttempt = {
        status: "FAIL",
        code,
        message: permission === "denied" ? "User denied notification permission." : "User dismissed permission prompt.",
        permissionBefore,
        permissionAfter: permission,
        timestamp: new Date().toISOString(),
      };
      return errorResponse(
        code,
        permission === "denied"
          ? "Notification permission was denied. Enable it in browser site settings."
          : "Notification permission prompt was dismissed. Tap Enable Notifications to try again."
      );
    }
  }

  try {
    const reg = await getServiceWorkerRegistration();

    let publicKey = ENV_VAPID_PUBLIC_KEY;
    if (!publicKey) {
      const statusRes = await fetch("/api/push/subscribe", { method: "GET", credentials: "include" });
      if (statusRes.ok) {
        const statusJson = await statusRes.json();
        publicKey = statusJson?.publicKey || statusJson?.data?.publicKey || "";
      }
    }

    if (isIosInstallationRequired()) {
      return errorResponse(
        "INSTALLATION_REQUIRED",
        "On iOS Safari, install this app to your Home Screen first (Share → Add to Home Screen) to enable push notifications."
      );
    }

    if (!publicKey) {
      return errorResponse("VAPID_MISSING", "Push notification server key is not configured.");
    }

    const expectedKeyBytes = urlBase64ToUint8Array(publicKey);
    let pushSub = await reg.pushManager.getSubscription();

    // Rotate stale browser subscription if explicitly requested or if VAPID key mismatched
    if (pushSub && forceRefresh) {
      await pushSub.unsubscribe().catch(() => {});
      pushSub = null;
    }

    if (pushSub?.options?.applicationServerKey) {
      const currentKeyBytes = new Uint8Array(pushSub.options.applicationServerKey);
      const keysMatch =
        currentKeyBytes.length === expectedKeyBytes.length &&
        currentKeyBytes.every((b, idx) => b === expectedKeyBytes[idx]);
      if (!keysMatch) {
        await pushSub.unsubscribe().catch(() => {});
        pushSub = null;
      }
    }

    if (!pushSub) {
      try {
        pushSub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: expectedKeyBytes,
        });
      } catch (subErr) {
        // Recover from InvalidStateError when browser holds a mismatched applicationServerKey
        if (subErr?.name === "InvalidStateError") {
          const existing = await reg.pushManager.getSubscription().catch(() => null);
          if (existing) {
            await existing.unsubscribe().catch(() => {});
          }
          pushSub = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: expectedKeyBytes,
          });
        } else {
          throw subErr;
        }
      }
    }

    const res = await fetch("/api/push/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ subscription: pushSub.toJSON() }),
    });

    const json = await res.json();
    if (res.ok && json.ok) {
      invalidateStatusCache();
    }
    if (!res.ok || !json.ok) {
      lastDiagnosticAttempt = {
        status: "FAIL",
        code: json.code || "SUBSCRIBE_FAILED",
        message: json.message || "Backend rejected subscription.",
        permissionBefore,
        permissionAfter: permission,
        timestamp: new Date().toISOString(),
      };
      return errorResponse(json.code || "SUBSCRIBE_FAILED", json.message || "Failed to register notification subscription.");
    }

    lastDiagnosticAttempt = {
      status: "PASS",
      code: "SUBSCRIBED",
      message: "Browser subscription saved and verified on backend.",
      permissionBefore,
      permissionAfter: permission,
      timestamp: new Date().toISOString(),
    };

    return successResponse({
      subscribed: true,
      hasCurrentDevice: true,
      deviceCount: json?.data?.deviceCount || 1,
      permission,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    lastDiagnosticAttempt = {
      status: "FAIL",
      code: "SUBSCRIBE_ERROR",
      message: err?.message || "Could not enable push notifications.",
      permissionBefore,
      permissionAfter: permission,
      timestamp: new Date().toISOString(),
    };
    return errorResponse("SUBSCRIBE_ERROR", err.message || "Could not enable push notifications.");
  }
}

export function isIosInstallationRequired() {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  const isIos =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (!isIos) return false;
  const isStandalone =
    window.navigator.standalone === true ||
    window.matchMedia?.("(display-mode: standalone)")?.matches === true;
  return !isStandalone;
}

export async function unsubscribe() {
  if (!isSupported()) {
    return errorResponse("UNSUPPORTED", "Push notifications are not supported on this browser.");
  }

  try {
    const localSub = await getCurrentSubscription();
    const endpoint = localSub?.endpoint || "";

    const res = await fetch("/api/push/unsubscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ endpoint }),
    }).catch(() => null);

    if (localSub) {
      await localSub.unsubscribe().catch(() => {});
    }

    if (res && !res.ok) {
      const json = await res.json().catch(() => ({}));
      return errorResponse(json.code || "UNSUBSCRIBE_FAILED", json.message || "Failed to disable notifications on server.");
    }

    return successResponse({
      unsubscribed: true,
      subscribed: false,
      hasCurrentDevice: false,
    });
  } catch (err) {
    return errorResponse("UNSUBSCRIBE_ERROR", err.message || "Failed to disable notifications.");
  }
}

export async function getDiagnostics() {
  const secureContext = isSecureOrigin();
  const notificationSupported = typeof window !== "undefined" && "Notification" in window;
  const swSupported = typeof navigator !== "undefined" && "serviceWorker" in navigator;
  const pushManagerSupported = typeof window !== "undefined" && "PushManager" in window;
  const permission = notificationSupported ? Notification.permission : "unsupported";

  let swRegistered = false;
  let swActive = false;
  let swWaiting = false;
  let swController = false;
  let swScope = null;
  let hasLocalBrowserSub = false;

  if (swSupported) {
    try {
      const reg = await navigator.serviceWorker.getRegistration("/");
      if (reg) {
        swRegistered = true;
        swActive = Boolean(reg.active);
        swWaiting = Boolean(reg.waiting);
        swScope = reg.scope ? new URL(reg.scope).pathname : "/";
        if (pushManagerSupported) {
          const sub = await reg.pushManager.getSubscription().catch(() => null);
          hasLocalBrowserSub = Boolean(sub);
        }
      }
      swController = Boolean(navigator.serviceWorker.controller);
    } catch {
      // ignore SW inspection error
    }
  }

  return {
    secureContext,
    notificationSupported,
    swSupported,
    pushManagerSupported,
    permission,
    swRegistered,
    swActive,
    swWaiting,
    swController,
    swScope,
    hasLocalBrowserSub,
    lastAttempt: lastDiagnosticAttempt,
  };
}

export const pushService = {
  isSupported,
  isSecureOrigin,
  isIosInstallationRequired,
  getPermission,
  getStatus,
  getDiagnostics,
  getCurrentSubscription,
  requestPermission,
  subscribe,
  unsubscribe,
};

export default pushService;
