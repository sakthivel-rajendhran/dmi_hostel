"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Bell, BellOff, BellRing, CheckCircle2, AlertTriangle, RefreshCw, Smartphone, Info } from "lucide-react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/Switch.jsx";
import { pushService } from "@/lib/services/pushService";

function getPlatformPermissionHelp() {
  if (typeof navigator === "undefined") {
    return "Open your browser site settings and allow Notifications for this site.";
  }
  const ua = navigator.userAgent || "";
  if (/iPad|iPhone|iPod/.test(ua)) {
    return "On iPhone/iPad: open Settings → Notifications (or Safari → Website Settings) for this installed app and turn Allow Notifications ON, then tap Re-check Status.";
  }
  if (/Android/i.test(ua)) {
    return "On Android Chrome: tap the lock/tune icon in the address bar (or Chrome Settings → Site settings → Notifications), allow notifications for this site, then tap Re-check Status.";
  }
  return "In your browser address bar, click the site settings/lock icon, change Notifications to Allow, then tap Re-check Status.";
}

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

export function PushNotificationCard({ compact = false }) {
  const cached = readCachedPushStatus();
  const [loading, setLoading] = useState(!cached);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(
    cached || {
      supported: true,
      requiresInstallation: false,
      permission: "default",
      subscribed: false,
      pushEnabled: true,
      hasCurrentDevice: false,
      deviceCount: 0,
      serverVerified: true,
    }
  );
  const [subscribeFailed, setSubscribeFailed] = useState(false);

  const fetchStatus = useCallback(async () => {
    try {
      const iosNeedsInstall = pushService.isIosInstallationRequired();
      if (iosNeedsInstall) {
        return {
          supported: false,
          requiresInstallation: true,
          permission: "default",
          subscribed: false,
          pushEnabled: false,
          hasCurrentDevice: false,
          deviceCount: 0,
          serverVerified: true,
        };
      }

      const res = await pushService.getStatus();
      if (res?.ok && res.data) {
        return {
          supported: res.data.supported !== false,
          requiresInstallation: Boolean(res.data.requiresInstallation),
          permission: res.data.permission || "default",
          subscribed: Boolean(res.data.subscribed),
          pushEnabled: res.data.pushEnabled !== false,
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

  const loadStatus = useCallback(async () => {
    setLoading(true);
    const nextStatus = await fetchStatus();
    if (nextStatus) setStatus(nextStatus);
    setLoading(false);
  }, [fetchStatus]);

  useEffect(() => {
    let mounted = true;
    fetchStatus().then((nextStatus) => {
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
  }, [fetchStatus]);

  const handleEnable = async () => {
    if (busy) return;
    setBusy(true);
    setSubscribeFailed(false);

    try {
      const res = await pushService.subscribe();
      if (res?.ok) {
        toast.success("Push notifications have been turned ON.");
        await loadStatus();
      } else {
        const code = res?.code || "";
        if (
          code !== "PERMISSION_DENIED" &&
          code !== "PERMISSION_DISMISSED" &&
          code !== "INSTALLATION_REQUIRED" &&
          code !== "UNSUPPORTED"
        ) {
          setSubscribeFailed(true);
        }
        toast.error(res?.message || "Push notification setting could not be updated.");
        await loadStatus();
      }
    } catch (err) {
      setSubscribeFailed(true);
      toast.error(err?.message || "Push notification setting could not be updated.");
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async () => {
    if (busy) return;
    setBusy(true);
    setSubscribeFailed(false);

    try {
      const res = await pushService.unsubscribe({ disablePreference: true });
      if (res?.ok) {
        toast.success("Push notifications have been turned OFF.");
      } else {
        toast.error(res?.message || "Push notification setting could not be updated.");
      }
      await loadStatus();
    } catch (err) {
      toast.error(err?.message || "Push notification setting could not be updated.");
    } finally {
      setBusy(false);
    }
  };

  const isEnabledOnDevice =
    status.supported &&
    !status.requiresInstallation &&
    status.permission === "granted" &&
    status.pushEnabled &&
    status.hasCurrentDevice &&
    status.subscribed;

  const handleToggle = (nextChecked) => {
    if (busy || loading) return;
    if (nextChecked) {
      handleEnable();
    } else {
      handleDisable();
    }
  };

  const isDenied = status.supported && !status.requiresInstallation && status.permission === "denied";

  let statusLabel = "Notifications Disabled";
  let statusBadgeClass = "bg-slate-100 text-slate-600 border-slate-200";
  let StatusIcon = Bell;

  if (loading) {
    statusLabel = "Checking...";
    statusBadgeClass = "bg-slate-100 text-slate-600 border-slate-200";
  } else if (status.requiresInstallation) {
    statusLabel = "Installation Required";
    statusBadgeClass = "bg-amber-50 text-amber-800 border-amber-200";
    StatusIcon = Smartphone;
  } else if (!status.supported) {
    statusLabel = "Browser Not Supported";
    statusBadgeClass = "bg-slate-100 text-slate-600 border-slate-200";
    StatusIcon = BellOff;
  } else if (subscribeFailed || status.serverVerified === false) {
    statusLabel = "Subscription Failed";
    statusBadgeClass = "bg-rose-50 text-rose-700 border-rose-200";
    StatusIcon = AlertTriangle;
  } else if (isEnabledOnDevice) {
    statusLabel = "Notifications Enabled";
    statusBadgeClass = "bg-emerald-50 text-emerald-700 border-emerald-200";
    StatusIcon = CheckCircle2;
  } else if (status.permission === "default" || isDenied) {
    statusLabel = isDenied ? "Permission Required" : "Notifications Disabled";
    statusBadgeClass = isDenied
      ? "bg-rose-50 text-rose-700 border-rose-200"
      : "bg-slate-100 text-slate-600 border-slate-200";
    StatusIcon = isDenied ? AlertTriangle : BellRing;
  }

  return (
    <div
      className={`rounded-2xl border border-[#3446a5]/15 bg-white shadow-sm ${
        compact ? "p-3 sm:p-3.5" : "p-3.5 sm:p-4"
      }`}
    >
      {/* Header Row: Icon + Title + Status Badge on Left, Switch on Right */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#f6f0df] text-[#3446a5] border border-[#3446a5]/15">
            <StatusIcon className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="text-sm font-bold text-slate-900">Push Notifications</h3>
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${statusBadgeClass}`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isEnabledOnDevice
                      ? "bg-emerald-500"
                      : isDenied || subscribeFailed
                      ? "bg-rose-500"
                      : status.requiresInstallation
                      ? "bg-amber-500"
                      : "bg-slate-400"
                  }`}
                />
                {statusLabel}
              </span>
            </div>
          </div>
        </div>

        <div className="shrink-0">
          {!loading && status.requiresInstallation ? (
            <button
              type="button"
              onClick={loadStatus}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#3446a5]/25 bg-[#f6f0df] px-3 py-1.5 text-xs font-semibold text-[#3446a5] transition hover:bg-[#efe6cc]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Re-check
            </button>
          ) : !loading && !status.supported ? null : isDenied ? (
            <button
              type="button"
              disabled={busy || loading}
              onClick={loadStatus}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#3446a5]/25 bg-[#f6f0df] px-3 py-1.5 text-xs font-semibold text-[#3446a5] transition hover:bg-[#efe6cc] disabled:opacity-60"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Re-check
            </button>
          ) : (
            <Switch
              checked={isEnabledOnDevice}
              onChange={handleToggle}
              disabled={busy || loading}
              aria-label="Push Notifications"
            />
          )}
        </div>
      </div>

      {/* Description underneath title and status badge */}
      <p className="mt-2 text-xs text-slate-600 leading-relaxed pl-11">
        Receive important hostel updates and notifications directly on your device.
      </p>

      {!loading && status.requiresInstallation && (
        <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-amber-200 bg-[#f6f0df] p-2.5 text-xs text-slate-700">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#3446a5]" />
          <span>
            <strong>iOS Home Screen Required:</strong> Tap Safari <strong>Share → Add to Home Screen</strong>, open the installed app, and turn notifications ON.
          </span>
        </div>
      )}

      {!loading && isDenied && (
        <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50/70 p-2.5 text-xs text-rose-800">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
          <span>
            <strong>Notifications blocked:</strong> {getPlatformPermissionHelp()}
          </span>
        </div>
      )}

      {!loading && !status.supported && !status.requiresInstallation && (
        <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-600">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
          <span>
            Web Push notifications are not supported in this browser. Use Chrome, Edge, Firefox, or Safari (16.4+ installed to Home Screen).
          </span>
        </div>
      )}
    </div>
  );
}

export default PushNotificationCard;
