import { query } from "@/lib/db/mysql.js";

export const FALLBACK_POLICIES = {
  OPTION_A: "OPTION_A",
  OPTION_B: "OPTION_B",
};

export const FALLBACK_POLICY_SETTING_KEY = "warden_fallback_policy";

let settingsTableEnsured = false;

export async function ensureSystemSettingsTable(conn = null) {
  if (settingsTableEnsured) return;
  const sql = `
    CREATE TABLE IF NOT EXISTS system_settings (
      setting_key VARCHAR(64) PRIMARY KEY,
      setting_value VARCHAR(128) NOT NULL,
      updated_by VARCHAR(64) NULL,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `;
  if (conn) {
    await conn.execute(sql);
  } else {
    await query(sql);
  }
  const seedSql = `
    INSERT INTO system_settings (setting_key, setting_value)
    VALUES (?, ?)
    ON DUPLICATE KEY UPDATE setting_key = setting_key
  `;
  if (conn) {
    await conn.execute(seedSql, [FALLBACK_POLICY_SETTING_KEY, FALLBACK_POLICIES.OPTION_B]);
  } else {
    await query(seedSql, [FALLBACK_POLICY_SETTING_KEY, FALLBACK_POLICIES.OPTION_B]);
  }
  settingsTableEnsured = true;
}

/**
 * Retrieve the active Warden fallback policy from MySQL system_settings.
 * Defaults strictly to OPTION_B (BOTH_PENDING_FALLBACK).
 */
export async function getActiveFallbackPolicy(conn = null) {
  try {
    await ensureSystemSettingsTable(conn);
    const sql = `SELECT setting_value FROM system_settings WHERE setting_key = ? LIMIT 1`;
    const rows = conn
      ? (await conn.execute(sql, [FALLBACK_POLICY_SETTING_KEY]))[0]
      : await query(sql, [FALLBACK_POLICY_SETTING_KEY]);
    const val = String(rows?.[0]?.setting_value || "").trim().toUpperCase();
    return val === FALLBACK_POLICIES.OPTION_A
      ? FALLBACK_POLICIES.OPTION_A
      : FALLBACK_POLICIES.OPTION_B;
  } catch {
    return FALLBACK_POLICIES.OPTION_B;
  }
}

/**
 * Evaluate Warden approval/rejection eligibility.
 * Warden has independent authority to approve/reject any pending Local or Home Outpass
 * as long as HOD has not already finalized it and no final Warden decision exists.
 * Staff recommendation (PENDING / APPROVED / NOT_RECOMMENDED) is informational only.
 */
export function evaluateWardenFallbackEligibility(pass) {
  const isHome =
    (pass?.type || "").toLowerCase().includes("home") ||
    String(pass?.workflowType || pass?.workflow_type || "").toUpperCase() === "HOME";
  const status = String(pass?.status || "").toLowerCase();
  const hodSt = String(pass?.hodApprovalStatus || pass?.hod_approval_status || "PENDING").toUpperCase();
  const wardenSt = String(pass?.wardenApprovalStatus || pass?.warden_approval_status || "PENDING").toUpperCase();

  if (hodSt === "APPROVED") {
    return {
      eligible: false,
      isFallback: false,
      label: "Approved by HOD",
      reasonCode: "HOD_FINALIZED",
    };
  }
  if (hodSt === "REJECTED") {
    return {
      eligible: false,
      isFallback: false,
      label: "Rejected by HOD",
      reasonCode: "HOD_FINALIZED",
    };
  }
  if (wardenSt === "APPROVED" || wardenSt === "REJECTED") {
    return {
      eligible: false,
      isFallback: false,
      label: "Decision Already Recorded",
      reasonCode: "WARDEN_FINALIZED",
    };
  }
  if (!["pending", "recommended"].includes(status)) {
    return {
      eligible: false,
      isFallback: false,
      label: "Decision Already Recorded",
      reasonCode: "ALREADY_FINALIZED",
    };
  }

  // Both Local and Home Passes with no final HOD/Warden decision are eligible
  return {
    eligible: true,
    isFallback: isHome,
    label: "Pending Warden Decision",
    reasonCode: isHome ? "WARDEN_INDEPENDENT_FALLBACK" : "LOCAL_PENDING",
  };
}
