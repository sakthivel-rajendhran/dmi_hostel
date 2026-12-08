import { NextResponse } from "next/server";
import { query, getPool } from "@/lib/db/mysql.js";
import { ensureSystemSettingsTable } from "@/lib/server/fallbackPolicy.js";
import {
  POLICY_DEFINITIONS,
  getHostelPolicies,
  invalidateHostelPoliciesCache,
  parsePolicyValue,
  validatePolicyEntry,
} from "@/lib/server/hostelPolicy.js";

const VIEW_ROLES = new Set(["warden", "correspondent", "admin", "hod", "staff"]);
const EDIT_ROLES = new Set(["warden", "correspondent", "admin"]);

function readSession(request) {
  const raw = request.cookies.get("dmi_session")?.value;
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    try {
      return JSON.parse(decodeURIComponent(raw));
    } catch {
      return null;
    }
  }
}

async function fetchPolicyAuditTrail() {
  const rows = await query(
    `SELECT id, user_id, user_name, user_role, action, entity_id, details, created_at
     FROM audit_logs
     WHERE entity_type = 'hostel_policy'
     ORDER BY created_at DESC, id DESC
     LIMIT 50`
  ).catch(() => []);

  return (rows || []).map((r) => {
    let parsed = {};
    try {
      parsed = typeof r.details === "string" ? JSON.parse(r.details) : r.details || {};
    } catch {
      parsed = {};
    }
    return {
      id: r.id,
      policyKey: r.entity_id,
      policyName: parsed.policyName || POLICY_DEFINITIONS[r.entity_id]?.label || r.entity_id,
      previousValue: parsed.previousValue ?? "—",
      newValue: parsed.newValue ?? "—",
      action: r.action || "UPDATE_HOSTEL_POLICY",
      updatedBy: r.user_name || r.user_id || "Administrator",
      updatedByRole: r.user_role || "warden",
      updatedAt: r.created_at,
    };
  });
}

export async function GET(request) {
  try {
    const session = readSession(request);
    if (!session?.id || !VIEW_ROLES.has(String(session.role || "").toLowerCase())) {
      return NextResponse.json(
        { ok: false, message: "Authentication required." },
        { status: 401 }
      );
    }

    const [{ policies, lastUpdated }, auditTrail] = await Promise.all([
      getHostelPolicies(),
      fetchPolicyAuditTrail(),
    ]);

    return NextResponse.json({
      ok: true,
      policies,
      lastUpdated,
      auditTrail,
    });
  } catch (err) {
    console.error("[API GET /api/admin/policies] Error:", err);
    return NextResponse.json(
      { ok: false, message: "Failed to load hostel policies." },
      { status: 500 }
    );
  }
}

export async function PUT(request) {
  try {
    const session = readSession(request);
    if (!session?.id) {
      return NextResponse.json(
        { ok: false, message: "Authentication required." },
        { status: 401 }
      );
    }

    const role = String(session.role || "").toLowerCase();
    if (!EDIT_ROLES.has(role)) {
      return NextResponse.json(
        { ok: false, message: "Forbidden: Only authorized administrators can modify hostel policies." },
        { status: 403 }
      );
    }

    const userRows = await query(
      `SELECT id, name, role
       FROM users
       WHERE id = ? AND LOWER(role) IN ('warden', 'correspondent', 'admin')
       LIMIT 1`,
      [String(session.id).trim()]
    );
    if (!userRows || userRows.length === 0) {
      return NextResponse.json(
        { ok: false, message: "Forbidden: Authorized administrator account not found." },
        { status: 403 }
      );
    }
    const actor = userRows[0];

    const body = await request.json().catch(() => ({}));
    const incoming = body?.policies && typeof body.policies === "object" ? body.policies : body;

    const validatedUpdates = [];
    for (const [key, rawVal] of Object.entries(incoming || {})) {
      if (!POLICY_DEFINITIONS[key]) continue;
      const check = validatePolicyEntry(key, rawVal);
      if (!check.valid) {
        return NextResponse.json(
          { ok: false, message: check.message },
          { status: 400 }
        );
      }
      validatedUpdates.push({ key, def: POLICY_DEFINITIONS[key], value: check.value });
    }

    if (validatedUpdates.length === 0) {
      return NextResponse.json(
        { ok: false, message: "No valid policy fields were provided." },
        { status: 400 }
      );
    }

    await ensureSystemSettingsTable();
    const conn = await getPool().getConnection();
    let changesCount = 0;

    try {
      await conn.beginTransaction();

      const [existingRows] = await conn.execute(
        `SELECT setting_key, setting_value FROM system_settings FOR UPDATE`
      );
      const existingMap = new Map((existingRows || []).map((r) => [r.setting_key, r.setting_value]));

      for (const item of validatedUpdates) {
        const prevRaw = existingMap.get(item.key);
        const prevVal = parsePolicyValue(item.def, prevRaw);
        const nextStr = String(item.value);

        if (String(prevVal) === nextStr) {
          continue;
        }

        await conn.execute(
          `INSERT INTO system_settings (setting_key, setting_value, updated_by)
           VALUES (?, ?, ?)
           ON DUPLICATE KEY UPDATE
             setting_value = VALUES(setting_value),
             updated_by = VALUES(updated_by),
             updated_at = CURRENT_TIMESTAMP`,
          [item.key, nextStr, actor.id]
        );

        await conn.execute(
          `INSERT INTO audit_logs (user_id, user_name, user_role, action, entity_type, entity_id, details)
           VALUES (?, ?, ?, 'UPDATE_HOSTEL_POLICY', 'hostel_policy', ?, ?)`,
          [
            actor.id,
            actor.name || "Administrator",
            String(actor.role || role).toLowerCase(),
            item.key,
            JSON.stringify({
              policyName: item.def.label,
              previousValue: String(prevVal),
              newValue: nextStr,
            }),
          ]
        );

        changesCount += 1;
      }

      await conn.commit();
      invalidateHostelPoliciesCache();
    } catch (txErr) {
      await conn.rollback();
      throw txErr;
    } finally {
      conn.release();
    }

    const [{ policies, lastUpdated }, auditTrail] = await Promise.all([
      getHostelPolicies({ forceRefresh: true }),
      fetchPolicyAuditTrail(),
    ]);

    return NextResponse.json({
      ok: true,
      policies,
      lastUpdated,
      auditTrail,
      changesCount,
      message:
        changesCount > 0
          ? `Saved ${changesCount} policy update${changesCount === 1 ? "" : "s"} to MySQL.`
          : "No policy values were changed.",
    });
  } catch (err) {
    console.error("[API PUT /api/admin/policies] Error:", err);
    return NextResponse.json(
      { ok: false, message: "Failed to save hostel policies." },
      { status: 500 }
    );
  }
}
