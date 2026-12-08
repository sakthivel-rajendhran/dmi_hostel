import { NextResponse } from "next/server";
import { getAuthenticatedWarden } from "@/lib/auth/wardenSession.js";
import {
  STAFF_APPROVAL_SETTING_KEY,
  HOD_APPROVAL_SETTING_KEY,
  getAllApprovalControls,
  setApprovalControlStatus,
} from "@/lib/server/approvalControls.js";

export const dynamic = "force-dynamic";

const ALLOWED_KEYS = {
  staff: STAFF_APPROVAL_SETTING_KEY,
  hod: HOD_APPROVAL_SETTING_KEY,
};

export async function GET(request) {
  try {
    const auth = await getAuthenticatedWarden(request);
    if (auth.error) return auth.error;

    const controls = await getAllApprovalControls();
    return NextResponse.json({
      ok: true,
      staffApprovalEnabled: Boolean(controls[STAFF_APPROVAL_SETTING_KEY]),
      hodApprovalEnabled: Boolean(controls[HOD_APPROVAL_SETTING_KEY]),
      wardenScope: auth.wardenScope,
    });
  } catch (err) {
    console.error("[API GET /api/warden/approval-controls] Error:", err?.code, err?.message);
    return NextResponse.json(
      { ok: false, message: "Failed to load approval controls." },
      { status: 500 }
    );
  }
}

export async function PUT(request) {
  try {
    const auth = await getAuthenticatedWarden(request);
    if (auth.error) return auth.error;

    const body = await request.json().catch(() => ({}));
    const target = String(body?.target || "").toLowerCase();
    const settingKey = ALLOWED_KEYS[target];

    if (!settingKey) {
      return NextResponse.json(
        { ok: false, message: "Invalid target. Must be 'staff' or 'hod'." },
        { status: 400 }
      );
    }

    if (typeof body?.enabled !== "boolean") {
      return NextResponse.json(
        { ok: false, message: "Invalid payload: 'enabled' must be a boolean." },
        { status: 400 }
      );
    }

    const result = await setApprovalControlStatus({
      key: settingKey,
      enabled: body.enabled,
      actor: auth.warden,
    });

    const label = target === "staff" ? "Staff Approval Status" : "HOD Approval Status";
    return NextResponse.json({
      ok: true,
      target,
      enabled: result.enabled,
      message: `${label} turned ${result.enabled ? "ON" : "OFF"}.`,
    });
  } catch (err) {
    console.error("[API PUT /api/warden/approval-controls] Error:", err?.code, err?.message);
    return NextResponse.json(
      { ok: false, message: "Failed to update approval control." },
      { status: 500 }
    );
  }
}
