"use client";

import React, { useState, useEffect, useCallback } from "react";
import { Bell, BellOff, BellRing, CheckCircle2, AlertTriangle, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/Button.jsx";
import { pushService } from "@/lib/services/pushService.js";
import { cn } from "@/lib/utils/cn.js";

export function PushNotificationCard({ compact = false, className = "" }) {
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState(false);
  const [status, setStatus] = useState({
    supported: true,
    permission: "default",
    subscribed: false,
    hasCurrentDevice: false,
    deviceCount: 0,
  });

  const refreshStatus = useCallback(async (withSpinner = false) => {
    if (withSpinner) {
      setLoading(true);
    }
    try {
      const res = await pushService.getStatus();
      if (res.ok && res.data) {
        setStatus(res.data);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    pushService.getStatus().then((res) => {
      if (!active) return;
      if (res.ok && res.data) {
        setStatus(res.data);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleEnable = async () => {
    setActing(true);
    try {
      const res = await pushService.subscribe();
      if (res.ok) {
        toast.success("Background notifications enabled on this device!");
        await refreshStatus();
      } else {
        toast.error(res.message || "Could not enable notifications.");
        await refreshStatus();
      }
    } finally {
      setActing(false);
    }
  };

  const handleDisable = async () => {
    setActing(true);
    try {
      const res = await pushService.unsubscribe();
      if (res.ok) {
        toast.success("Notifications disabled on this device.");
        await refreshStatus();
      } else {
        toast.error(res.message || "Could not disable notifications.");
      }
    } finally {
      setActing(false);
    }
  };

  const isEnabledOnDevice =
    status.supported && status.permission === "granted" && status.hasCurrentDevice;
  const isBlocked = status.supported && status.permission === "denied";

  return (
    <div
      data-testid="push-notification-card"
      className={cn(
        "bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3",
        compact ? "p-3.5 sm:p-4" : "sm:rounded-3xl p-4 sm:p-6",
        className
      )}
    >
      <div className="flex items-start gap-3 min-w-0">
        <div
          className={cn(
            "w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5",
            isEnabledOnDevice
              ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-400"
              : isBlocked
              ? "bg-red-50 text-red-600 dark:bg-red-950/50 dark:text-red-400"
              : "bg-indigo-50 text-primary dark:bg-indigo-950/50 dark:text-indigo-400"
          )}
        >
          {loading ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : isEnabledOnDevice ? (
            <BellRing className="w-4 h-4" />
          ) : isBlocked ? (
            <BellOff className="w-4 h-4" />
          ) : (
            <Bell className="w-4 h-4" />
          )}
        </div>

        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-xs sm:text-sm font-bold text-slate-800 dark:text-white">
              Background Push Notifications
            </h3>
            {!loading && isEnabledOnDevice && (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                <CheckCircle2 className="w-3 h-3" />
                Active on This Device
              </span>
            )}
            {!loading && isBlocked && (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200">
                <AlertTriangle className="w-3 h-3" />
                Blocked in Browser
              </span>
            )}
          </div>

          <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {!status.supported
              ? "Web push notifications are not supported by this browser."
              : isBlocked
              ? "Notifications are blocked in browser settings. Enable notification permissions in site settings, then click Retry."
              : isEnabledOnDevice
              ? "You will receive pass updates, gate movement alerts, and warden circulars even when the app is closed."
              : "Receive instant outpass approvals, rejections, gate exit/return alerts, and warden circulars even when the app is closed."}
          </p>
        </div>
      </div>

      {status.supported && !loading && (
        <div className="flex items-center gap-2 shrink-0">
          {isEnabledOnDevice ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleDisable}
              loading={acting}
              leftIcon={acting ? undefined : BellOff}
              data-testid="disable-push-btn"
              className="text-xs font-bold"
            >
              Disable Notifications
            </Button>
          ) : (
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={handleEnable}
              loading={acting}
              leftIcon={acting ? undefined : BellRing}
              data-testid="enable-push-btn"
              className="text-xs font-bold"
            >
              {isBlocked ? "Retry Permission" : "Enable Notifications"}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

export default PushNotificationCard;
