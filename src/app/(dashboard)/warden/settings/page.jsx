"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import { toast } from "sonner";
import { AlertTriangle, RotateCcw, Save, Settings } from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader.jsx";
import { Card } from "@/components/ui/Card.jsx";
import { Button } from "@/components/ui/Button.jsx";
import { Input } from "@/components/ui/Input.jsx";
import { Switch } from "@/components/ui/Switch.jsx";
import { Modal } from "@/components/ui/Modal.jsx";
import { Skeleton } from "@/components/ui/Skeleton.jsx";
import { usePolicy } from "@/hooks/usePolicy.js";
import { formatDateTime } from "@/lib/utils/format.js";

const CRITICAL_KEYS = new Set([
  "staff_recommendation_required",
  "hod_final_approval_required",
  "local_outpass_daily_limit",
  "student_registration_approval_required",
  "room_allocation_mode",
  "max_room_capacity",
  "student_room_editing_enabled",
  "qr_gate_verification_enabled",
  "out_in_movement_tracking_enabled",
  "complaint_submission_enabled",
]);

function SettingRow({ label, description, children }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-3 border-b border-slate-100 dark:border-slate-800/80 last:border-b-0">
      <div className="min-w-0 pr-2">
        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{label}</p>
        {description && (
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">{description}</p>
        )}
      </div>
      <div className="shrink-0 sm:min-w-[200px] flex sm:justify-end">{children}</div>
    </div>
  );
}

