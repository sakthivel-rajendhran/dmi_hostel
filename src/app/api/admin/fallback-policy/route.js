import { NextResponse } from "next/server";
import { query } from "@/lib/db/mysql.js";
import {
  FALLBACK_POLICIES,
  FALLBACK_POLICY_SETTING_KEY,
  ensureSystemSettingsTable,
  getActiveFallbackPolicy,
} from "@/lib/server/fallbackPolicy.js";
import { invalidateHostelPoliciesCache } from "@/lib/server/hostelPolicy.js";
import { verifyServerSession } from "@/lib/auth/session.js";

const ALLOWED_POLICY_VIEW_ROLES = new Set(["warden", "correspondent", "admin", "hod", "staff"]);
const ALLOWED_POLICY_EDIT_ROLES = new Set(["warden", "correspondent", "admin"]);

async function readSession(request) {
  const verification = await verifyServerSession(request);
  return verification.ok ? verification.session : null;
}

export async function GET(request) {
  try {
    const session = await readSession(request);
    if (!session?.id || !ALLOWED_POLICY_VIEW_ROLES.has(String(session.role || "").toLowerCase())) {
      return NextResponse.json(
        { ok: false, message: "Authentication required." },
        { status: 401 }
      );
    }

    const policy = await getActiveFallbackPolicy();
    return NextResponse.json({
      ok: true,
      policy,
      options: {
        OPTION_A: "STAFF_RECOMMENDATION_BASED_FALLBACK",
        OPTION_B: "BOTH_PENDING_FALLBACK",
      },
    });
  } catch (err) {
    console.error("GET /api/admin/fallback-policy error:", { code: err?.code, message: err?.message });
    return NextResponse.json(
      { ok: false, message: "Failed to load fallback policy." },
      { status: 500 }
    );
  }
}

export async function PUT(request) {
  try {
    const session = await readSession(request);
    if (!session?.id) {
      return NextResponse.json(
        { ok: false, message: "Authentication required." },
        { status: 401 }
      );
    }

    const role = String(session.role || "").toLowerCase();
    if (!ALLOWED_POLICY_EDIT_ROLES.has(role)) {
      return NextResponse.json(
        { ok: false, message: "Forbidden: Only authorized administrators can change the fallback policy." },
        { status: 403 }
      );
    }

    // Verify user exists in MySQL with authorized role
    const userRows = await query(
      `SELECT id, role FROM users WHERE id = ? AND LOWER(role) IN ('warden', 'correspondent', 'admin') LIMIT 1`,
      [String(session.id).trim()]
    );
    if (!userRows || userRows.length === 0) {
      return NextResponse.json(
        { ok: false, message: "Forbidden: Authorized administrator account not found." },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const requested = String(body?.policy || "").trim().toUpperCase();
    if (![FALLBACK_POLICIES.OPTION_A, FALLBACK_POLICIES.OPTION_B].includes(requested)) {
      return NextResponse.json(
        { ok: false, message: "Invalid policy. Must be OPTION_A or OPTION_B." },
        { status: 400 }
      );
    }

    await ensureSystemSettingsTable();
    await query(
      `INSERT INTO system_settings (setting_key, setting_value, updated_by)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE
         setting_value = VALUES(setting_value),
         updated_by = VALUES(updated_by),
         updated_at = CURRENT_TIMESTAMP`,
      [FALLBACK_POLICY_SETTING_KEY, requested, userRows[0].id]
    );
    invalidateHostelPoliciesCache();

    return NextResponse.json({
      ok: true,
      policy: requested,
      message:
        requested === FALLBACK_POLICIES.OPTION_A
          ? "Fallback policy updated to Option A (Staff Recommendation-Based Fallback)."
          : "Fallback policy updated to Option B (Both Pending Fallback).",
    });
  } catch (err) {
    console.error("PUT /api/admin/fallback-policy error:", { code: err?.code, message: err?.message });
    return NextResponse.json(
      { ok: false, message: "Failed to update fallback policy." },
      { status: 500 }
    );
  }
}
