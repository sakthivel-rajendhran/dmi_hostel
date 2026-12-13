"use client";

import React, { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Settings, Pencil, Check, X, Loader2, User, LogOut } from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader.jsx";
import { Card } from "@/components/ui/Card.jsx";
import { Switch } from "@/components/ui/Switch.jsx";
import { Skeleton } from "@/components/ui/Skeleton.jsx";
import { Input } from "@/components/ui/Input.jsx";
import { Button } from "@/components/ui/Button.jsx";
import { PushNotificationCard } from "@/components/student/PushNotificationCard.jsx";
import { PwaInstallCard } from "@/components/common/PwaInstallCard.jsx";
import { useAuth } from "@/hooks/use-auth.js";
import { updateSessionUser } from "@/lib/services/authService.js";

const NAME_MIN_LENGTH = 2;
const NAME_MAX_LENGTH = 80;

function validateWardenDisplayName(value) {
  const clean = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  if (!clean) return "Name cannot be empty.";
  if (clean.length < NAME_MIN_LENGTH) {
    return `Name must be at least ${NAME_MIN_LENGTH} characters long.`;
  }
  if (clean.length > NAME_MAX_LENGTH) {
    return `Name must not exceed ${NAME_MAX_LENGTH} characters.`;
  }
  if (/[\x00-\x1F\x7F]/.test(clean) || !/[a-zA-Z\p{L}]/u.test(clean)) {
    return "Please enter a valid name containing letters.";
  }
  return null;
}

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
  const { logout } = useAuth();
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState(null);
  const [signingOut, setSigningOut] = useState(false);

  const [holidayEnabled, setHolidayEnabled] = useState(false);
  const [staffEnabled, setStaffEnabled] = useState(true);
  const [hodEnabled, setHodEnabled] = useState(true);
  const [canManageHoliday, setCanManageHoliday] = useState(true);

  const [wardenName, setWardenName] = useState("");
  const [wardenRole, setWardenRole] = useState("warden");
  const [draftWardenName, setDraftWardenName] = useState("");
  const [isEditingName, setIsEditingName] = useState(false);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [savingName, setSavingName] = useState(false);
  const [nameError, setNameError] = useState("");

  const loadAllSettings = useCallback(async () => {
    setLoading(true);
    setLoadingProfile(true);
    try {
      const [holidayRes, controlsRes, profileRes] = await Promise.all([
        fetch("/api/warden/holiday-outpass?summaryOnly=1", { credentials: "include", cache: "no-store" }),
        fetch("/api/warden/approval-controls", { credentials: "include", cache: "no-store" }),
        fetch("/api/warden/profile", { credentials: "include", cache: "no-store" }),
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

      const profileJson = await profileRes.json().catch(() => ({}));
      if (profileRes.ok && profileJson.ok && profileJson.data) {
        const fetchedName = profileJson.data.name || "";
        setWardenName(fetchedName);
        setWardenRole(profileJson.data.role || "warden");
        setDraftWardenName(fetchedName);
        updateSessionUser({ name: fetchedName });
      } else {
        setNameError(profileJson.message || "Failed to load Warden display name.");
      }
    } catch {
      toast.error("Network error loading Warden Settings.");
    } finally {
      setLoading(false);
      setLoadingProfile(false);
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
    const prevState = holidayEnabled;
    setHolidayEnabled(Boolean(nextState));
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
        setHolidayEnabled(prevState);
        toast.error(json.message || "Failed to update Holiday Mode Status.");
        return;
      }
      toast.success(json.message || `Holiday Mode Status turned ${nextState ? "ON" : "OFF"}.`);
    } catch {
      setHolidayEnabled(prevState);
      toast.error("Network error updating Holiday Mode Status.");
    } finally {
      setSavingKey(null);
    }
  };

  const handleApprovalControlToggle = async (target, nextState) => {
    if (savingKey) return;
    const prevState = target === "staff" ? staffEnabled : hodEnabled;
    if (target === "staff") {
      setStaffEnabled(Boolean(nextState));
    } else {
      setHodEnabled(Boolean(nextState));
    }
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
        if (target === "staff") setStaffEnabled(prevState);
        else setHodEnabled(prevState);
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
      if (target === "staff") setStaffEnabled(prevState);
      else setHodEnabled(prevState);
      toast.error(`Network error updating ${target.toUpperCase()} Approval Status.`);
    } finally {
      setSavingKey(null);
    }
  };

  const handleStartEditName = () => {
    setDraftWardenName(wardenName);
    setNameError("");
    setIsEditingName(true);
  };

  const handleCancelEditName = () => {
    if (savingName) return;
    setDraftWardenName(wardenName);
    setNameError("");
    setIsEditingName(false);
  };

  const handleSaveName = async (e) => {
    e.preventDefault();
    if (savingName) return;

    const validationError = validateWardenDisplayName(draftWardenName);
    if (validationError) {
      setNameError(validationError);
      return;
    }

    const cleanName = draftWardenName.trim().replace(/\s+/g, " ");
    setSavingName(true);
    setNameError("");

    try {
      const res = await fetch("/api/warden/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ name: cleanName }),
      });
      const json = await res.json().catch(() => ({}));

      if (!res.ok || !json.ok) {
        const msg = json.message || "Failed to update Warden display name.";
        setNameError(msg);
        toast.error(msg);
        return;
      }

      const updatedName = json.data?.name || cleanName;
      setWardenName(updatedName);
      setDraftWardenName(updatedName);
      setIsEditingName(false);
      updateSessionUser({ name: updatedName });
      toast.success("Warden display name updated.");
    } catch {
      const msg = "Network error updating Warden display name.";
      setNameError(msg);
      toast.error(msg);
    } finally {
      setSavingName(false);
    }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await logout();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Settings" icon={Settings} />

      <Card className="p-4 sm:p-5" data-testid="warden-settings-profile-card">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[#3446a5]/10 text-[#3446a5] dark:bg-[#3446a5]/30 dark:text-indigo-200 flex items-center justify-center shrink-0">
              <User className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Warden Profile
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Update your display name.
              </p>
            </div>
          </div>

          {!loadingProfile && !isEditingName && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              leftIcon={Pencil}
              onClick={handleStartEditName}
              data-testid="warden-settings-edit-name-btn"
              className="shrink-0"
            >
              Edit Name
            </Button>
          )}
        </div>

        <div className="mt-4 pt-3.5 border-t border-slate-100 dark:border-slate-800/80">
          {loadingProfile ? (
            <Skeleton className="h-9 w-full rounded-xl" />
          ) : isEditingName ? (
            <form onSubmit={handleSaveName} className="space-y-3" noValidate>
              <div>
                <Input
                  type="text"
                  label="Display Name"
                  value={draftWardenName}
                  onChange={(e) => {
                    setDraftWardenName(e.target.value);
                    if (nameError) setNameError("");
                  }}
                  placeholder="Enter display name"
                  maxLength={NAME_MAX_LENGTH}
                  disabled={savingName}
                  error={nameError}
                  data-testid="warden-settings-name-input"
                  autoFocus
                />
              </div>
              <div className="flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  leftIcon={X}
                  onClick={handleCancelEditName}
                  disabled={savingName}
                  data-testid="warden-settings-cancel-name-btn"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  loading={savingName}
                  disabled={savingName}
                  leftIcon={savingName ? Loader2 : Check}
                  data-testid="warden-settings-save-name-btn"
                >
                  Save
                </Button>
              </div>
            </form>
          ) : (
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Current Warden Name
                </p>
                <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                  <p
                    className="text-sm font-semibold text-slate-900 dark:text-slate-100"
                    data-testid="warden-settings-current-name"
                  >
                    {wardenName || "—"}
                  </p>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold capitalize bg-[#3446a5]/10 text-[#3446a5] dark:bg-[#3446a5]/30 dark:text-indigo-200">
                    {wardenRole}
                  </span>
                </div>
              </div>
            </div>
          )}

          {!isEditingName && nameError && (
            <p className="text-xs font-medium text-red-600 dark:text-red-400 mt-2">
              {nameError}
            </p>
          )}
        </div>
      </Card>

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

      <PushNotificationCard compact />
      <PwaInstallCard compact />

      <Card className="p-4 sm:p-5 flex items-center justify-between gap-4" data-testid="warden-settings-signout-card">
        <div>
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Account Session
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Sign out of your Warden account on this device.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          leftIcon={signingOut ? Loader2 : LogOut}
          loading={signingOut}
          disabled={signingOut}
          onClick={handleSignOut}
          data-testid="warden-settings-signout-btn"
          className="border-rose-200 text-rose-600 hover:bg-rose-50 hover:border-rose-300 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/30 shrink-0"
        >
          Sign Out
        </Button>
      </Card>
    </div>
  );
}
