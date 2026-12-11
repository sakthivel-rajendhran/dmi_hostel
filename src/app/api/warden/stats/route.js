import { NextResponse } from "next/server";
import { query } from "@/lib/db/mysql.js";
import { getAuthenticatedWarden } from "@/lib/auth/wardenSession.js";
import { createPerfTracker } from "@/lib/server/perfLogger.js";

export async function GET(request) {
  const perf = createPerfTracker("GET /api/warden/stats");
  try {
    const auth = await perf.trackDb(() => getAuthenticatedWarden(request));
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

    const [summaryRows, recentPasses] = await perf.trackDb(() =>
      Promise.all([
        query(
          `SELECT
          (SELECT COUNT(*) FROM students s WHERE 1=1 ${hostelFilter}) AS totalRegistered,
          (SELECT COALESCE(SUM(s.account_status = 'APPROVED' AND COALESCE(s.hostel_occupancy_status, 'ACTIVE') = 'ACTIVE'), 0) FROM students s WHERE 1=1 ${hostelFilter}) AS activeApproved,
          (SELECT COALESCE(SUM(s.account_status IN ('PENDING_WARDEN', 'PENDING')), 0) FROM students s WHERE 1=1 ${hostelFilter}) AS pendingStudents,
          (SELECT COALESCE(SUM(s.account_status = 'REJECTED'), 0) FROM students s WHERE 1=1 ${hostelFilter}) AS rejectedStudents,
          (SELECT COALESCE(SUM(s.room_number IS NOT NULL AND s.room_number != '' AND s.allocation_status = 'accepted' AND COALESCE(s.hostel_occupancy_status, 'ACTIVE') = 'ACTIVE'), 0) FROM students s WHERE 1=1 ${hostelFilter}) AS allocatedStudents,
          (SELECT COUNT(*) FROM hostel_complaints WHERE status NOT IN ('Resolved', 'Rejected') ${complaintHostelFilter}) AS complaintsCount,
          oAgg.pendingLocalPasses,
          oAgg.pendingHomePasses,
          oAgg.overdueStudents,
          oAgg.campusOut,
          oAgg.homeOut
        FROM (
          SELECT
            COALESCE(SUM(o.type = 'Local Pass' AND o.status = 'pending'), 0) AS pendingLocalPasses,
            COALESCE(SUM(o.type = 'Home Pass' AND o.status IN ('pending', 'recommended') AND COALESCE(o.hod_approval_status, 'PENDING') = 'PENDING'), 0) AS pendingHomePasses,
            COALESCE(SUM(o.status = 'overdue' OR (o.status = 'out' AND o.expected_return_time < NOW())), 0) AS overdueStudents,
            COUNT(DISTINCT CASE
              WHEN s.account_status = 'APPROVED'
                AND COALESCE(s.hostel_occupancy_status, 'ACTIVE') = 'ACTIVE'
                AND (o.status IN ('out', 'overdue') OR (o.actual_exit_time IS NOT NULL AND o.actual_return_time IS NULL))
                AND o.status NOT IN ('returned', 'rejected', 'cancelled')
              THEN o.student_id
            END) AS campusOut,
            COUNT(DISTINCT CASE
              WHEN s.account_status = 'APPROVED'
                AND COALESCE(s.hostel_occupancy_status, 'ACTIVE') = 'ACTIVE'
                AND (o.status IN ('out', 'overdue') OR (o.actual_exit_time IS NOT NULL AND o.actual_return_time IS NULL))
                AND o.status NOT IN ('returned', 'rejected', 'cancelled')
                AND LOWER(o.type) LIKE '%home%'
              THEN o.student_id
            END) AS homeOut
          FROM outpasses o
          JOIN students s ON (s.student_id = o.student_id OR s.id = o.student_id)
          WHERE 1=1 ${hostelFilter}
        ) oAgg`,
          complaintParams
        ),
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
      ])
    );

    const sAgg = summaryRows?.[0] || {};
    const oAgg = sAgg;
    const outAgg = sAgg;
    const complaintsRows = [{ c: sAgg.complaintsCount || 0 }];

    const totalStudents = Number(sAgg.activeApproved || 0);
    const campusOut = Number(outAgg.campusOut || 0);
    const campusIn = Math.max(0, totalStudents - campusOut);
    const pendingLocalPasses = Number(oAgg.pendingLocalPasses || 0);
    const pendingHomePasses = Number(oAgg.pendingHomePasses || 0);

    return perf.finish(
      NextResponse.json({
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
      })
    );
  } catch (err) {
    console.error("[API warden stats] Error:", { code: err?.code, message: err?.message });
    return NextResponse.json(
      { ok: false, message: "Failed to calculate warden statistics." },
      { status: 500 }
    );
  }
}
