import { NextResponse } from "next/server";
import { verifyServerSession } from "@/lib/auth/session.js";
import {
  HOD_APPROVAL_SETTING_KEY,
  getApprovalControlStatus,
} from "@/lib/server/approvalControls.js";

export const dynamic = "force-dynamic";

async function requireHodActor(request) {
  const verification = await verifyServerSession(request);
  if (!verification.ok) {
    return {
      error: NextResponse.json(
        { ok: false, message: verification.message || "Authentication required." },
        { status: verification.status || 401 }
      ),
    };
  }
  const role = String(verification.session.role || "").toLowerCase();
  if (role !== "hod") {
    return {
      error: NextResponse.json(
        { ok: false, message: "Forbidden: HOD authorization required." },
        { status: 403 }
      ),
    };
  }
  return { actor: verification.user || verification.session };
}

export async function GET(request) {
  try {
    const auth = await requireHodActor(request);
    if (auth.error) return auth.error;

    const enabled = await getApprovalControlStatus(HOD_APPROVAL_SETTING_KEY);
    return NextResponse.json({ ok: true, enabled });
  } catch (err) {
    console.error("[API GET /api/hod/settings/approval-status] Error:", err?.code, err?.message);
    return NextResponse.json(
      { ok: false, message: "Failed to load HOD Approval Status." },
      { status: 500 }
    );
  }
}

export async function PUT() {
  return NextResponse.json(
    { ok: false, message: "Forbidden: Only authorized Wardens can modify HOD Approval Status." },
    { status: 403 }
  );
}
