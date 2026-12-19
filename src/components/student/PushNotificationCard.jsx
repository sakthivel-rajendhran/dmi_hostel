"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Bell, BellOff, BellRing, CheckCircle2, AlertTriangle, RefreshCw, Smartphone, Info, Bug, ChevronDown, ChevronUp } from "lucide-react";
import { pushService } from "@/lib/services/pushService";
import { useAuth } from "@/hooks/use-auth.js";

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

export function PushNotificationCard({ compact = false }) {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState({
    supported: true,
    requiresInstallation: false,
    permission: "default",
    subscribed: false,
    hasCurrentDevice: false,
    deviceCount: 0,
    serverVerified: true,
  });
  const [subscribeFailed, setSubscribeFailed] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [diagnostics, setDiagnostics] = useState(null);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [canShowDiagnostics, setCanShowDiagnostics] = useState(
    process.env.NODE_ENV !== "production"
  );

  const fetchStatus = useCallback(async () => {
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

      const [res, diag] = await Promise.all([
        pushService.getStatus(),
        pushService.getDiagnostics(),
      ]);
      const nextStatus =
        res?.ok && res.data
          ? {
              supported: res.data.supported !== false,
              requiresInstallation: Boolean(res.data.requiresInstallation),
              permission: res.data.permission || "default",
              subscribed: Boolean(res.data.subscribed),
              hasCurrentDevice: Boolean(res.data.hasCurrentDevice),
              deviceCount: Number(res.data.deviceCount || 0),
              serverVerified: res.data.serverVerified !== false,
            }
          : null;
      return { status: nextStatus, diag: diag || null };
    } catch {
      return null;
    }
  }, []);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    const result = await fetchStatus();
    if (result?.diag) setDiagnostics(result.diag);
    if (result?.status) setStatus(result.status);
    setLoading(false);
  }, [fetchStatus]);

  useEffect(() => {
    let mounted = true;
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const hasFlag = params.get("pushDebug") === "1" || window.localStorage?.getItem("dmi_push_debug") === "1";
      if (hasFlag) {
        Promise.resolve().then(() => {
          if (mounted) setCanShowDiagnostics(true);
        });
      }
    }
    fetchStatus().then((result) => {
      if (!mounted) return;
      if (result?.diag) setDiagnostics(result.diag);
      if (result?.status) setStatus(result.status);
      setLoading(false);
    });
    return () => {
      mounted = false;
    };
  }, [fetchStatus]);

  const handleEnable = async () => {
    if (busy) return;
    setBusy(true);
    setFeedback(null);
    setSubscribeFailed(false);

    try {
      const res = await pushService.subscribe();
      if (res?.ok) {
        setFeedback({
          type: "success",
          text: "Push notifications are now active on this device.",
        });
        await loadStatus();
      } else {
        const code = res?.code || "";
        if (code !== "PERMISSION_DENIED" && code !== "PERMISSION_DISMISSED" && code !== "INSTALLATION_REQUIRED" && code !== "UNSUPPORTED") {
          setSubscribeFailed(true);
        }
        setFeedback({
          type: "error",
          text: res?.message || "Failed to enable push notifications.",
        });
        await loadStatus();
      }
    } catch (err) {
      setSubscribeFailed(true);
      setFeedback({
        type: "error",
        text: err?.message || "Failed to enable push notifications.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async () => {
    if (busy) return;
    setBusy(true);
    setFeedback(null);
    setSubscribeFailed(false);

    try {
      const res = await pushService.unsubscribe();
      if (res?.ok) {
        setFeedback({
          type: "info",
          text: "Push notifications have been disabled for this device.",
        });
      } else {
        setFeedback({
          type: "error",
          text: res?.message || "Could not disable notifications cleanly.",
        });
      }
      await loadStatus();
    } finally {
      setBusy(false);
    }
  };

  const isEnabledOnDevice =
    status.supported &&
    !status.requiresInstallation &&
    status.permission === "granted" &&
    status.hasCurrentDevice &&
    status.subscribed;

  const isDenied = status.supported && !status.requiresInstallation && status.permission === "denied";

  let statusLabel = "Notifications Disabled";
  let statusBadgeClass = "bg-[#f6f0df] text-[#3446a5] border-[#3446a5]/25";
  let StatusIcon = Bell;

  if (loading) {
    statusLabel = "Checking Status...";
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
    statusLabel = "Permission Required";
    statusBadgeClass = isDenied
      ? "bg-rose-50 text-rose-700 border-rose-200"
      : "bg-[#f6f0df] text-[#3446a5] border-[#3446a5]/30";
    StatusIcon = isDenied ? AlertTriangle : BellRing;
  }

  return (
    <div
      className={`rounded-2xl border border-[#3446a5]/15 bg-white shadow-sm ${
        compact ? "p-4 sm:p-5" : "p-5 sm:p-6"
      }`}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#f6f0df] text-[#3446a5] border border-[#3446a5]/15">
            <StatusIcon className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-bold text-slate-900">Push Notifications</h3>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusBadgeClass}`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isEnabledOnDevice
                      ? "bg-emerald-500"
                      : isDenied || subscribeFailed
                      ? "bg-rose-500"
                      : status.requiresInstallation
                      ? "bg-amber-500"
                      : "bg-[#3446a5]"
                  }`}
                />
                {statusLabel}
              </span>
            </div>
            <p className="mt-1 text-sm text-slate-600">
              Receive important hostel updates and notifications directly on your device.
            </p>
            {isEnabledOnDevice && status.deviceCount > 0 && (
              <p className="mt-1 text-xs font-medium text-emerald-700">
                Active on this device ({status.deviceCount} active {status.deviceCount === 1 ? "device" : "devices"} registered).
              </p>
            )}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {!loading && status.requiresInstallation ? (
            <button
              type="button"
              onClick={loadStatus}
              className="inline-flex items-center gap-2 rounded-xl border border-[#3446a5]/25 bg-[#f6f0df] px-4 py-2.5 text-sm font-semibold text-[#3446a5] transition hover:bg-[#efe6cc]"
            >
              <RefreshCw className="h-4 w-4" />
              Re-check Status
            </button>
          ) : !loading && !status.supported ? null : isEnabledOnDevice ? (
            <button
              type="button"
              disabled={busy || loading}
              onClick={handleDisable}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm font-semibold text-rose-700 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <BellOff className="h-4 w-4" />
              {busy ? "Disabling..." : "Disable Notifications"}
            </button>
          ) : isDenied ? (
            <button
              type="button"
              disabled={busy || loading}
              onClick={loadStatus}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#3446a5]/25 bg-[#f6f0df] px-4 py-2.5 text-sm font-semibold text-[#3446a5] transition hover:bg-[#efe6cc] disabled:opacity-60"
            >
              <RefreshCw className="h-4 w-4" />
              Re-check Status
            </button>
          ) : (
            <button
              type="button"
              disabled={busy || loading}
              onClick={handleEnable}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#3446a5] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#2a398a] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <BellRing className="h-4 w-4" />
              {busy ? "Enabling..." : "Enable Notifications"}
            </button>
          )}
        </div>
      </div>

      {!loading && status.requiresInstallation && (
        <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-[#f6f0df] p-3 text-xs text-slate-700">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#3446a5]" />
          <div>
            <span className="font-semibold text-slate-900">iOS Home Screen Installation Required:</span>{" "}
            Tap the Safari <strong>Share</strong> button, choose <strong>Add to Home Screen</strong>, open the installed app from your Home Screen, and then tap <strong>Enable Notifications</strong>.
          </div>
        </div>
      )}

      {!loading && isDenied && (
        <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50/70 p-3 text-xs text-rose-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <div>
            <span className="font-semibold">Notifications are blocked by your browser.</span>{" "}
            {getPlatformPermissionHelp()}
          </div>
        </div>
      )}

      {!loading && !status.supported && !status.requiresInstallation && (
        <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
          <span>
            Web Push notifications are not supported in this browser. Please use Chrome, Edge, Firefox, or Safari (16.4+ installed to Home Screen).
          </span>
        </div>
      )}

      {feedback && (
        <div
          className={`mt-3 rounded-xl border px-3 py-2 text-xs font-medium ${
            feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : feedback.type === "error"
              ? "border-rose-200 bg-rose-50 text-rose-800"
              : "border-[#3446a5]/20 bg-[#f6f0df] text-[#3446a5]"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {canShowDiagnostics && diagnostics && (
        <div className="mt-3 rounded-xl border border-[#3446a5]/20 bg-[#f6f0df]/60 p-3 text-xs">
          <button
            type="button"
            onClick={() => setShowDiagnostics((prev) => !prev)}
            className="flex w-full items-center justify-between font-semibold text-[#3446a5]"
          >
            <span className="inline-flex items-center gap-1.5">
              <Bug className="h-3.5 w-3.5" />
              Developer Push Diagnostics
            </span>
            {showDiagnostics ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>

          {showDiagnostics && (
            <div className="mt-2.5 grid grid-cols-1 gap-1.5 border-t border-[#3446a5]/15 pt-2.5 sm:grid-cols-2">
              {[
                ["Notification API", diagnostics.notificationSupported ? "PASS" : "FAIL"],
                ["Secure Context (HTTPS)", diagnostics.secureContext ? "PASS" : "FAIL"],
                ["PushManager API", diagnostics.pushManagerSupported ? "PASS" : "FAIL"],
                [
                  "Permission State",
                  diagnostics.permission === "granted"
                    ? "PASS (granted)"
                    : diagnostics.permission === "denied"
                    ? "FAIL (denied)"
                    : `WAITING (${diagnostics.permission})`,
                ],
                ["SW Registered", diagnostics.swRegistered ? `PASS (${diagnostics.swScope || "/"})` : "FAIL"],
                ["SW Active / Controller", diagnostics.swActive ? (diagnostics.swController ? "PASS" : "WAITING (no controller)") : "FAIL"],
                ["Browser Subscription", diagnostics.hasLocalBrowserSub ? "PASS" : "WAITING"],
                ["Backend Verified", status.hasCurrentDevice && status.serverVerified ? "PASS" : "WAITING"],
                ["Authenticated Role", user?.role ? `PASS (${user.role})` : "WAITING"],
                [
                  "Last Attempt",
                  `${diagnostics.lastAttempt?.status || "WAITING"}${
                    diagnostics.lastAttempt?.code ? ` (${diagnostics.lastAttempt.code})` : ""
                  }`,
                ],
              ].map(([label, val]) => {
                const isPass = val.startsWith("PASS");
                const isFail = val.startsWith("FAIL");
                return (
                  <div key={label} className="flex items-center justify-between rounded-lg bg-white/80 px-2.5 py-1.5">
                    <span className="text-slate-600">{label}</span>
                    <span
                      className={`font-semibold ${
                        isPass ? "text-emerald-700" : isFail ? "text-rose-700" : "text-amber-700"
                      }`}
                    >
                      {val}
                    </span>
                  </div>
                );
              })}
              {diagnostics.lastAttempt?.message && (
                <div className="sm:col-span-2 rounded-lg bg-white/80 px-2.5 py-1.5 text-[11px] text-slate-600">
                  Last detail: {diagnostics.lastAttempt.message}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default PushNotificationCard;
