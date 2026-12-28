import { NextResponse } from "next/server";
import { query, getPool } from "@/lib/db/mysql.js";
import {
  normalizeHostelScope,
  resolveStudentHostel,
  formatHostelLabel,
} from "@/lib/auth/wardenSession.js";
import { verifyServerSession } from "@/lib/auth/session.js";

/** GET /api/warden/student-allocations
 *  Returns all students with their latest allocation decision info.
 *  Query params: status (waiting_for_warden|accepted|rejected|all), dept, year, search
 */
export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status") || "all";
    const dept   = searchParams.get("dept") || "all";
    const year   = searchParams.get("year") || "all";
    const search = (searchParams.get("search") || "").trim().toLowerCase();

    let whereClauses = [
      "u.role = 'student'",
      "COALESCE(s.hostel_occupancy_status, 'ACTIVE') = 'ACTIVE'",
    ];
    const params = [];

    // Require authenticated Warden, Correspondent, or Admin session
    const verification = await verifyServerSession(request);
    if (!verification.ok) {
      return NextResponse.json(
        { ok: false, code: verification.code, message: verification.message || "Forbidden: Warden or Administrator session required." },
        { status: verification.status || 401 }
      );
    }

    const parsedSession = verification.session;
    const sessionRole = String(parsedSession?.role || "").toLowerCase();
    if (!parsedSession?.id || !["warden", "correspondent", "admin"].includes(sessionRole)) {
      return NextResponse.json(
        { ok: false, message: "Forbidden: Warden or Administrator session required." },
        { status: 403 }
      );
    }

    let wardenHostel = "ALL";
    if (sessionRole === "warden") {
      if (verification.user?.assigned_hostel !== undefined) {
        wardenHostel = normalizeHostelScope(verification.user.assigned_hostel);
      } else {
        const wRows = await query(
          `SELECT assigned_hostel FROM users WHERE id = ? AND role = 'warden' LIMIT 1`,
          [String(parsedSession.id).trim()]
        );
        if (!wRows?.length) {
          return NextResponse.json(
            { ok: false, message: "Forbidden: Warden account not found." },
            { status: 403 }
          );
        }
        wardenHostel = normalizeHostelScope(wRows[0].assigned_hostel);
      }
    }

    if (wardenHostel === "BOYS") {
      whereClauses.push(
        "(UPPER(COALESCE(s.hostel_type, '')) IN ('BOYS', 'BOYS_HOSTEL') OR (s.hostel_type IS NULL AND LOWER(COALESCE(s.gender, '')) IN ('male', 'm', 'boy', 'boys')))"
      );
    } else if (wardenHostel === "GIRLS") {
      whereClauses.push(
        "(UPPER(COALESCE(s.hostel_type, '')) IN ('GIRLS', 'GIRLS_HOSTEL') OR (s.hostel_type IS NULL AND LOWER(COALESCE(s.gender, '')) IN ('female', 'f', 'girl', 'girls')))"
      );
    }

    if (status !== "all") {
      const s = status.toLowerCase();
      if (s === "pending" || s === "waiting_for_warden" || s === "pending_warden") {
        whereClauses.push("(COALESCE(u.account_status, 'PENDING_WARDEN') IN ('PENDING_WARDEN', 'PENDING') OR s.allocation_status = 'waiting_for_warden')");
      } else if (s === "accepted" || s === "approved") {
        whereClauses.push("(COALESCE(u.account_status, '') = 'APPROVED' AND s.allocation_status != 'rejected')");
      } else if (s === "rejected") {
        whereClauses.push("(COALESCE(u.account_status, '') = 'REJECTED' OR s.allocation_status = 'rejected')");
      } else {
        whereClauses.push("s.allocation_status = ?");
        params.push(status);
      }
    }
    if (dept !== "all") {
      whereClauses.push("s.department = ?");
      params.push(dept);
    }
    if (year !== "all") {
      whereClauses.push("s.year = ?");
      params.push(Number(year));
    }

    const whereSQL = whereClauses.length ? "WHERE " + whereClauses.join(" AND ") : "";

    const sql = `
      SELECT
        u.id,
        s.student_id,
        s.reg_no,
        u.name,
        u.email,
        COALESCE(u.phone, s.phone) AS phone,
        s.gender,
        s.department,
        s.year,
        s.programme,
        s.section,
        s.batch,
        s.floor,
        s.room_number,
        s.guardian_name,
        s.guardian_phone,
        s.guardian_relation,
        s.photo_url,
        s.allocation_status,
        COALESCE(s.hostel_occupancy_status, 'ACTIVE') AS hostel_occupancy_status,
        s.hostel_type,
        COALESCE(u.account_status, s.account_status, 'PENDING_WARDEN') AS account_status,
        u.created_at AS registered_at,
        COALESCE(sra.decided_at, ad.decided_at) AS decided_at,
        COALESCE(sra.reason, ad.rejection_reason) AS rejection_reason,
        COALESCE(sra.warden_id, ad.warden_id) AS warden_id
      FROM users u
      LEFT JOIN students s ON s.id = u.id OR s.student_id = u.id
      LEFT JOIN (
        SELECT sra1.student_id, sra1.decided_at, sra1.reason, sra1.warden_id
        FROM student_registration_approvals sra1
        INNER JOIN (
          SELECT student_id, MAX(id) AS max_id
          FROM student_registration_approvals
          GROUP BY student_id
        ) sra_max ON sra_max.max_id = sra1.id
      ) sra ON sra.student_id = u.id
      LEFT JOIN (
        SELECT ad1.student_id, ad1.decided_at, ad1.rejection_reason, ad1.warden_id
        FROM allocation_decisions ad1
        INNER JOIN (
          SELECT student_id, MAX(id) AS max_id
          FROM allocation_decisions
          GROUP BY student_id
        ) ad_max ON ad_max.max_id = ad1.id
      ) ad ON ad.student_id = u.id
      ${whereSQL}
      ORDER BY u.created_at DESC
    `;

    // Summary counters (always over active students in scope, ignoring UI filters)
    const countWhere = ["u.role = 'student'", "COALESCE(s.hostel_occupancy_status, 'ACTIVE') = 'ACTIVE'"];
    if (wardenHostel === "BOYS") {
      countWhere.push(
        "(UPPER(COALESCE(s.hostel_type, '')) IN ('BOYS', 'BOYS_HOSTEL') OR (s.hostel_type IS NULL AND LOWER(COALESCE(s.gender, '')) IN ('male', 'm', 'boy', 'boys')))"
      );
    } else if (wardenHostel === "GIRLS") {
      countWhere.push(
        "(UPPER(COALESCE(s.hostel_type, '')) IN ('GIRLS', 'GIRLS_HOSTEL') OR (s.hostel_type IS NULL AND LOWER(COALESCE(s.gender, '')) IN ('female', 'f', 'girl', 'girls')))"
      );
    }

    const pageParam = Number(searchParams.get("page") || 0);
    const limitParam = Number(searchParams.get("limit") || 0);
    const usePagination = Number.isInteger(pageParam) && pageParam > 0 && Number.isInteger(limitParam) && limitParam > 0;
    const safeLimit = usePagination ? Math.min(limitParam, 200) : 0;
    const safeOffset = usePagination ? (pageParam - 1) * safeLimit : 0;

    let searchSQL = sql;
    let searchParamsList = [...params];
    if (search) {
      const like = `%${search}%`;
      const searchCond =
        "(LOWER(u.name) LIKE ? OR LOWER(COALESCE(s.student_id, u.id)) LIKE ? OR LOWER(COALESCE(s.reg_no, '')) LIKE ? OR LOWER(COALESCE(u.email, '')) LIKE ? OR LOWER(COALESCE(s.room_number, '')) LIKE ? OR LOWER(COALESCE(u.phone, s.phone, '')) LIKE ?)";
      searchSQL = searchSQL.replace(
        "ORDER BY u.created_at DESC",
        `${whereSQL ? "AND" : "WHERE"} ${searchCond}\n      ORDER BY u.created_at DESC`
      );
      searchParamsList.push(like, like, like, like, like, like);
    }

    if (usePagination) {
      searchSQL += `\n      LIMIT ${Number(safeLimit)} OFFSET ${Number(safeOffset)}`;
    }

    const pool = getPool();
    const [[rows], [counts]] = await Promise.all([
      pool.query(searchSQL, searchParamsList),
      pool.query(`
        SELECT
          COUNT(*) AS total,
          COALESCE(SUM(COALESCE(u.account_status, 'PENDING_WARDEN') IN ('PENDING_WARDEN', 'PENDING') OR s.allocation_status = 'waiting_for_warden'), 0) AS pending,
          COALESCE(SUM(COALESCE(u.account_status, '') = 'APPROVED' OR s.allocation_status = 'accepted'), 0) AS accepted,
          COALESCE(SUM(COALESCE(u.account_status, '') = 'REJECTED' OR s.allocation_status = 'rejected'), 0) AS rejected
        FROM users u
        LEFT JOIN students s ON s.id = u.id OR s.student_id = u.id
        WHERE ${countWhere.join(" AND ")}
      `),
    ]);

    const formattedRows = (rows || []).map((r) => {
      const hostelCode = resolveStudentHostel(r);
      return {
        ...r,
        hostel_type: hostelCode,
        hostel_label: formatHostelLabel(hostelCode),
      };
    });

    const summary = counts[0] || { total: 0, pending: 0, accepted: 0, rejected: 0 };

    return NextResponse.json({
      ok: true,
      data: formattedRows,
      wardenHostel,
      meta: {
        ...summary,
        ...(usePagination
          ? {
              page: pageParam,
              limit: safeLimit,
              totalPages: Math.max(1, Math.ceil(Number(summary.total || 0) / safeLimit)),
            }
          : {}),
      },
    });
  } catch (err) {
    console.error("GET /api/warden/student-allocations error:", {
      code: err?.code,
      errno: err?.errno,
      sqlState: err?.sqlState,
      message: err?.message,
    });
    return NextResponse.json(
      {
        ok: false,
        message: err?.code
          ? `Failed to fetch student allocations (${err.code}).`
          : "Failed to fetch student allocations.",
      },
      { status: 500 }
    );
  }
}