export default function WardenSettingsPage() {
  const { updatePolicy } = usePolicy();

  const [savedPolicies, setSavedPolicies] = useState(null);
  const [draft, setDraft] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const loadPolicies = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const res = await fetch("/api/admin/policies", {
        credentials: "include",
        cache: "no-store",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        throw new Error(json.message || "Failed to load hostel policies.");
      }
      setSavedPolicies(json.policies);
      setDraft(json.policies);
      setLastUpdated(json.lastUpdated || null);
    } catch (err) {
      setLoadError(err.message || "Unable to load policies from MySQL.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadPolicies();
    }, 0);
    return () => clearTimeout(t);
  }, [loadPolicies]);

  const changedKeys = useMemo(() => {
    if (!savedPolicies || !draft) return [];
    return Object.keys(draft).filter((k) => String(draft[k]) !== String(savedPolicies[k]));
  }, [savedPolicies, draft]);

  const hasChanges = changedKeys.length > 0;
  const hasCriticalChanges = changedKeys.some((k) => CRITICAL_KEYS.has(k));

  const setField = (key, value) => {
    setDraft((prev) => ({ ...(prev || {}), [key]: value }));
  };

  const handleCancel = () => {
    if (savedPolicies) {
      setDraft(savedPolicies);
      toast.info("Unsaved policy changes discarded.");
    }
  };

  const performSave = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      const res = await fetch("/api/admin/policies", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ policies: draft }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        toast.error(json.message || "Failed to save policy changes.");
        return;
      }

      setSavedPolicies(json.policies);
      setDraft(json.policies);
      setLastUpdated(json.lastUpdated || null);
      setConfirmOpen(false);

      // Sync lightweight client cache
      updatePolicy({
        requireStaffRecommendation: Boolean(json.policies.staff_recommendation_required),
        roomAllocationMode: json.policies.room_allocation_mode,
        roomCapacity: Number(json.policies.max_room_capacity || 4),
        photoPolicy: json.policies.photo_auto_compress_enabled ? "auto_compress" : "crop_confirm",
      });

      toast.success(json.message || "Hostel policies saved to MySQL.");
    } catch {
      toast.error("Network error while saving policies.");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveClick = (e) => {
    e.preventDefault();
    if (!hasChanges) {
      toast.info("No policy changes to save.");
      return;
    }
    if (hasCriticalChanges) {
      setConfirmOpen(true);
    } else {
      void performSave();
    }
  };

  if (loading || !draft) {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Hostel Policy & Operational Workflows"
          subtitle="Centralized MySQL-backed administrative configuration"
          icon={Settings}
        />
        <Skeleton className="h-44 w-full rounded-2xl" />
        <Skeleton className="h-44 w-full rounded-2xl" />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Hostel Policy & Operational Workflows"
          subtitle="Centralized MySQL-backed administrative configuration"
          icon={Settings}
        />
        <Card className="p-6 text-center space-y-3 border-red-200 dark:border-red-900/50">
          <p className="text-sm font-semibold text-red-700 dark:text-red-300">{loadError}</p>
          <Button size="sm" onClick={loadPolicies}>
            Retry Loading Policies
          </Button>
        </Card>
      </div>
    );
  }

  return (
    <form onSubmit={handleSaveClick} className="space-y-5 pb-10">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <PageHeader
          title="Hostel Policy & Operational Workflows"
          subtitle={
            lastUpdated?.at
              ? `Last updated ${formatDateTime(lastUpdated.at)} by ${lastUpdated.by}`
              : "Centralized administrative configuration stored in MySQL"
          }
          icon={Settings}
        />

        <div className="flex items-center gap-2 shrink-0">
          <Button type="button" variant="outline" size="sm" onClick={handleCancel} disabled={!hasChanges || saving}>
            <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={!hasChanges || saving}>
            <Save className="w-3.5 h-3.5 mr-1.5" />
            {saving ? "Saving..." : "Save Changes"}
          </Button>
        </div>
      </div>

      {/* 01. Academic & Approval Rules */}
      <Card className="p-4 sm:p-5">
        <div className="pb-2.5 mb-1 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white tracking-tight">
            01. Academic &amp; Approval Rules
          </h2>
        </div>

        <SettingRow
          label="Staff Recommendation Requirement"
          description="Staff review for Home Outpasses (recommendation is informational and does not block HOD/Warden authority)."
        >
          <Switch
            checked={Boolean(draft.staff_recommendation_required)}
            onChange={(val) => setField("staff_recommendation_required", val)}
          />
        </SettingRow>

        <SettingRow
          label="HOD Final Approval Requirement"
          description="Mandatory HOD authority on Home Outpasses (locked ON to preserve institutional approval controls)."
        >
          <Switch
            checked={Boolean(draft.hod_final_approval_required)}
            onChange={() => toast.info("HOD Final Approval Requirement cannot be disabled.")}
            disabled
          />
        </SettingRow>

        <SettingRow
          label="Local Outpass Policy (Daily Limit)"
          description="Maximum Local Outpass applications permitted per student per IST calendar day."
        >
          <Input
            type="number"
            min={1}
            max={3}
            value={draft.local_outpass_daily_limit}
            onChange={(e) => setField("local_outpass_daily_limit", Number(e.target.value))}
            className="w-24 text-center"
          />
        </SettingRow>
      </Card>

      {/* 02. Student & Room Allocation */}
      <Card className="p-4 sm:p-5">
        <div className="pb-2.5 mb-1 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white tracking-tight">
            02. Student &amp; Room Allocation
          </h2>
        </div>

        <SettingRow
          label="Student Registration Approval"
          description="Require Warden approval (PENDING_WARDEN) before newly registered students can sign in."
        >
          <Switch
            checked={Boolean(draft.student_registration_approval_required)}
            onChange={(val) => setField("student_registration_approval_required", val)}
          />
        </SettingRow>

        <SettingRow
          label="Room Allocation Mode"
          description="Determines whether room assignments are managed by the Warden or entered during registration."
        >
          <select
            value={draft.room_allocation_mode}
            onChange={(e) => setField("room_allocation_mode", e.target.value)}
            className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-800 dark:text-slate-100"
          >
            <option value="warden_allocates">Warden Allocates</option>
            <option value="student_enters">Student Enters</option>
          </select>
        </SettingRow>

        <SettingRow
          label="Maximum Room Capacity"
          description="Maximum active residents allowed per room (default: 4)."
        >
          <Input
            type="number"
            min={1}
            max={12}
            value={draft.max_room_capacity}
            onChange={(e) => setField("max_room_capacity", Number(e.target.value))}
            className="w-24 text-center"
          />
        </SettingRow>

        <SettingRow
          label="Student Room Editing"
          description="Allow approved active students to update their room number in Profile subject to capacity and hostel rules."
        >
          <Switch
            checked={Boolean(draft.student_room_editing_enabled)}
            onChange={(val) => setField("student_room_editing_enabled", val)}
          />
        </SettingRow>

        <SettingRow
          label="Student Vacating Policy"
          description="Vacating is controlled by the assigned Warden and preserves historical passes, movements, and complaints."
        >
          <select
            value={draft.student_vacating_policy}
            onChange={(e) => setField("student_vacating_policy", e.target.value)}
            className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-800 dark:text-slate-100"
          >
            <option value="warden_only_preserve_history">Warden Controlled (Preserve History)</option>
          </select>
        </SettingRow>
      </Card>

      {/* 03. Gate & Security Configuration */}
      <Card className="p-4 sm:p-5">
        <div className="pb-2.5 mb-1 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white tracking-tight">
            03. Gate &amp; Security Configuration
          </h2>
        </div>

        <SettingRow
          label="QR Gate Verification"
          description="Require cryptographic fixed Gate QR verification before recording exit or return."
        >
          <Switch
            checked={Boolean(draft.qr_gate_verification_enabled)}
            onChange={(val) => setField("qr_gate_verification_enabled", val)}
          />
        </SettingRow>

        <SettingRow
          label="GPS Geofence Verification"
          description="Capture Only — server-side 10m distance and accuracy validation is not yet enforced without stored gate coordinates."
        >
          <Switch
            checked={Boolean(draft.gps_geofence_verification_enabled)}
            onChange={(val) => setField("gps_geofence_verification_enabled", val)}
          />
        </SettingRow>

        <SettingRow
          label="Gate Geofence Radius (metres)"
          description="Configured target radius around the Main Gate (default: 10 metres)."
        >
          <Input
            type="number"
            min={5}
            max={500}
            value={draft.gate_geofence_radius_meters}
            onChange={(e) => setField("gate_geofence_radius_meters", Number(e.target.value))}
            className="w-24 text-center"
          />
        </SettingRow>

        <SettingRow
          label="OUT / IN Movement Tracking"
          description="Track sequential EXIT and ENTRY timestamps in MySQL security logs and movement summaries."
        >
          <Switch
            checked={Boolean(draft.out_in_movement_tracking_enabled)}
            onChange={(val) => setField("out_in_movement_tracking_enabled", val)}
          />
        </SettingRow>

        <SettingRow
          label="Duplicate Scan Prevention (seconds)"
          description="Minimum debounce interval between identical gate movement submissions (default: 10 seconds)."
        >
          <Input
            type="number"
            min={5}
            max={120}
            value={draft.duplicate_scan_debounce_seconds}
            onChange={(e) => setField("duplicate_scan_debounce_seconds", Number(e.target.value))}
            className="w-24 text-center"
          />
        </SettingRow>
      </Card>

      {/* 04. Complaints & Document Policies */}
      <Card className="p-4 sm:p-5">
        <div className="pb-2.5 mb-1 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white tracking-tight">
            04. Complaints &amp; Document Policies
          </h2>
        </div>

        <SettingRow
          label="Complaint Submission"
          description="Allow active students to submit hostel maintenance and facility complaints."
        >
          <Switch
            checked={Boolean(draft.complaint_submission_enabled)}
            onChange={(val) => setField("complaint_submission_enabled", val)}
          />
        </SettingRow>

        <SettingRow
          label="Complaint Image Attachments"
          description="Allow students and Wardens to upload problem and resolution photos."
        >
          <Switch
            checked={Boolean(draft.complaint_image_attachments_enabled)}
            onChange={(val) => setField("complaint_image_attachments_enabled", val)}
          />
        </SettingRow>

        <SettingRow
          label="Complaint Notifications"
          description="Send MySQL notifications to Wardens and Students on complaint submission, updates, resolution, and reopening."
        >
          <Switch
            checked={Boolean(draft.complaint_notifications_enabled)}
            onChange={(val) => setField("complaint_notifications_enabled", val)}
          />
        </SettingRow>

        <SettingRow
          label="Photo Upload Size Limit (MB)"
          description="Maximum allowed file size per uploaded photo (default: 5 MB)."
        >
          <Input
            type="number"
            min={1}
            max={15}
            value={draft.photo_upload_max_mb}
            onChange={(e) => setField("photo_upload_max_mb", Number(e.target.value))}
            className="w-24 text-center"
          />
        </SettingRow>

        <SettingRow
          label="Automatic Image Compression"
          description="Automatically compress and resize uploaded profile photos on the client before upload."
        >
          <Switch
            checked={Boolean(draft.photo_auto_compress_enabled)}
            onChange={(val) => setField("photo_auto_compress_enabled", val)}
          />
        </SettingRow>

        <SettingRow
          label="Allowed File Formats"
          description="Permitted image formats for profile and complaint attachments."
        >
          <select
            value={draft.allowed_file_formats}
            onChange={(e) => setField("allowed_file_formats", e.target.value)}
            className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-800 dark:text-slate-100"
          >
            <option value="JPG, PNG, WEBP">JPG, PNG, WEBP</option>
            <option value="JPG, PNG">JPG, PNG</option>
          </select>
        </SettingRow>
      </Card>

      {/* Bottom Save Bar when unsaved changes exist */}
      {hasChanges && (
        <div className="flex items-center justify-end gap-2 pt-1">
          <Button type="button" variant="outline" size="sm" onClick={handleCancel} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={saving}>
            {saving ? "Saving..." : `Save ${changedKeys.length} Change${changedKeys.length === 1 ? "" : "s"}`}
          </Button>
        </div>
      )}

      {/* Critical Policy Confirmation Modal */}
      <Modal
        isOpen={confirmOpen}
        onClose={() => !saving && setConfirmOpen(false)}
        title="Confirm Critical Policy Changes"
        size="md"
      >
        <div className="space-y-4 text-xs">
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <p className="text-amber-900 dark:text-amber-200 leading-relaxed">
              You are modifying operational policies that affect student, room, gate, or complaint workflows immediately across the system.
            </p>
          </div>

          <div className="space-y-1.5 max-h-48 overflow-y-auto p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
            {changedKeys.map((k) => (
              <div key={k} className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-800 dark:text-slate-100">{k}</span>
                <span className="font-mono text-slate-600 dark:text-slate-300">
                  {String(savedPolicies?.[k])} → <strong className="text-indigo-600 dark:text-indigo-400">{String(draft?.[k])}</strong>
                </span>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="button" size="sm" onClick={performSave} disabled={saving}>
              {saving ? "Saving..." : "Confirm & Save"}
            </Button>
          </div>
        </div>
      </Modal>
      {/* Settings Page Footer */}
      <footer className="pt-4 pb-2 border-t border-slate-200/80 dark:border-slate-800/80 text-center text-xs text-slate-500 dark:text-slate-400 space-y-1">
        <p>Developed by</p>
        <p className="font-medium tracking-wide text-slate-600 dark:text-slate-300">
          ANBUMANI · SAKTHIVEL R · RAGUL T
        </p>
        <p>DMI College Hostel Management System</p>
      </footer>
    </form>
  );
}
