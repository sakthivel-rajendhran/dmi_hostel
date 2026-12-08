import { NextResponse } from "next/server";
import { query } from "@/lib/db/mysql.js";
import { parseSessionCookie } from "@/lib/auth/session.js";
import {
  STAFF_APPROVAL_SETTING_KEY,
  getApprovalControlStatus,
} from "@/lib/server/approvalControls.js";

export const dynamic = "force-dynamic";

async function requireStaffActor(request) {
  const session = parseSessionCookie(request);
  if (!session?.id || !session?.role) {
    return {
      error: NextResponse.json({ ok: false, message: "Authentication required." }, { status: 401 }),
    };
  }
  const role = String(session.role).toLowerCase();
  if (role !== "staff") {
    return {
      error: NextResponse.json(
        { ok: false, message: "Forbidden: Staff authorization required." },
        { status: 403 }
      ),
    };
  }
  const rows = await query(
    `SELECT id, name, role, status
     FROM users
     WHERE id = ? AND LOWER(role) = 'staff'
     LIMIT 1`,
    [String(session.id).trim()]
  );
  const actor = rows?.[0];
  if (!actor || String(actor.status || "").toLowerCase() === "disabled") {
    return {
      error: NextResponse.json(
        { ok: false, message: "Forbidden: Active Staff account not found." },
        { status: 403 }
      ),
    };
  }
  return { actor };
}

export async function GET(request) {
  try {
    const auth = await requireStaffActor(request);
    if (auth.error) return auth.error;

    const enabled = await getApprovalControlStatus(STAFF_APPROVAL_SETTING_KEY);
    return NextResponse.json({ ok: true, enabled });
  } catch (err) {
    console.error("[API GET /api/staff/settings/approval-status] Error:", err?.code, err?.message);
    return NextResponse.json(
      { ok: false, message: "Failed to load Staff Approval Status." },
      { status: 500 }
    );
  }
}

export async function PUT() {
  return NextResponse.json(
    { ok: false, message: "Forbidden: Only authorized Wardens can modify Staff Approval Status." },
    { status: 403 }
  );
}
