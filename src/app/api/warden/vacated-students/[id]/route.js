import { NextResponse } from "next/server";
import { getPool } from "@/lib/db/mysql.js";
import { getAuthenticatedWarden } from "@/lib/auth/wardenSession.js";
import { permanentlyDeleteVacatedStudent } from "@/lib/server/studentDeletion.js";

/**
 * DELETE /api/warden/vacated-students/[id]
 * Permanently deletes a VACATED student's personal records from MySQL.
 * Requires authenticated Warden authorized for the student's hostel and explicit confirmation.
 */
export async function DELETE(request, context) {
  try {
    const auth = await getAuthenticatedWarden(request);
    if (auth.error) return auth.error;

    const { id } = await context.params;

    let body = {};
    try {
      body = await request.json();
    } catch {
      body = {};
    }

    if (body?.confirmPermanentDelete !== true) {
      return NextResponse.json(
        {
          ok: false,
          code: "CONFIRMATION_REQUIRED",
          message: "Explicit confirmation is required before permanent deletion.",
        },
        { status: 400 }
      );
    }

    const result = await permanentlyDeleteVacatedStudent(getPool(), {
      targetId: id,
      warden: auth.warden,
      wardenScope: auth.wardenScope,
    });

    return NextResponse.json(
      {
        ok: result.ok,
        code: result.code,
        data: result.data,
        message: result.message,
      },
      { status: result.status }
    );
  } catch (err) {
    console.error("[API DELETE vacated-students] Error:", err);
    return NextResponse.json(
      { ok: false, message: "Failed to permanently delete student record." },
      { status: 500 }
    );
  }
}
