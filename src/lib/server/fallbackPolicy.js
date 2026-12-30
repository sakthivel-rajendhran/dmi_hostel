import { query } from "@/lib/db/mysql.js";

export const FALLBACK_POLICIES = {
  OPTION_A: "OPTION_A",
  OPTION_B: "OPTION_B",
};

export const FALLBACK_POLICY_SETTING_KEY = "warden_fallback_policy";

export async function ensureSystemSettingsTable(conn = null) {
  if (globalThis.__dmiSettingsTableEnsured) return;
  if (!globalThis.__dmiSettingsTablePromise) {
    globalThis.__dmiSettingsTablePromise = (async () => {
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
      globalThis.__dmiSettingsTableEnsured = true;
    })().catch((err) => {
      globalThis.__dmiSettingsTablePromise = null;
      throw err;
    });
  }
  return globalThis.__dmiSettingsTablePromise;
}

/**
 * Retrieve the active Warden fallback policy from MySQL system_settings.
 * Uses the invalidated in-memory policy cache when outside a transaction (`conn === null`).
 * Defaults strictly to OPTION_B (BOTH_PENDING_FALLBACK).
 */
export async function getActiveFallbackPolicy(conn = null) {
  try {
    if (!conn) {
      const { getHostelPolicies } = await import("@/lib/server/hostelPolicy.js");
      const { policies } = await getHostelPolicies();
      const cached = String(policies?.[FALLBACK_POLICY_SETTING_KEY] || "").trim().toUpperCase();
      return cached === FALLBACK_POLICIES.OPTION_A
        ? FALLBACK_POLICIES.OPTION_A
        : FALLBACK_POLICIES.OPTION_B;
    }

    await ensureSystemSettingsTable(conn);
    const sql = `SELECT setting_value FROM system_settings WHERE setting_key = ? LIMIT 1`;
    const [rows] = await conn.execute(sql, [FALLBACK_POLICY_SETTING_KEY]);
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
 * - Local Outpass: Warden can approve/reject directly when status is pending/recommended.
 * - Home Outpass: Strictly requires Staff recommendation (APPROVED) AND HOD recommendation (APPROVED)
 *   before Warden can grant final approval or rejection.
 */
export function evaluateWardenFallbackEligibility(pass) {
  const isHome =
    (pass?.type || "").toLowerCase().includes("home") ||
    String(pass?.workflowType || pass?.workflow_type || "").toUpperCase() === "HOME";
  const status = String(pass?.status || "").toLowerCase();
  const staffSt = String(pass?.staffApprovalStatus || pass?.staff_approval_status || "PENDING").toUpperCase();
  const hodSt = String(pass?.hodApprovalStatus || pass?.hod_approval_status || "PENDING").toUpperCase();
  const wardenSt = String(pass?.wardenApprovalStatus || pass?.warden_approval_status || "PENDING").toUpperCase();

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

  if (isHome) {
    if (hodSt === "REJECTED") {
      return {
        eligible: false,
        isFallback: false,
        label: "Rejected by HOD",
        reasonCode: "HOD_REJECTED",
      };
    }
    if (staffSt !== "APPROVED") {
      return {
        eligible: false,
        isFallback: false,
        label: "Awaiting Staff Recommendation",
        reasonCode: "STAFF_RECOMMENDATION_REQUIRED",
      };
    }
    if (hodSt !== "APPROVED") {
      return {
        eligible: false,
        isFallback: false,
        label: "Awaiting HOD Recommendation",
        reasonCode: "HOD_RECOMMENDATION_REQUIRED",
      };
    }
    return {
      eligible: true,
      isFallback: false,
      label: "Recommended by HOD · Pending Warden Final Approval",
      reasonCode: null,
    };
  }

  return {
    eligible: true,
    isFallback: false,
    label: "Pending Warden Decision",
    reasonCode: "LOCAL_PENDING",
  };
}
