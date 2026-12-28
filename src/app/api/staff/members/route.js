import crypto from "crypto";
import { NextResponse } from "next/server";
import { query } from "@/lib/db/mysql.js";
import {
  ensureDepartmentStaffSchema,
  resolveAuthenticatedStaffDepartment,
  cleanStaffDisplayName,
  normalizeStaffName,
} from "@/lib/server/departmentStaff.js";

export const dynamic = "force-dynamic";

export async function GET(request) {
  try {
    await ensureDepartmentStaffSchema();
    const auth = await resolveAuthenticatedStaffDepartment(request);
    if (auth.error) return auth.error;

    const rows = await query(
      `SELECT id, department, staff_name, created_at
       FROM department_staff_members
       WHERE department = ? AND is_active = 1
       ORDER BY staff_name ASC`,
      [auth.department]
    );

    const data = rows.map((r) => ({
      id: r.id,
      department: r.department,
      staffName: r.staff_name,
      createdAt: r.created_at,
    }));

    return NextResponse.json({
      ok: true,
      department: auth.department,
      data,
    });
  } catch (err) {
    console.error("[API GET /api/staff/members] Error:", err);
    return NextResponse.json(
      { ok: false, message: "Failed to load department staff members." },
      { status: 500 }
    );
  }
}

export async function POST(request) {
  try {
    await ensureDepartmentStaffSchema();
    const auth = await resolveAuthenticatedStaffDepartment(request);
    if (auth.error) return auth.error;

    const body = await request.json().catch(() => ({}));
    const staffName = cleanStaffDisplayName(body?.staffName || body?.staff_name || "");
    const normalizedName = normalizeStaffName(staffName);

    if (!staffName || staffName.length < 2) {
      return NextResponse.json(
        { ok: false, code: "INVALID_NAME", message: "Staff name must be at least 2 characters." },
        { status: 400 }
      );
    }

    if (staffName.length > 120) {
      return NextResponse.json(
        { ok: false, code: "NAME_TOO_LONG", message: "Staff name must not exceed 120 characters." },
        { status: 400 }
      );
    }

    const existing = await query(
      `SELECT id, staff_name, is_active
       FROM department_staff_members
       WHERE department = ? AND normalized_name = ?
       LIMIT 1`,
      [auth.department, normalizedName]
    );

    if (existing.length > 0) {
      const row = existing[0];
      if (Number(row.is_active) === 1) {
        return NextResponse.json(
          {
            ok: false,
            code: "DUPLICATE_STAFF_NAME",
            message: `"${row.staff_name}" is already in the ${auth.department} staff list.`,
          },
          { status: 409 }
        );
      }

      // Reactivate previously removed staff member in the same department
      await query(
        `UPDATE department_staff_members
         SET staff_name = ?, is_active = 1, removed_at = NULL, created_by_user_id = ?, updated_at = NOW()
         WHERE id = ? AND department = ?`,
        [staffName, auth.userId, row.id, auth.department]
      );

      return NextResponse.json(
        {
          ok: true,
          message: `"${staffName}" added to ${auth.department} staff list.`,
          data: {
            id: row.id,
            department: auth.department,
            staffName,
          },
        },
        { status: 201 }
      );
    }

    const newId = `DSM-${crypto.randomBytes(8).toString("hex").toUpperCase()}`;
    await query(
      `INSERT INTO department_staff_members (id, department, staff_name, normalized_name, is_active, created_by_user_id)
       VALUES (?, ?, ?, ?, 1, ?)`,
      [newId, auth.department, staffName, normalizedName, auth.userId]
    );

    return NextResponse.json(
      {
        ok: true,
        message: `"${staffName}" added to ${auth.department} staff list.`,
        data: {
          id: newId,
          department: auth.department,
          staffName,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("[API POST /api/staff/members] Error:", err);
    return NextResponse.json(
      { ok: false, message: "Failed to add staff member." },
      { status: 500 }
    );
  }
}
