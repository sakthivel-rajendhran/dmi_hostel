"use client";

import { useState, useEffect, useCallback } from "react";
import { toast } from "sonner";

const PWA_DISMISSED_KEY = "dmi_pwa_prompt_dismissed_until";
const PWA_SESSION_DISMISSED_KEY = "dmi_pwa_popup_dismissed_session";
const DISMISS_DURATION_MS = 14 * 24 * 60 * 60 * 1000; // 14 days

export function usePwa() {
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [isInstallable, setIsInstallable] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [isDismissed, setIsDismissed] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [isWaitingUpdate, setIsWaitingUpdate] = useState(false);
  const [waitingWorker, setWaitingWorker] = useState(null);

  useEffect(() => {
    if (typeof window === "undefined") return;

    // 1. Connection status & initial browser checks (deferred to avoid synchronous setState in effect)
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      window.navigator.standalone === true;

    const sessionDismissed = sessionStorage.getItem(PWA_SESSION_DISMISSED_KEY) === "true";
    const dismissedUntil = localStorage.getItem(PWA_DISMISSED_KEY);
    const windowDismissed = Boolean(dismissedUntil && Date.now() < parseInt(dismissedUntil, 10));
    const dismissed = sessionDismissed || windowDismissed;

    const userAgent = window.navigator.userAgent.toLowerCase();
    const isAppleDevice = /iphone|ipad|ipod/.test(userAgent);
    const isSafari = /safari/.test(userAgent) && !/chrome|crios|fxios/.test(userAgent);

    const initTimer = setTimeout(() => {
      setIsOnline(navigator.onLine);
      setIsInstalled(isStandalone);
      setIsDismissed(dismissed);
      setIsIOS(isAppleDevice && isSafari && !isStandalone);
    }, 0);

    // 5. Intercept beforeinstallprompt & appinstalled
    const handleBeforeInstall = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
      if (!dismissed && !isStandalone) {
        setIsInstallable(true);
      }
    };
    const handleAppInstalled = () => {
      setIsInstalled(true);
      setIsInstallable(false);
      setDeferredPrompt(null);
    };
    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("appinstalled", handleAppInstalled);

    // 6. Register Service Worker and listen for updates (production only)
    if ("serviceWorker" in navigator) {
      if (process.env.NODE_ENV === "production") {
        navigator.serviceWorker
          .register("/sw.js")
          .then((reg) => {
            // Check if a worker is waiting
            if (reg.waiting) {
              setWaitingWorker(reg.waiting);
              setIsWaitingUpdate(true);
            }

            reg.addEventListener("updatefound", () => {
              const newWorker = reg.installing;
              if (!newWorker) return;

              newWorker.addEventListener("statechange", () => {
                if (newWorker.state === "installed" && navigator.serviceWorker.controller) {
                  setWaitingWorker(newWorker);
                  setIsWaitingUpdate(true);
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
          .catch((err) => {
            // SW registration failed (e.g. unsupported host)
          });

        // Reload when new worker takes control
        let refreshing = false;
        navigator.serviceWorker.addEventListener("controllerchange", () => {
          if (!refreshing) {
            refreshing = true;
            window.location.reload();
          }
        });
      } else {
        // In development: unregister any stale service workers & clear caches to prevent chunk mismatch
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

    return () => {
      clearTimeout(initTimer);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  const promptInstall = useCallback(async () => {
    if (!deferredPrompt) return false;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    setDeferredPrompt(null);
    setIsInstallable(false);
    if (outcome === "accepted") {
      setIsInstalled(true);
    }
    return outcome === "accepted";
  }, [deferredPrompt]);

  const dismissInstall = useCallback(() => {
    sessionStorage.setItem(PWA_SESSION_DISMISSED_KEY, "true");
    const expiry = Date.now() + DISMISS_DURATION_MS;
    localStorage.setItem(PWA_DISMISSED_KEY, expiry.toString());
    setIsDismissed(true);
    setIsInstallable(false);
  }, []);

  const applyUpdate = useCallback(() => {
    if (waitingWorker) {
      waitingWorker.postMessage({ type: "SKIP_WAITING" });
      window.location.reload();
    }
  }, [waitingWorker]);

  return {
    isInstallable,
    isInstalled,
    isIOS,
    isDismissed,
    isOnline,
    isWaitingUpdate,
    promptInstall,
    dismissInstall,
    applyUpdate,
  };
}
