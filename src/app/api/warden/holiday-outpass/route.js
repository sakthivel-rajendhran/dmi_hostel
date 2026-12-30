import { NextResponse } from "next/server";
import { getAuthenticatedWarden, normalizeHostelScope } from "@/lib/auth/wardenSession.js";
import { verifyServerSession } from "@/lib/auth/session.js";
import { can, PERMISSIONS } from "@/config/permissions.js";
import {
  getHolidayOutpassDashboard,
  activateHolidayMode,
  deactivateHolidayMode,
} from "@/lib/server/holidayOutpass.js";

export const dynamic = "force-dynamic";

export async function GET(request) {
  try {
    const verification = await verifyServerSession(request);
    if (!verification.ok) {
      return NextResponse.json(
        { ok: false, message: verification.message || "Authentication required." },
        { status: verification.status || 401 }
      );
    }

    const session = verification.session;
    const role = String(session.role || "").toLowerCase();
    let scope = "ALL";

    if (role === "warden") {
      scope = normalizeHostelScope(verification.user?.assigned_hostel);
    } else if (role === "correspondent" && can(role, PERMISSIONS.REPORTS_CAMPUS)) {
      scope = "ALL";
    } else {
      return NextResponse.json(
        { ok: false, message: "Forbidden: Insufficient permissions for Holiday Outpass." },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(request.url);
    const summaryOnly = searchParams.get("summaryOnly") === "1";

    if (summaryOnly) {
      const { getActiveHolidayConfigForScope } = await import("@/lib/server/holidayOutpass.js");
      const activeConfig = await getActiveHolidayConfigForScope(scope);
      return NextResponse.json({
        ok: true,
        wardenScope: scope,
        canManage: role === "warden",
        activeConfig,
      });
    }

    const filters = {
      holidayId: searchParams.get("holidayId") || "all",
      date: searchParams.get("date") || "",
      department: searchParams.get("department") || "all",
      student: searchParams.get("student") || "",
      status: searchParams.get("status") || "all",
    };

    const data = await getHolidayOutpassDashboard({ scope, filters });
    return NextResponse.json({
      ok: true,
      wardenScope: scope,
      canManage: role === "warden",
      ...data,
    });
  } catch (err) {
    console.error("[API GET /api/warden/holiday-outpass] Error:", err?.code, err?.message);
    return NextResponse.json(
      { ok: false, message: "Failed to load Holiday Outpass data." },
      { status: 500 }
    );
  }
}

export async function POST(request) {
  try {
    const auth = await getAuthenticatedWarden(request);
    if (auth.error) return auth.error;

    const body = await request.json().catch(() => ({}));
    const rawAction = String(body?.action || "").toLowerCase();
    const shouldActivate =
      rawAction === "activate" || (rawAction === "" && body?.enabled === true);
    const shouldDeactivate =
      rawAction === "deactivate" || (rawAction === "" && body?.enabled === false);

    if (shouldActivate) {
      // Scoped Boys/Girls Warden can ONLY configure their own hostel; never trust client hostelScope
      const requestedScope = normalizeHostelScope(body?.hostelScope);
      const effectiveScope =
        auth.wardenScope === "BOYS" || auth.wardenScope === "GIRLS"
          ? auth.wardenScope
          : requestedScope;

      const config = await activateHolidayMode({
        actor: auth.warden,
        holidayName: body?.holidayName || "Holiday Mode",
        startDate: body?.startDate || "2000-01-01",
        endDate: body?.endDate || "2099-12-31",
        hostelScope: effectiveScope,
        description: body?.description || "",
      });

      return NextResponse.json({
        ok: true,
        enabled: true,
        config,
        message: `Holiday Mode turned ON for ${effectiveScope === "ALL" ? "All Hostels" : `${effectiveScope} Hostel`}.`,
      });
    }

    if (shouldDeactivate) {
      const result = await deactivateHolidayMode({
        actor: auth.warden,
        scope: auth.wardenScope,
        configId: body?.configId || null,
      });

      return NextResponse.json({
        ok: true,
        enabled: false,
        ...result,
        message: "Holiday Mode turned OFF. Existing approved passes remain valid.",
      });
    }

    return NextResponse.json(
      { ok: false, message: "Invalid action. Expected 'activate' or 'deactivate'." },
      { status: 400 }
    );
  } catch (err) {
    console.error("[API POST /api/warden/holiday-outpass] Error:", err?.code, err?.message);
    return NextResponse.json(
      { ok: false, message: err?.message || "Failed to update Holiday Outpass configuration." },
      { status: 400 }
    );
  }
}
