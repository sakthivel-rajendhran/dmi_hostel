/**
 * Real Web Push Notification Service (VAPID + Service Worker + MySQL)
 * Handles explicit user opt-in/opt-out and device push subscriptions without duplicate SW registrations.
 */

import { successResponse, errorResponse } from "./base.js";

const ENV_VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "";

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
    reg = await navigator.serviceWorker.register("/sw.js");
  }
  await navigator.serviceWorker.ready;
  return reg;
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

export async function getStatus() {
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
      return successResponse({
        supported: true,
        permission,
        subscribed: Boolean(serverData.subscribed),
        hasCurrentDevice,
        hasLocalBrowserSub: Boolean(localSub),
        deviceCount: Number(serverData.deviceCount || 0),
        publicKey: json?.publicKey || serverData.publicKey || ENV_VAPID_PUBLIC_KEY,
      });
    }
  } catch {
    // non-fatal network fallback
  }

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

export async function subscribe() {
  if (!isSupported()) {
    return errorResponse("UNSUPPORTED", "Push notifications are not supported on this device/browser.");
  }

  let permission = Notification.permission;
  if (permission === "denied") {
    return errorResponse(
      "PERMISSION_DENIED",
      "Notifications are blocked in your browser settings. Please allow notifications for this site to receive alerts."
    );
  }

  if (permission !== "granted") {
    const req = await Notification.requestPermission();
    permission = req;
    if (permission !== "granted") {
      return errorResponse("PERMISSION_DENIED", "Notification permission was not granted.");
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

    // If an existing browser subscription was created with a different VAPID key, rotate it cleanly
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
    if (!res.ok || !json.ok) {
      return errorResponse(json.code || "SUBSCRIBE_FAILED", json.message || "Failed to register notification subscription.");
    }

    return successResponse({
      subscribed: true,
      hasCurrentDevice: true,
      deviceCount: json?.data?.deviceCount || 1,
      permission,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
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

export const pushService = {
  isSupported,
  isIosInstallationRequired,
  getPermission,
  getStatus,
  getCurrentSubscription,
  requestPermission,
  subscribe,
  unsubscribe,
};

export default pushService;
