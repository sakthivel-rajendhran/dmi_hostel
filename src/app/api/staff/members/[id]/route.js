import { NextResponse } from "next/server";
import { query } from "@/lib/db/mysql.js";
import {
  ensureDepartmentStaffSchema,
  resolveAuthenticatedStaffDepartment,
} from "@/lib/server/departmentStaff.js";

export async function DELETE(request, context) {
  try {
    await ensureDepartmentStaffSchema();
    const auth = await resolveAuthenticatedStaffDepartment(request);
    if (auth.error) return auth.error;

    const params = await context.params;
    const memberId = String(params?.id || "").trim();
    if (!memberId) {
      return NextResponse.json(
        { ok: false, message: "Staff member ID is required." },
        { status: 400 }
      );
    }

    const rows = await query(
      `SELECT id, department, staff_name, is_active
       FROM department_staff_members
       WHERE id = ?
       LIMIT 1`,
      [memberId]
    );

    if (!rows || rows.length === 0) {
      return NextResponse.json(
        { ok: false, code: "NOT_FOUND", message: "Staff member not found." },
        { status: 404 }
      );
    }

    const member = rows[0];
    if (String(member.department).toUpperCase() !== String(auth.department).toUpperCase()) {
      return NextResponse.json(
        {
          ok: false,
          code: "FORBIDDEN",
          message: "Forbidden: You can only remove staff members from your own department.",
        },
        { status: 403 }
      );
    }

    if (Number(member.is_active) === 0) {
      return NextResponse.json({
        ok: true,
        message: "Staff member already removed.",
      });
    }

    await query(
      `UPDATE department_staff_members
       SET is_active = 0, removed_at = NOW(), updated_at = NOW()
       WHERE id = ? AND department = ?`,
      [memberId, auth.department]
    );

    return NextResponse.json({
      ok: true,
      message: `"${member.staff_name}" removed from ${auth.department} dropdown.`,
    });
  } catch (err) {
    console.error("[API DELETE /api/staff/members/[id]] Error:", err);
    return NextResponse.json(
      { ok: false, message: "Failed to remove staff member." },
      { status: 500 }
    );
  }
}
