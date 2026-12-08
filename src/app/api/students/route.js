import { query } from "@/lib/db/mysql.js";
import { NextResponse } from "next/server";
import { normalizeHostelScope } from "@/lib/auth/wardenSession.js";

function readSession(request) {
  const raw = request.cookies.get("dmi_session")?.value;
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    try {
      return JSON.parse(decodeURIComponent(raw));
    } catch {
      return null;
    }
  }
}

/**
 * GET /api/students
 * Fetches students from MySQL database.
 * Query params: status (default: 'accepted', or 'waiting_for_warden', 'rejected', 'all'), department, year, search, floor
 */
export async function GET(request) {
  try {
    const session = readSession(request);
    if (!session?.id || !session?.role) {
      return NextResponse.json(
        { ok: false, message: "Authentication required." },
        { status: 401 }
      );
    }

    const sessionRole = String(session.role).toLowerCase();
    if (!["warden", "staff", "hod", "correspondent", "admin"].includes(sessionRole)) {
      return NextResponse.json(
        { ok: false, message: "Forbidden: Insufficient permissions to view student directory." },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status") || "accepted";
    const dept = searchParams.get("department") || searchParams.get("dept") || "all";
    const year = searchParams.get("year") || "all";
    const search = (searchParams.get("search") || "").trim().toLowerCase();
    const floor = searchParams.get("floor") || "all";

    const whereClauses = [
      "u.role = 'student'",
      "COALESCE(s.hostel_occupancy_status, 'ACTIVE') = 'ACTIVE'",
    ];
    const params = [];

    if (sessionRole === "warden") {
      const wRows = await query(
        `SELECT assigned_hostel FROM users WHERE id = ? AND role = 'warden' LIMIT 1`,
        [String(session.id).trim()]
      );
      const scope = normalizeHostelScope(wRows?.[0]?.assigned_hostel);
      if (scope === "BOYS") {
        whereClauses.push(
          "(UPPER(COALESCE(s.hostel_type, '')) IN ('BOYS', 'BOYS_HOSTEL') OR (s.hostel_type IS NULL AND LOWER(COALESCE(s.gender, '')) IN ('male', 'm', 'boy', 'boys')))"
        );
      } else if (scope === "GIRLS") {
        whereClauses.push(
          "(UPPER(COALESCE(s.hostel_type, '')) IN ('GIRLS', 'GIRLS_HOSTEL') OR (s.hostel_type IS NULL AND LOWER(COALESCE(s.gender, '')) IN ('female', 'f', 'girl', 'girls')))"
        );
      }
    }

    if (status !== "all") {
      if (status === "accepted" || status === "approved") {
        whereClauses.push("(s.allocation_status = 'accepted' AND COALESCE(u.account_status, 'APPROVED') = 'APPROVED')");
      } else if (status === "waiting_for_warden" || status === "pending") {
        whereClauses.push("(s.allocation_status = 'waiting_for_warden' OR COALESCE(u.account_status, 'PENDING_WARDEN') IN ('PENDING_WARDEN', 'PENDING'))");
      } else {
        whereClauses.push("s.allocation_status = ?");
        params.push(status);
      }
    }

    if (dept !== "all" && dept !== "ALL") {
      whereClauses.push("s.department = ?");
      params.push(dept);
    }

    if (year !== "all") {
      whereClauses.push("s.year = ?");
      params.push(Number(year));
    }

    if (floor !== "all") {
      const floorUpper = floor.trim().toUpperCase();
      if (floorUpper === "GF" || floorUpper.includes("GROUND")) {
        whereClauses.push("(UPPER(COALESCE(s.floor, '')) = 'GF' OR UPPER(COALESCE(s.floor, '')) LIKE '%GROUND%')");
      } else if (floorUpper === "F2" || floorUpper.includes("2")) {
        whereClauses.push("(UPPER(COALESCE(s.floor, '')) = 'F2' OR COALESCE(s.floor, '') LIKE '%2%')");
      } else if (floorUpper === "F3" || floorUpper.includes("3")) {
        whereClauses.push("(UPPER(COALESCE(s.floor, '')) = 'F3' OR COALESCE(s.floor, '') LIKE '%3%')");
      } else if (floorUpper === "F4" || floorUpper.includes("4")) {
        whereClauses.push("(UPPER(COALESCE(s.floor, '')) = 'F4' OR COALESCE(s.floor, '') LIKE '%4%')");
      } else {
        whereClauses.push("s.floor = ?");
        params.push(floor);
      }
    }

    if (search) {
      const like = `%${search}%`;
      whereClauses.push(
        "(LOWER(s.name) LIKE ? OR LOWER(s.student_id) LIKE ? OR LOWER(COALESCE(u.email, '')) LIKE ? OR LOWER(COALESCE(s.reg_no, '')) LIKE ? OR LOWER(COALESCE(s.room_number, '')) LIKE ?)"
      );
      params.push(like, like, like, like, like);
    }

    const pageParam = Number(searchParams.get("page") || 0);
    const limitParam = Number(searchParams.get("limit") || 0);
    const usePagination = Number.isInteger(pageParam) && pageParam > 0 && Number.isInteger(limitParam) && limitParam > 0;
    const safeLimit = usePagination ? Math.min(limitParam, 200) : 0;
    const safeOffset = usePagination ? (pageParam - 1) * safeLimit : 0;

    const whereSQL = whereClauses.length ? "WHERE " + whereClauses.join(" AND ") : "";

    const sql = `
      SELECT
        s.id,
        s.student_id,
        s.reg_no,
        s.name,
        s.department,
        s.programme,
        s.section,
        s.year,
        s.batch,
        s.phone AS student_phone,
        s.floor,
        s.room_number,
        s.room_verified,
        s.guardian_name,
        s.guardian_phone,
        s.guardian_relation,
        s.photo_url,
        IF(sp.student_id IS NOT NULL, 1, 0) AS has_photo_blob,
        sp.photo_updated_at,
        s.profile_completed,
        s.allocation_status,
        s.created_at,
        u.email,
        u.phone AS user_phone,
        u.avatar_url,
        u.status AS user_status,
        u.account_status
      FROM students s
      JOIN users u ON (u.id = s.id OR u.id = s.student_id)
      LEFT JOIN (
        SELECT student_id, MAX(updated_at) AS photo_updated_at
        FROM student_photos
        GROUP BY student_id
      ) sp ON (sp.student_id = s.student_id OR sp.student_id = s.id)
      ${whereSQL}
      ORDER BY s.name ASC
      ${usePagination ? "LIMIT ? OFFSET ?" : ""}
    `;

    const queryParams = usePagination ? [...params, safeLimit, safeOffset] : params;
    let totalCount = null;
    let rows;
    if (usePagination) {
      const [fetchedRows, countRows] = await Promise.all([
        query(sql, queryParams),
        query(
          `SELECT COUNT(*) AS total FROM students s JOIN users u ON (u.id = s.id OR u.id = s.student_id) ${whereSQL}`,
          params
        ),
      ]);
      rows = fetchedRows;
      totalCount = Number(countRows?.[0]?.total || 0);
    } else {
      rows = await query(sql, queryParams);
    }

    const data = rows.map((s) => {
      const sid = s.student_id || s.id;
      const rawUrl = s.photo_url || s.avatar_url || "";
      const hasStoredPhoto =
        Boolean(s.has_photo_blob) ||
        (Boolean(rawUrl) && !String(rawUrl).startsWith("/api/student/profile/photo"));
      let resolvedPhoto = null;
      if (hasStoredPhoto) {
        if (rawUrl && !rawUrl.startsWith("/api/student/profile/photo")) {
          resolvedPhoto = rawUrl;
        } else {
          const ver = s.photo_updated_at ? new Date(s.photo_updated_at).getTime() : "";
          resolvedPhoto = `/api/student/profile/photo?studentId=${encodeURIComponent(sid)}${ver ? `&v=${ver}` : ""}`;
        }
      }

      return {
        id: s.id,
        studentId: s.student_id || s.id,
        regNo: s.reg_no || "",
        regNumber: s.reg_no || "",
        name: s.name,
        email: s.email || "",
        phone: s.student_phone || s.user_phone || "",
        parentPhone: s.guardian_phone || "",
        guardianPhone: s.guardian_phone || "",
        guardianName: s.guardian_name || "",
        guardianRelation: s.guardian_relation || "Father",
        dept: s.department,
        department: s.department,
        programme: s.programme || "B.E.",
        section: s.section || "A",
        batch: s.batch || "",
        year: s.year,
        floor: s.floor || null,
        floorLabel: s.floor || "Hostel Floor",
        room: s.room_number || "—",
        roomNo: s.room_number || "—",
        roomNumber: s.room_number || "—",
        bedNumber: 1,
        allocationStatus: s.allocation_status || "waiting_for_warden",
        accountStatus: s.account_status || s.user_status || "APPROVED",
        status: "In Campus",
        profileCompleted: Boolean(s.profile_completed),
        photoUrl: resolvedPhoto,
        avatar: resolvedPhoto,
        createdAt: s.created_at,
      };
    });

    return NextResponse.json({
      ok: true,
      data,
      meta: {
        total: totalCount !== null ? totalCount : data.length,
        ...(usePagination
          ? {
              page: pageParam,
              limit: safeLimit,
              totalPages: Math.max(1, Math.ceil((totalCount || 0) / safeLimit)),
            }
          : {}),
      },
    });
  } catch (err) {
    console.error("GET /api/students error:", err);
    return NextResponse.json(
      { ok: false, message: "Failed to fetch students from database." },
      { status: 500 }
    );
  }
}
