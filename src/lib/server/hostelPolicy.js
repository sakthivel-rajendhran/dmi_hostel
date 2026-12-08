import { query } from "@/lib/db/mysql.js";
import {
  ensureSystemSettingsTable,
  FALLBACK_POLICIES,
  FALLBACK_POLICY_SETTING_KEY,
} from "@/lib/server/fallbackPolicy.js";

export const POLICY_DEFINITIONS = {
  // 01. Academic & Approval Rules
  staff_recommendation_required: {
    label: "Staff Recommendation Requirement",
    type: "boolean",
    defaultValue: true,
    critical: true,
  },
  hod_final_approval_required: {
    label: "HOD Final Approval Requirement",
    type: "boolean",
    defaultValue: true,
    critical: true,
  },
  local_outpass_daily_limit: {
    label: "Local Outpass Daily Limit",
    type: "number",
    min: 1,
    max: 3,
    defaultValue: 1,
    critical: true,
  },
  home_outpass_policy: {
    label: "Home Outpass Policy",
    type: "enum",
    options: ["unlimited_idempotent"],
    defaultValue: "unlimited_idempotent",
    critical: false,
  },
  [FALLBACK_POLICY_SETTING_KEY]: {
    label: "Warden Fallback Policy",
    type: "enum",
    options: [FALLBACK_POLICIES.OPTION_A, FALLBACK_POLICIES.OPTION_B],
    defaultValue: FALLBACK_POLICIES.OPTION_B,
    critical: true,
  },

  // 02. Student & Room Allocation
  student_registration_approval_required: {
    label: "Student Registration Approval",
    type: "boolean",
    defaultValue: true,
    critical: true,
  },
  room_allocation_mode: {
    label: "Room Allocation Mode",
    type: "enum",
    options: ["warden_allocates", "student_enters"],
    defaultValue: "warden_allocates",
    critical: true,
  },
  max_room_capacity: {
    label: "Maximum Room Capacity",
    type: "number",
    min: 1,
    max: 12,
    defaultValue: 4,
    critical: true,
  },
  student_room_editing_enabled: {
    label: "Student Room Editing",
    type: "boolean",
    defaultValue: true,
    critical: true,
  },
  student_vacating_policy: {
    label: "Student Vacating Policy",
    type: "enum",
    options: ["warden_only_preserve_history"],
    defaultValue: "warden_only_preserve_history",
    critical: false,
  },

  // 03. Gate & Security Configuration
  qr_gate_verification_enabled: {
    label: "QR Gate Verification",
    type: "boolean",
    defaultValue: true,
    critical: true,
  },
  gps_geofence_verification_enabled: {
    label: "GPS Geofence Verification",
    type: "boolean",
    defaultValue: false,
    critical: false,
  },
  gate_geofence_radius_meters: {
    label: "Gate Geofence Radius (metres)",
    type: "number",
    min: 5,
    max: 500,
    defaultValue: 10,
    critical: false,
  },
  out_in_movement_tracking_enabled: {
    label: "OUT / IN Movement Tracking",
    type: "boolean",
    defaultValue: true,
    critical: true,
  },
  duplicate_scan_debounce_seconds: {
    label: "Duplicate Scan Prevention (seconds)",
    type: "number",
    min: 5,
    max: 120,
    defaultValue: 10,
    critical: false,
  },

  // 04. Complaints & Document Policies
  complaint_submission_enabled: {
    label: "Complaint Submission",
    type: "boolean",
    defaultValue: true,
    critical: true,
  },
  complaint_image_attachments_enabled: {
    label: "Complaint Image Attachments",
    type: "boolean",
    defaultValue: true,
    critical: false,
  },
  complaint_reopening_enabled: {
    label: "Complaint Reopening",
    type: "boolean",
    defaultValue: true,
    critical: false,
  },
  complaint_resolution_history_enabled: {
    label: "Complaint Resolution History",
    type: "boolean",
    defaultValue: true,
    critical: false,
  },
  complaint_notifications_enabled: {
    label: "Complaint Notifications",
    type: "boolean",
    defaultValue: true,
    critical: false,
  },
  photo_upload_max_mb: {
    label: "Photo Upload Size Limit (MB)",
    type: "number",
    min: 1,
    max: 15,
    defaultValue: 5,
    critical: false,
  },
  photo_auto_compress_enabled: {
    label: "Automatic Image Compression",
    type: "boolean",
    defaultValue: true,
    critical: false,
  },
  allowed_file_formats: {
    label: "Allowed File Formats",
    type: "enum",
    options: ["JPG, PNG, WEBP", "JPG, PNG"],
    defaultValue: "JPG, PNG, WEBP",
    critical: false,
  },
};

