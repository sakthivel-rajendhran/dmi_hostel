import { NextResponse } from "next/server";
import { query } from "@/lib/db/mysql.js";
import { getAuthenticatedWarden } from "@/lib/auth/wardenSession.js";

export async function GET(request) {
  try {
    const auth = await getAuthenticatedWarden(request);
    if (auth.error) return auth.error;

    const hostelFilter =
      auth.wardenScope === "BOYS"
        ? "AND (UPPER(COALESCE(s.hostel_type, '')) IN ('BOYS', 'BOYS_HOSTEL') OR (s.hostel_type IS NULL AND LOWER(COALESCE(s.gender, '')) IN ('male', 'm', 'boy', 'boys')))"
        : auth.wardenScope === "GIRLS"
        ? "AND (UPPER(COALESCE(s.hostel_type, '')) IN ('GIRLS', 'GIRLS_HOSTEL') OR (s.hostel_type IS NULL AND LOWER(COALESCE(s.gender, '')) IN ('female', 'f', 'girl', 'girls')))"
        : "";

    const complaintHostelFilter =
      auth.wardenScope === "BOYS" || auth.wardenScope === "GIRLS"
        ? "AND hostel_id = ?"
        : "";
    const complaintParams =
      auth.wardenScope === "BOYS" || auth.wardenScope === "GIRLS" ? [auth.wardenScope] : [];

    const [
      studentAggRows,
      outpassAggRows,
      campusOutRows,
      complaintsRows,
      recentPasses,
    ] = await Promise.all([
      query(`
        SELECT
          COUNT(*) AS totalRegistered,
          COALESCE(SUM(s.account_status = 'APPROVED' AND COALESCE(s.hostel_occupancy_status, 'ACTIVE') = 'ACTIVE'), 0) AS activeApproved,
          COALESCE(SUM(s.account_status IN ('PENDING_WARDEN', 'PENDING')), 0) AS pendingStudents,
          COALESCE(SUM(s.account_status = 'REJECTED'), 0) AS rejectedStudents,
          COALESCE(SUM(s.room_number IS NOT NULL AND s.room_number != '' AND s.allocation_status = 'accepted' AND COALESCE(s.hostel_occupancy_status, 'ACTIVE') = 'ACTIVE'), 0) AS allocatedStudents
        FROM students s
        WHERE 1=1 ${hostelFilter}
      `),
      query(`
        SELECT
          COALESCE(SUM(o.type = 'Local Pass' AND o.status = 'pending'), 0) AS pendingLocalPasses,
          COALESCE(SUM(o.type = 'Home Pass' AND o.status IN ('pending', 'recommended') AND COALESCE(o.hod_approval_status, 'PENDING') = 'PENDING'), 0) AS pendingHomePasses,
          COALESCE(SUM(o.status = 'overdue' OR (o.status = 'out' AND o.expected_return_time < NOW())), 0) AS overdueStudents
        FROM outpasses o
        JOIN students s ON (s.student_id = o.student_id OR s.id = o.student_id)
        WHERE 1=1 ${hostelFilter}
      `),
      query(`
        SELECT
          COUNT(DISTINCT CASE
            WHEN (o.status IN ('out', 'overdue') OR (o.actual_exit_time IS NOT NULL AND o.actual_return_time IS NULL))
              AND o.status NOT IN ('returned', 'rejected', 'cancelled')
            THEN o.student_id
          END) AS campusOut,
          COUNT(DISTINCT CASE
            WHEN (o.status IN ('out', 'overdue') OR (o.actual_exit_time IS NOT NULL AND o.actual_return_time IS NULL))
              AND o.status NOT IN ('returned', 'rejected', 'cancelled')
              AND LOWER(o.type) LIKE '%home%'
            THEN o.student_id
          END) AS homeOut
        FROM outpasses o
        JOIN students s ON (s.student_id = o.student_id OR s.id = o.student_id)
        WHERE s.account_status = 'APPROVED'
          AND COALESCE(s.hostel_occupancy_status, 'ACTIVE') = 'ACTIVE'
          ${hostelFilter}
      `),
      query(
        `SELECT COUNT(*) AS c FROM hostel_complaints WHERE status NOT IN ('Resolved', 'Rejected') ${complaintHostelFilter}`,
        complaintParams
      ).catch(() => [{ c: 0 }]),
      query(
        `SELECT
          o.id, o.pass_number, o.type, o.status, o.destination, o.created_at, o.updated_at,
          s.name AS student_name, s.student_id
         FROM outpasses o
         LEFT JOIN students s ON s.id = o.student_id OR s.student_id = o.student_id
         WHERE 1=1 ${hostelFilter}
         ORDER BY o.updated_at DESC
         LIMIT 6`
      ),
    ]);

    const sAgg = studentAggRows?.[0] || {};
    const oAgg = outpassAggRows?.[0] || {};
    const outAgg = campusOutRows?.[0] || {};

    const totalStudents = Number(sAgg.activeApproved || 0);
    const campusOut = Number(outAgg.campusOut || 0);
    const campusIn = Math.max(0, totalStudents - campusOut);
    const pendingLocalPasses = Number(oAgg.pendingLocalPasses || 0);
    const pendingHomePasses = Number(oAgg.pendingHomePasses || 0);

    return NextResponse.json({
      ok: true,
      data: {
        totalStudents,
        campusIn,
        campusOut,
        complaints: Number(complaintsRows?.[0]?.c || 0),
        totalRegistered: Number(sAgg.totalRegistered || 0),
        approvedStudents: totalStudents,
        pendingStudents: Number(sAgg.pendingStudents || 0),
        rejectedStudents: Number(sAgg.rejectedStudents || 0),
        allocatedStudents: Number(sAgg.allocatedStudents || 0),
        pendingLocalPasses,
        pendingHomePasses,
        pendingPasses: pendingLocalPasses + pendingHomePasses,
        homeOut: Number(outAgg.homeOut || 0),
        studentsOutside: campusOut,
        overdueStudents: Number(oAgg.overdueStudents || 0),
        recentActivity: recentPasses || [],
      },
    });
  } catch (err) {
    console.error("[API warden stats] Error:", { code: err?.code, message: err?.message });
    return NextResponse.json(
      { ok: false, message: "Failed to calculate warden statistics." },
      { status: 500 }
    );
  }
}
