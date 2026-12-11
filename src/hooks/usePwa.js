"use client";

import { useState, useEffect, useCallback } from "react";
import { toast } from "sonner";

const PWA_DISMISSED_KEY = "dmi_pwa_prompt_dismissed_until";
const PWA_SESSION_DISMISSED_KEY = "dmi_pwa_popup_dismissed_session";
const DISMISS_DURATION_MS = 14 * 24 * 60 * 60 * 1000; // 14 days

let sharedState = {
  deferredPrompt: null,
  isInstalled: false,
  isIOS: false,
  platform: "desktop_chromium",
  isDismissed: false,
  isOnline: true,
  isWaitingUpdate: false,
  waitingWorker: null,
};

const subscribers = new Set();
let initialized = false;

function notifySubscribers() {
  const snapshot = { ...sharedState };
  subscribers.forEach((listener) => listener(snapshot));
}

function updateSharedState(patch) {
  sharedState = { ...sharedState, ...patch };
  notifySubscribers();
}

function detectStandalone() {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: fullscreen)").matches ||
    window.navigator.standalone === true
  );
}

function detectPlatform(isStandalone) {
  if (typeof window === "undefined") return { isIOS: false, platform: "desktop_chromium" };
  const ua = window.navigator.userAgent.toLowerCase();
  const isAppleDevice = /iphone|ipad|ipod/.test(ua);
  const isSafari = /safari/.test(ua) && !/chrome|crios|fxios|edgios/.test(ua);
  const isAndroid = /android/.test(ua);
  const isChromium = /chrome|chromium|edg/.test(ua) && !/opr|opera/.test(ua);

  if (isAppleDevice && isSafari) {
    return { isIOS: !isStandalone, platform: "ios_safari" };
  }
  if (isAndroid) {
    return { isIOS: false, platform: isChromium ? "android_chrome" : "other" };
  }
  if (isChromium) {
    return { isIOS: false, platform: "desktop_chromium" };
  }
  return { isIOS: false, platform: "other" };
}

function initPwaListenersOnce() {
  if (initialized || typeof window === "undefined") return;
  initialized = true;

  const isStandalone = detectStandalone();
  const sessionDismissed = sessionStorage.getItem(PWA_SESSION_DISMISSED_KEY) === "true";
  const dismissedUntil = localStorage.getItem(PWA_DISMISSED_KEY);
  const windowDismissed = Boolean(dismissedUntil && Date.now() < parseInt(dismissedUntil, 10));
  const dismissed = sessionDismissed || windowDismissed;
  const { isIOS, platform } = detectPlatform(isStandalone);

  sharedState = {
    ...sharedState,
    isOnline: navigator.onLine,
    isInstalled: isStandalone,
    isDismissed: dismissed,
    isIOS,
    platform,
  };

  window.addEventListener("online", () => updateSharedState({ isOnline: true }));
  window.addEventListener("offline", () => updateSharedState({ isOnline: false }));

  const standaloneMedia = window.matchMedia("(display-mode: standalone)");
  const fullscreenMedia = window.matchMedia("(display-mode: fullscreen)");
  const handleDisplayModeChange = () => {
    const installed = detectStandalone();
    if (installed !== sharedState.isInstalled) {
      updateSharedState({ isInstalled: installed });
    }
  };
  standaloneMedia.addEventListener?.("change", handleDisplayModeChange);
  fullscreenMedia.addEventListener?.("change", handleDisplayModeChange);

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    updateSharedState({ deferredPrompt: e });
  });

  window.addEventListener("appinstalled", () => {
    updateSharedState({
      isInstalled: true,
      isIOS: false,
      deferredPrompt: null,
    });
  });

  if ("serviceWorker" in navigator) {
    if (process.env.NODE_ENV === "production") {
      navigator.serviceWorker
        .register("/sw.js")
        .then((reg) => {
          if (reg.waiting) {
            updateSharedState({ waitingWorker: reg.waiting, isWaitingUpdate: true });
          }
          reg.addEventListener("updatefound", () => {
            const newWorker = reg.installing;
            if (!newWorker) return;
            newWorker.addEventListener("statechange", () => {
              if (newWorker.state === "installed" && navigator.serviceWorker.controller) {
                updateSharedState({ waitingWorker: newWorker, isWaitingUpdate: true });
                toast.info("A new version of DMI Hostel is available!", {
                  duration: 10000,
                  action: {
                    label: "Refresh Now",
                    onClick: () => {
                      newWorker.postMessage({ type: "SKIP_WAITING" });
                      window.location.reload();
                    },
                  },
                });
              }
            });
          });
        })
        .catch(() => {
          // SW registration failed (e.g. unsupported host)
        });

      let refreshing = false;
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (!refreshing) {
          refreshing = true;
          window.location.reload();
        }
      });
    } else {
      navigator.serviceWorker.getRegistrations().then((registrations) => {
        for (const registration of registrations) {
          registration.unregister();
        }
      });
      if (typeof caches !== "undefined") {
        caches.keys().then((keys) => {
          keys.forEach((key) => caches.delete(key));
        });
      }
    }
  }
}

export function usePwa() {
  const [state, setState] = useState(() => ({ ...sharedState }));

  useEffect(() => {
    initPwaListenersOnce();
    const syncTimer = setTimeout(() => setState({ ...sharedState }), 0);
    subscribers.add(setState);
    return () => {
      clearTimeout(syncTimer);
      subscribers.delete(setState);
    };
  }, []);

  const triggerInstall = useCallback(async () => {
    const promptEvent = sharedState.deferredPrompt;
    if (!promptEvent) {
      return { supported: false, outcome: "unavailable" };
    }
    try {
      promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      updateSharedState({
        deferredPrompt: null,
        ...(outcome === "accepted" ? { isInstalled: true, isIOS: false } : {}),
      });
      return { supported: true, outcome };
    } catch {
      updateSharedState({ deferredPrompt: null });
      return { supported: false, outcome: "error" };
    }
  }, []);

  const promptInstall = useCallback(async () => {
    const res = await triggerInstall();
    return res.outcome === "accepted";
  }, [triggerInstall]);

  const dismissInstall = useCallback(() => {
    if (typeof window !== "undefined") {
      sessionStorage.setItem(PWA_SESSION_DISMISSED_KEY, "true");
      const expiry = Date.now() + DISMISS_DURATION_MS;
      localStorage.setItem(PWA_DISMISSED_KEY, expiry.toString());
    }
    updateSharedState({ isDismissed: true });
  }, []);

  const applyUpdate = useCallback(() => {
    if (sharedState.waitingWorker) {
      sharedState.waitingWorker.postMessage({ type: "SKIP_WAITING" });
      window.location.reload();
    }
  }, []);

  const hasNativePrompt = Boolean(state.deferredPrompt) && !state.isInstalled;
  const isInstallable = hasNativePrompt && !state.isDismissed;

  return {
    isInstallable,
    hasNativePrompt,
    isInstalled: state.isInstalled,
    isIOS: state.isIOS,
    platform: state.platform,
    isDismissed: state.isDismissed,
    isOnline: state.isOnline,
    isWaitingUpdate: state.isWaitingUpdate,
    promptInstall,
    triggerInstall,
    dismissInstall,
    applyUpdate,
  };
}

export default usePwa;
