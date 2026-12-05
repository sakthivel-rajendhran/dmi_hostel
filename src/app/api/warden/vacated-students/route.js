import { NextResponse } from "next/server";
import { query } from "@/lib/db/mysql.js";
import {
  getAuthenticatedWarden,
  resolveStudentHostel,
  formatHostelLabel,
} from "@/lib/auth/wardenSession.js";

/**
 * GET /api/warden/vacated-students
 * Returns vacated students scoped strictly to the authenticated Warden's hostel assignment.
 */
export async function GET(request) {
  try {
    const auth = await getAuthenticatedWarden(request);
    if (auth.error) return auth.error;

    const { searchParams } = new URL(request.url);
    const dept = (searchParams.get("dept") || "all").trim();
    const year = (searchParams.get("year") || "all").trim();
    const search = (searchParams.get("search") || "").trim().toLowerCase();

    const whereClauses = [
      "u.role = 'student'",
      "s.hostel_occupancy_status = 'VACATED'",
    ];
    const params = [];

    // Enforce Boys/Girls hostel isolation server-side
    if (auth.wardenScope === "BOYS") {
      whereClauses.push(
        "(UPPER(COALESCE(s.hostel_type, '')) IN ('BOYS', 'BOYS_HOSTEL') OR (s.hostel_type IS NULL AND LOWER(COALESCE(s.gender, '')) IN ('male', 'm', 'boy', 'boys')))"
      );
    } else if (auth.wardenScope === "GIRLS") {
      whereClauses.push(
        "(UPPER(COALESCE(s.hostel_type, '')) IN ('GIRLS', 'GIRLS_HOSTEL') OR (s.hostel_type IS NULL AND LOWER(COALESCE(s.gender, '')) IN ('female', 'f', 'girl', 'girls')))"
      );
    }

    if (dept !== "all") {
      whereClauses.push("s.department = ?");
      params.push(dept);
    }

    if (year !== "all" && !Number.isNaN(Number(year))) {
      whereClauses.push("s.year = ?");
      params.push(Number(year));
    }

    if (search) {
      const like = `%${search}%`;
      whereClauses.push(
        "(LOWER(u.name) LIKE ? OR LOWER(COALESCE(s.student_id, u.id)) LIKE ? OR LOWER(COALESCE(s.reg_no, '')) LIKE ? OR LOWER(COALESCE(s.department, '')) LIKE ? OR LOWER(COALESCE(s.previous_room_number, '')) LIKE ? OR LOWER(COALESCE(w.name, s.vacated_by_name, s.vacated_by, '')) LIKE ?)"
      );
      params.push(like, like, like, like, like, like);
    }

    const pageParam = Number(searchParams.get("page") || 0);
    const limitParam = Number(searchParams.get("limit") || 0);
    const usePagination = Number.isInteger(pageParam) && pageParam > 0 && Number.isInteger(limitParam) && limitParam > 0;
    const safeLimit = usePagination ? Math.min(limitParam, 200) : 0;
    const safeOffset = usePagination ? (pageParam - 1) * safeLimit : 0;

    const whereSQL = "WHERE " + whereClauses.join(" AND ");

    let rows = await query(
      `SELECT
        u.id,
        s.student_id,
        s.reg_no,
        u.name,
        u.email,
        s.department,
        s.year,
        s.gender,
        s.hostel_type,
        s.previous_floor,
        s.previous_room_number,
        s.vacated_at,
        s.vacated_by,
        COALESCE(w.name, s.vacated_by_name, s.vacated_by) AS vacated_by_name,
        s.photo_url
       FROM users u
       INNER JOIN students s ON (s.id = u.id OR s.student_id = u.id)
       LEFT JOIN users w ON w.id = s.vacated_by
       ${whereSQL}
       ORDER BY s.vacated_at DESC, u.created_at DESC
       ${usePagination ? "LIMIT ? OFFSET ?" : ""}`,
      usePagination ? [...params, safeLimit, safeOffset] : params
    );

    rows = (rows || []).map((r) => {
      const hostelCode = resolveStudentHostel(r);
      return {
        ...r,
        hostel_type: hostelCode,
        hostel_label: formatHostelLabel(hostelCode),
      };
    });

    return NextResponse.json({
      ok: true,
      data: rows,
      wardenHostel: auth.wardenScope,
    });
  } catch (err) {
    console.error("GET /api/warden/vacated-students error:", {
      code: err?.code,
      message: err?.message,
    });
    return NextResponse.json(
      { ok: false, message: "Failed to load vacated students." },
      { status: 500 }
    );
  }
}
