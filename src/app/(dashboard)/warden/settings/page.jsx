"use client";

import React, { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Settings } from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader.jsx";
import { Card } from "@/components/ui/Card.jsx";
import { Switch } from "@/components/ui/Switch.jsx";
import { Skeleton } from "@/components/ui/Skeleton.jsx";

function ToggleControlRow({ label, enabled, disabled, onChange }) {
  return (
    <div className="flex items-center justify-between gap-4 py-3.5 first:pt-0 last:pb-0 border-b border-slate-100 dark:border-slate-800/80 last:border-b-0">
      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
        {label}
      </span>

      <div className="flex items-center gap-3 shrink-0">
        <span
          className={`min-w-[42px] text-center px-2.5 py-1 rounded-full text-xs font-bold tracking-wide ${
            enabled
              ? "bg-[#3446a5]/10 text-[#3446a5] dark:bg-[#3446a5]/30 dark:text-indigo-200"
              : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
          }`}
        >
          {enabled ? "ON" : "OFF"}
        </span>
        <Switch
          checked={enabled}
          onChange={onChange}
          disabled={disabled}
          aria-label={label}
        />
      </div>
    </div>
  );
}

export default function WardenSettingsPage() {
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState(null);

  const [holidayEnabled, setHolidayEnabled] = useState(false);
  const [staffEnabled, setStaffEnabled] = useState(true);
  const [hodEnabled, setHodEnabled] = useState(true);
  const [canManageHoliday, setCanManageHoliday] = useState(true);

  const loadAllSettings = useCallback(async () => {
    setLoading(true);
    try {
      const [holidayRes, controlsRes] = await Promise.all([
        fetch("/api/warden/holiday-outpass?summaryOnly=1", { credentials: "include", cache: "no-store" }),
        fetch("/api/warden/approval-controls", { credentials: "include", cache: "no-store" }),
      ]);

      const holidayJson = await holidayRes.json().catch(() => ({}));
      if (holidayRes.ok && holidayJson.ok) {
        setHolidayEnabled(Boolean(holidayJson.activeConfig));
        setCanManageHoliday(Boolean(holidayJson.canManage));
      } else {
        toast.error(holidayJson.message || "Failed to load Holiday Mode Status.");
      }

      const controlsJson = await controlsRes.json().catch(() => ({}));
      if (controlsRes.ok && controlsJson.ok) {
        setStaffEnabled(Boolean(controlsJson.staffApprovalEnabled));
        setHodEnabled(Boolean(controlsJson.hodApprovalEnabled));
      } else if (controlsRes.status !== 403) {
        toast.error(controlsJson.message || "Failed to load Staff/HOD Approval Status.");
      }
    } catch {
      toast.error("Network error loading Warden Settings.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadAllSettings();
    }, 0);
    return () => clearTimeout(t);
  }, [loadAllSettings]);

  const handleHolidayToggle = async (nextState) => {
    if (!canManageHoliday || savingKey) return;
    setSavingKey("holiday");
    try {
      const res = await fetch("/api/warden/holiday-outpass", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ enabled: Boolean(nextState) }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        toast.error(json.message || "Failed to update Holiday Mode Status.");
        return;
      }
      setHolidayEnabled(Boolean(nextState));
      toast.success(json.message || `Holiday Mode Status turned ${nextState ? "ON" : "OFF"}.`);
    } catch {
      toast.error("Network error updating Holiday Mode Status.");
    } finally {
      setSavingKey(null);
    }
  };

  const handleApprovalControlToggle = async (target, nextState) => {
    if (savingKey) return;
    setSavingKey(target);
    try {
      const res = await fetch("/api/warden/approval-controls", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ target, enabled: Boolean(nextState) }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        toast.error(json.message || `Failed to update ${target.toUpperCase()} Approval Status.`);
        return;
      }
      if (target === "staff") {
        setStaffEnabled(Boolean(json.enabled));
      } else {
        setHodEnabled(Boolean(json.enabled));
      }
      toast.success(json.message);
    } catch {
      toast.error(`Network error updating ${target.toUpperCase()} Approval Status.`);
    } finally {
      setSavingKey(null);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Settings" icon={Settings} />

      <Card className="p-4 sm:p-5">
        {loading ? (
          <div className="space-y-3">
            <Skeleton className="h-10 w-full rounded-xl" />
            <Skeleton className="h-10 w-full rounded-xl" />
            <Skeleton className="h-10 w-full rounded-xl" />
          </div>
        ) : (
          <div>
            <ToggleControlRow
              label="Holiday Mode Status"
              enabled={holidayEnabled}
              disabled={!canManageHoliday || savingKey !== null}
              onChange={handleHolidayToggle}
            />
            <ToggleControlRow
              label="Staff Approval Status"
              enabled={staffEnabled}
              disabled={savingKey !== null}
              onChange={(next) => handleApprovalControlToggle("staff", next)}
            />
            <ToggleControlRow
              label="HOD Approval Status"
              enabled={hodEnabled}
              disabled={savingKey !== null}
              onChange={(next) => handleApprovalControlToggle("hod", next)}
            />
          </div>
        )}
      </Card>
    </div>
  );
}
