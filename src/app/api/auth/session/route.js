import { NextResponse } from "next/server";
import { query } from "@/lib/db/mysql.js";
import { verifyServerSession, clearSessionCookies, applySessionCookies } from "@/lib/auth/session.js";

export const dynamic = "force-dynamic";

export async function GET(request) {
  try {
    const verification = await verifyServerSession(request);
    if (!verification.ok) {
      const res = NextResponse.json(
        { ok: false, code: verification.code, message: verification.message },
        { status: verification.status }
      );
      clearSessionCookies(res, request);
      return res;
    }

    const { session } = verification;
    const rows = await query(
      `SELECT
        u.id, u.email, u.role, u.name, u.phone, u.avatar_url,
        u.must_change_password, u.status, u.disable_reason,
        COALESCE(s.account_status, u.account_status, 'PENDING_WARDEN') AS account_status,
        s.student_id, s.reg_no, s.gender, s.department, s.programme, s.section,
        s.year, s.batch, s.floor, s.room_number, s.room_verified,
        s.guardian_name, s.guardian_phone, s.guardian_relation,
        s.father_name, s.father_phone, s.mother_name, s.mother_phone, s.dob,
        s.home_address, s.blood_group, s.photo_url, s.profile_completed,
        s.allocation_status,
        sp.department AS staff_department,
        sp.designation AS staff_designation,
        sp.assigned_years AS staff_assigned_years
      FROM users u
      LEFT JOIN students s ON s.id = u.id OR s.student_id = u.id
      LEFT JOIN staff_profiles sp ON sp.user_id = u.id
      WHERE u.id = ?
      LIMIT 1`,
      [String(session.id)]
    );

    if (!rows || rows.length === 0) {
      const res = NextResponse.json(
        { ok: false, code: "NOT_FOUND", message: "Account not found." },
        { status: 401 }
      );
      clearSessionCookies(res, request);
      return res;
    }

    const user = rows[0];
    const isDisabled = user.status === "disabled" || user.status === "Disabled";
    if (isDisabled || (user.role === "student" && String(user.account_status || "").toUpperCase() !== "APPROVED")) {
      const res = NextResponse.json(
        { ok: false, code: "ACCOUNT_UNAUTHORIZED", message: "Account is no longer active." },
        { status: 401 }
      );
      clearSessionCookies(res, request);
      return res;
    }

    let parsedAssignedYears = null;
    if (user.staff_assigned_years) {
      try {
        parsedAssignedYears = typeof user.staff_assigned_years === "string"
          ? JSON.parse(user.staff_assigned_years)
          : user.staff_assigned_years;
      } catch {
        parsedAssignedYears = null;
      }
    }

    const userData = {
      id: user.id,
      studentId: user.student_id || user.id,
      name: user.name,
      gender: user.gender || null,
      email: user.email,
      role: user.role,
      phone: user.phone || "",
      department: user.department || user.staff_department || "CSE",
      designation: user.staff_designation || null,
      assignedYears: parsedAssignedYears,
      programme: user.programme || "B.Tech",
      section: user.section || "Section A",
      year: user.year || 1,
      batch: user.batch || "2023 – 2027",
      regNo: user.reg_no || "",
      floor: user.floor || null,
      roomNo: user.room_number || null,
      guardianName: user.guardian_name || "",
      guardianPhone: user.guardian_phone || "",
      guardianRelation: user.guardian_relation || "Father",
      fatherName: user.father_name || "",
      fatherPhone: user.father_phone || "",
      motherName: user.mother_name || "",
      motherPhone: user.mother_phone || "",
      address: user.home_address || "",
      bloodGroup: user.blood_group || "O+ve",
      dob: user.dob || "",
      photo: user.photo_url || user.avatar_url || null,
      photoUrl: user.photo_url || user.avatar_url || null,
      profileCompleted: Boolean(user.profile_completed),
      accountStatus: user.account_status || "APPROVED",
      allocationStatus: user.allocation_status || "waiting_for_warden",
      mustChangePassword: Boolean(user.must_change_password),
    };

    const response = NextResponse.json({
      ok: true,
      data: {
        user: userData,
        role: user.role,
        mustChangePassword: Boolean(user.must_change_password),
        expiresAt: null,
      },
    });

    const sig = request.cookies.get("dmi_session_sig")?.value;
    if (sig) {
      applySessionCookies(response, request, {
        payload: session,
        sig,
      });
    }

    return response;
  } catch (err) {
    console.error("[API GET /api/auth/session] Error:", err?.code, err?.message);
    return NextResponse.json(
      { ok: false, code: "SESSION_ERROR", message: "Unable to validate session." },
      { status: 500 }
    );
  }
}