export function parsePolicyValue(def, raw) {
  if (raw === undefined || raw === null) return def.defaultValue;
  if (def.type === "boolean") {
    if (typeof raw === "boolean") return raw;
    return String(raw).toLowerCase() === "true" || String(raw) === "1";
  }
  if (def.type === "number") {
    const n = Number(raw);
    return Number.isFinite(n) ? n : def.defaultValue;
  }
  return String(raw);
}

export function validatePolicyEntry(key, rawValue) {
  const def = POLICY_DEFINITIONS[key];
  if (!def) {
    return { valid: false, message: `Unknown policy key: ${key}` };
  }

  if (def.type === "boolean") {
    if (typeof rawValue !== "boolean" && !["true", "false", "1", "0"].includes(String(rawValue).toLowerCase())) {
      return { valid: false, message: `${def.label} must be a boolean value.` };
    }
    // Mandatory approval stages cannot be disabled to bypass security
    if (key === "hod_final_approval_required" && !parsePolicyValue(def, rawValue)) {
      return {
        valid: false,
        message: "HOD Final Approval Requirement cannot be disabled to prevent bypassing approval stages.",
      };
    }
    return { valid: true, value: parsePolicyValue(def, rawValue) };
  }

  if (def.type === "number") {
    const n = Number(rawValue);
    if (!Number.isInteger(n) || n < def.min || n > def.max) {
      return {
        valid: false,
        message: `${def.label} must be an integer between ${def.min} and ${def.max}.`,
      };
    }
    return { valid: true, value: n };
  }

  if (def.type === "enum") {
    const s = String(rawValue || "").trim();
    if (!def.options.includes(s)) {
      return {
        valid: false,
        message: `${def.label} must be one of: ${def.options.join(", ")}.`,
      };
    }
    return { valid: true, value: s };
  }

  return { valid: false, message: `Unsupported policy type for ${key}` };
}

const POLICY_CACHE_TTL_MS = 15000;

export function invalidateHostelPoliciesCache() {
  globalThis.__dmiHostelPolicyCache = null;
  globalThis.__dmiHostelPolicyCacheAt = 0;
}

export async function getHostelPolicies({ forceRefresh = false } = {}) {
  if (
    !forceRefresh &&
    globalThis.__dmiHostelPolicyCache &&
    Date.now() - (globalThis.__dmiHostelPolicyCacheAt || 0) < POLICY_CACHE_TTL_MS
  ) {
    return globalThis.__dmiHostelPolicyCache;
  }

  await ensureSystemSettingsTable();
  const rows = await query(
    `SELECT setting_key, setting_value, updated_by, updated_at
     FROM system_settings`
  );

  const rowMap = new Map();
  let latestUpdate = null;
  for (const r of rows || []) {
    rowMap.set(r.setting_key, r);
    if (r.updated_at && (!latestUpdate || new Date(r.updated_at) > new Date(latestUpdate.at))) {
      latestUpdate = { by: r.updated_by || "System", at: r.updated_at };
    }
  }

  const policies = {};
  for (const [key, def] of Object.entries(POLICY_DEFINITIONS)) {
    const row = rowMap.get(key);
    policies[key] = parsePolicyValue(def, row?.setting_value);
  }

  globalThis.__dmiHostelPolicyCache = { policies, lastUpdated: latestUpdate };
  globalThis.__dmiHostelPolicyCacheAt = Date.now();
  return globalThis.__dmiHostelPolicyCache;
}
