"use client";

import React, { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Bell, BellOff, CheckCircle2, AlertTriangle, Smartphone, Loader2 } from "lucide-react";
import { pushService } from "@/lib/services/pushService";

const PUSH_STATUS_CACHE_KEY = "dmi_push_card_status";

function readCachedPushStatus() {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(PUSH_STATUS_CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeCachedPushStatus(next) {
  if (typeof window === "undefined" || !next) return;
  try {
    sessionStorage.setItem(PUSH_STATUS_CACHE_KEY, JSON.stringify(next));
  } catch {}
}

function getPlatformPermissionHelp() {
  if (typeof navigator === "undefined") {
    return "Manage notification permissions in your browser or device settings.";
  }
  const ua = navigator.userAgent || "";
  if (/iPad|iPhone|iPod/.test(ua)) {
    return "Manage notifications in iPhone/iPad Settings → Notifications for this installed app.";
  }
  if (/Android/i.test(ua)) {
    return "Manage notifications in Android Settings → Apps → Chrome/DMI Hostel → Notifications.";
  }
  return "Manage notifications using the site settings icon in your browser address bar.";
}

export function PushNotificationCard({ compact = false }) {
  const cached = readCachedPushStatus();
  const [loading, setLoading] = useState(!cached);
  const [requesting, setRequesting] = useState(false);
  const [status, setStatus] = useState(
    cached || {
      supported: true,
      requiresInstallation: false,
      permission: "default",
      subscribed: false,
      hasCurrentDevice: false,
      deviceCount: 0,
      serverVerified: true,
    }
  );

  const syncStatus = useCallback(async () => {
    try {
      const iosNeedsInstall = pushService.isIosInstallationRequired();
      if (iosNeedsInstall) {
        return {
          supported: false,
          requiresInstallation: true,
          permission: "default",
          subscribed: false,
          hasCurrentDevice: false,
          deviceCount: 0,
          serverVerified: true,
        };
      }

      let res = await pushService.getStatus();
      // Silently create or rotate stale device subscription when OS permission is already granted
      if (
        res?.ok &&
        res.data?.supported !== false &&
        res.data?.permission === "granted" &&
        (!res.data?.hasCurrentDevice || !res.data?.subscribed)
      ) {
        const isStaleLocalSub = Boolean(res.data?.hasLocalBrowserSub && !res.data?.hasCurrentDevice);
        const subRes = await pushService.subscribe({ forceRefresh: isStaleLocalSub }).catch(() => null);
        if (subRes?.ok) {
          res = await pushService.getStatus({ force: true });
        }
      }

      if (res?.ok && res.data) {
        return {
          supported: res.data.supported !== false,
          requiresInstallation: Boolean(res.data.requiresInstallation),
          permission: res.data.permission || "default",
          subscribed: Boolean(res.data.subscribed),
          hasCurrentDevice: Boolean(res.data.hasCurrentDevice),
          deviceCount: Number(res.data.deviceCount || 0),
          serverVerified: res.data.serverVerified !== false,
        };
      }
      return null;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    syncStatus().then((nextStatus) => {
      if (!mounted) return;
      if (nextStatus) {
        setStatus(nextStatus);
        writeCachedPushStatus(nextStatus);
      }
      setLoading(false);
    });
    return () => {
      mounted = false;
    };
  }, [syncStatus]);

  // One-time permission onboarding action when permission is still "default"
  // (NOT an ON/OFF toggle — no disable button exists in the UI)
  const handleAllowNotifications = async () => {
    if (requesting) return;
    setRequesting(true);
    try {
      const res = await pushService.subscribe();
      if (res?.ok) {
        toast.success("Notifications enabled on this device.");
      } else {
        toast.error(res?.message || "Could not enable notifications. Please check device settings.");
      }
      const nextStatus = await syncStatus();
      if (nextStatus) {
        setStatus(nextStatus);
        writeCachedPushStatus(nextStatus);
      }
    } catch (err) {
      toast.error(err?.message || "Unable to connect to notification service. Please try again.");
    } finally {
      setRequesting(false);
    }
  };

  const isActive =
    status.supported &&
    !status.requiresInstallation &&
    status.permission === "granted" &&
    status.hasCurrentDevice &&
    status.subscribed;

  const isDenied =
    status.supported &&
    !status.requiresInstallation &&
    status.permission === "denied";

  const needsPermissionPrompt =
    !loading &&
    status.supported &&
    !status.requiresInstallation &&
    status.permission === "default";

  let badgeText = "Checking...";
  let badgeClass = "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700";
  let description = "Checking device notification status.";
  let StatusIcon = Bell;

  if (!loading) {
    if (status.requiresInstallation) {
      badgeText = "Install Required";
      badgeClass = "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60";
      description = "Add this app to your Home Screen to receive push notifications on iOS.";
      StatusIcon = Smartphone;
    } else if (!status.supported) {
      badgeText = "Not Supported";
      badgeClass = "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700";
      description = "This browser does not support Web Push notifications.";
      StatusIcon = BellOff;
    } else if (isActive) {
      badgeText = "Notifications Active";
      badgeClass = "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60";
      description = "Push notifications are active on this device. Manage permissions in your device or browser settings.";
      StatusIcon = CheckCircle2;
    } else if (isDenied) {
      badgeText = "Blocked in Settings";
      badgeClass = "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60";
      description = `Notifications are disabled externally. ${getPlatformPermissionHelp()}`;
      StatusIcon = AlertTriangle;
    } else if (status.permission === "granted") {
      badgeText = "Syncing Device...";
      badgeClass = "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/60";
      description = "Permission is granted. Tap Allow Notifications if this device is still registering.";
      StatusIcon = Bell;
    } else {
      badgeText = "Permission Needed";
      badgeClass = "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60";
      description = "Allow notifications once to receive hostel and outpass updates on this device.";
      StatusIcon = Bell;
    }
  }

  return (
    <div
      className={`rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm ${
        compact ? "p-3 sm:p-3.5" : "p-3.5 sm:p-4"
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-[#3446a5] dark:text-indigo-300">
            <Bell className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Push Notifications
              </h3>
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${badgeClass}`}
              >
                <StatusIcon className="h-3 w-3 shrink-0" />
                {badgeText}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {description}
            </p>
          </div>
        </div>

        {(needsPermissionPrompt || (!loading && status.supported && !status.requiresInstallation && status.permission === "granted" && !isActive)) && (
          <button
            type="button"
            onClick={handleAllowNotifications}
            disabled={requesting}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#3446a5] px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-[#2a398a] disabled:opacity-60 cursor-pointer"
          >
            {requesting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {requesting ? "Registering..." : "Allow Notifications"}
          </button>
        )}
      </div>
    </div>
  );
}
