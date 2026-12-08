import { NextResponse } from "next/server";
import { query } from "@/lib/db/mysql.js";
import { getMovementStatus } from "@/lib/utils/movementStatus.js";
import { normalizeDepartment } from "@/lib/services/reviewerAssignmentService.js";
import { resolveParentContact } from "@/lib/utils/contactResolution.js";
import { normalizeHostelScope } from "@/lib/auth/wardenSession.js";
import { getActiveFallbackPolicy } from "@/lib/server/fallbackPolicy.js";

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const department = searchParams.get("department") || searchParams.get("dept");
    const status = searchParams.get("status");
    const type = searchParams.get("type");
    const includeAllTypes = searchParams.get("includeAllTypes") === "1";
    const search = (searchParams.get("search") || "").toLowerCase().trim();

    // Check server session cookie (strictly required)
    let sessionUser = null;
    const sessionCookie = request.cookies.get("dmi_session")?.value;
    if (sessionCookie) {
      try {
        sessionUser = JSON.parse(sessionCookie);
      } catch {}
    }

    if (!sessionUser?.id || !sessionUser?.role) {
      return NextResponse.json(
        { ok: false, code: "UNAUTHENTICATED", message: "Authentication required." },
        { status: 401 }
      );
    }

    const effectiveRole = String(sessionUser.role).toLowerCase();
    const effectiveUserId = String(sessionUser.id).trim();

    const whereClauses = [];
    const params = [];

    // 1. Authenticated Student Scoping
    if (effectiveRole === "student") {
      const authStudentId = sessionUser.studentId || sessionUser.id;
      if (authStudentId) {
        whereClauses.push("(o.student_id = ? OR s.id = ? OR s.student_id = ?)");
        params.push(authStudentId, authStudentId, authStudentId);
      }
    }

    // 2. Staff Scoping
    if (effectiveRole === "staff") {
      if (!includeAllTypes) {
        whereClauses.push("o.type = 'Home Pass'");
      }

      if (effectiveUserId === "FY_STAFF") {
        whereClauses.push("(o.year = 1 OR o.assigned_staff_user_id = 'FY_STAFF')");
      } else if (effectiveUserId && effectiveUserId.endsWith("_STAFF")) {
        const deptCode = effectiveUserId.replace("_STAFF", "");
        const normCode = normalizeDepartment(deptCode);
        whereClauses.push(
          "(o.assigned_staff_user_id = ? OR (o.department = ? AND o.year IN (2, 3, 4))) AND o.year != 1"
        );
        params.push(effectiveUserId, normCode);
      } else if (department && department !== "all" && department !== "ALL") {
        if (department === "FY" || department === "FIRST_YEAR") {
          whereClauses.push("o.year = 1");
        } else {
          const norm = normalizeDepartment(department);
          whereClauses.push("(s.department = ? OR o.department = ?) AND o.year > 1");
          params.push(norm, norm);
        }
      }
    }

    // 3. HOD Scoping (HOD sees all department Home Passes, even when Staff is still Pending)
    if (effectiveRole === "hod") {
      if (!includeAllTypes) {
        whereClauses.push("o.type = 'Home Pass'");
        if (status && status.toLowerCase() === "pending") {
          whereClauses.push("o.status = 'pending' AND COALESCE(o.hod_approval_status, 'PENDING') = 'PENDING'");
        }
      }

      if (effectiveUserId === "FY_HOD") {
        whereClauses.push("(o.year = 1 OR o.assigned_hod_user_id = 'FY_HOD')");
      } else if (effectiveUserId && effectiveUserId.endsWith("_HOD")) {
        const deptCode = effectiveUserId.replace("_HOD", "");
        const normCode = normalizeDepartment(deptCode);
        whereClauses.push(
          "(o.assigned_hod_user_id = ? OR (o.department = ? AND o.year IN (2, 3, 4))) AND o.year != 1"
        );
        params.push(effectiveUserId, normCode);
      } else if (department && department !== "all" && department !== "ALL") {
        if (department === "FY" || department === "FIRST_YEAR") {
          whereClauses.push("o.year = 1");
        } else {
          const norm = normalizeDepartment(department);
          whereClauses.push("(s.department = ? OR o.department = ?) AND o.year > 1");
          params.push(norm, norm);
        }
      }
    }

    // 4. Warden / Admin Scoping (Enforces Boys/Girls hostel isolation server-side)
    if (effectiveRole === "warden" || effectiveRole === "admin") {
      if (effectiveRole === "warden" && effectiveUserId) {
        const wRows = await query(
          `SELECT assigned_hostel FROM users WHERE id = ? AND role = 'warden' LIMIT 1`,
          [effectiveUserId]
        );
        const wardenScope = normalizeHostelScope(wRows?.[0]?.assigned_hostel);
        if (wardenScope === "BOYS") {
          whereClauses.push(
            "(UPPER(COALESCE(s.hostel_type, '')) IN ('BOYS', 'BOYS_HOSTEL') OR (s.hostel_type IS NULL AND LOWER(COALESCE(s.gender, '')) IN ('male', 'm', 'boy', 'boys')))"
          );
        } else if (wardenScope === "GIRLS") {
          whereClauses.push(
            "(UPPER(COALESCE(s.hostel_type, '')) IN ('GIRLS', 'GIRLS_HOSTEL') OR (s.hostel_type IS NULL AND LOWER(COALESCE(s.gender, '')) IN ('female', 'f', 'girl', 'girls')))"
          );
        }
      }

      if (department && department !== "all") {
        const norm = normalizeDepartment(department);
        whereClauses.push("(s.department = ? OR o.department = ?)");
        params.push(norm, norm);
      }
    }

    // 5. Generic Status Filtering
    if (status && status !== "all") {
      const s = status.toLowerCase();
      if (effectiveRole !== "hod") {
        if (s === "pending") {
          if (effectiveRole === "warden" || effectiveRole === "admin") {
            // Warden has complete immediate visibility of all pending/in-review requests
            whereClauses.push("o.status IN ('pending', 'recommended')");
          } else {
            whereClauses.push("o.status IN ('pending', 'recommended')");
          }
        } else if (s === "approved") {
          whereClauses.push("o.status IN ('approved', 'gate_pass_issued')");
        } else if (s === "rejected") {
          whereClauses.push("o.status = 'rejected'");
        } else {
          whereClauses.push("o.status = ?");
          params.push(status);
        }
      }
    }

    // 6. Generic Type Filtering
    if (type && type !== "all") {
      whereClauses.push("o.type LIKE ?");
      params.push(`%${type}%`);
    }

    if (search) {
      const like = `%${search}%`;
      whereClauses.push(
        "(LOWER(o.id) LIKE ? OR LOWER(COALESCE(o.pass_number, '')) LIKE ? OR LOWER(COALESCE(s.name, o.student_name, '')) LIKE ? OR LOWER(o.student_id) LIKE ? OR LOWER(COALESCE(s.reg_no, '')) LIKE ? OR LOWER(COALESCE(s.room_number, o.room_number, '')) LIKE ? OR LOWER(COALESCE(o.destination, '')) LIKE ? OR LOWER(COALESCE(o.reason, '')) LIKE ?)"
      );
      params.push(like, like, like, like, like, like, like, like);
    }

    const pageParam = Number(searchParams.get("page") || 0);
    const limitParam = Number(searchParams.get("limit") || 0);
    const usePagination = Number.isInteger(pageParam) && pageParam > 0 && Number.isInteger(limitParam) && limitParam > 0;
    const safeLimit = usePagination ? Math.min(limitParam, 200) : 0;
    const safeOffset = usePagination ? (pageParam - 1) * safeLimit : 0;

    const whereSQL = whereClauses.length ? "WHERE " + whereClauses.join(" AND ") : "";

    const includeGateJoin = ["warden", "admin", "correspondent"].includes(effectiveRole);

    const sql = `
      SELECT
        o.*,
        COALESCE(s.name, o.student_name) AS student_name,
        COALESCE(s.reg_no, '') AS reg_no,
        COALESCE(s.department, o.department) AS department,
        COALESCE(s.year, o.year) AS year,
        COALESCE(s.room_number, o.room_number) AS room_number,
        COALESCE(s.floor, o.floor) AS floor,
        COALESCE(s.phone, o.student_contact) AS student_phone,
        COALESCE(s.guardian_phone, o.guardian_contact, o.guardian_phone) AS student_guardian_phone,
        COALESCE(s.guardian_name, '') AS guardian_name,
        COALESCE(s.guardian_relation, '') AS guardian_relation,
        s.father_name,
        s.father_phone,
        s.mother_name,
        s.mother_phone,
        s.photo_url AS student_photo,
        IF(sp_idx.has_photo IS NOT NULL, 1, 0) AS has_photo_blob,
        ${includeGateJoin ? "sl_latest.gate_id" : "NULL"} AS last_gate_id
      FROM outpasses o
      LEFT JOIN students s ON s.id = o.student_id OR s.student_id = o.student_id
      LEFT JOIN (
        SELECT DISTINCT student_id, 1 AS has_photo FROM student_photos
      ) sp_idx ON sp_idx.student_id = o.student_id OR sp_idx.student_id = s.student_id
      ${
        includeGateJoin
          ? `LEFT JOIN (
        SELECT sl1.pass_id, sl1.gate_id
        FROM security_logs sl1
        INNER JOIN (
          SELECT pass_id, MAX(timestamp) AS max_ts
          FROM security_logs
          GROUP BY pass_id
        ) slm ON slm.pass_id = sl1.pass_id AND slm.max_ts = sl1.timestamp
      ) sl_latest ON sl_latest.pass_id = o.id`
          : ""
      }
      ${whereSQL}
      ORDER BY o.emergency DESC, o.created_at DESC
      ${usePagination ? "LIMIT ? OFFSET ?" : "LIMIT 300"}
    `;

    const queryParams = usePagination ? [...params, safeLimit, safeOffset] : params;
    const [rows, fallbackPolicy] = await Promise.all([
      query(sql, queryParams),
      getActiveFallbackPolicy(),
    ]);

    const data = rows.map((r) => {
      const isHome = (r.type || "").toLowerCase().includes("home");
      const isOut = (r.status || "").toLowerCase() === "out";
      const isExpPast = r.expected_return_time && new Date(r.expected_return_time).getTime() < Date.now();
      const isOverdue = isOut && isExpPast;
      const effectiveStatus = isOverdue ? "overdue" : r.status;
      const parentContact = resolveParentContact(r);

      const hasStoredPhoto = Boolean(r.has_photo_blob) || (Boolean(r.student_photo) && !String(r.student_photo).startsWith("/api/student/profile/photo"));
      const resolvedPhoto = hasStoredPhoto
        ? (r.student_photo || `/api/student/profile/photo?studentId=${encodeURIComponent(r.student_id)}`)
        : null;

      return {
        id: r.id,
        passNumber: r.pass_number,
        pass_number: r.pass_number,
        studentId: r.student_id,
        student_id: r.student_id,
        studentName: r.student_name || "Student",
        student_name: r.student_name || "Student",
        regNo: r.reg_no || "",
        reg_no: r.reg_no || "",
        department: r.department || "CSE",
        dept: r.department || "CSE",
        year: r.year || 1,
        room: r.room_number || "—",
        roomNo: r.room_number || "—",
        roomNumber: r.room_number || "—",
        floor: r.floor || null,
        type: r.type,
        outpass_type: r.type,
        workflowType: isHome ? "HOME" : "LOCAL",
        workflow_type: isHome ? "HOME" : "LOCAL",
        destination: r.destination,
        reason: r.reason,
        fromTime: r.departure_time,
        departureTime: r.departure_time,
        departure_time: r.departure_time,
        toTime: r.expected_return_time,
        expectedReturnTime: r.expected_return_time,
        expected_return_time: r.expected_return_time,
        actualExitTime: r.actual_exit_time,
        actual_exit_time: r.actual_exit_time,
        actualReturnTime: r.actual_return_time || r.actual_entry_time,
        actualEntryTime: r.actual_return_time || r.actual_entry_time,
        actual_entry_time: r.actual_return_time || r.actual_entry_time,
        gateId: r.last_gate_id || "MAIN",
        gateCheckpoint: r.last_gate_id === "MAIN" ? "Main Campus Gate" : (r.last_gate_id || "Main Campus Gate"),
        movementStatus: getMovementStatus({
          status: effectiveStatus,
          actualExitTime: r.actual_exit_time,
          actualReturnTime: r.actual_return_time || r.actual_entry_time,
        }),
        movement_status: getMovementStatus({
          status: effectiveStatus,
          actualExitTime: r.actual_exit_time,
          actualReturnTime: r.actual_return_time || r.actual_entry_time,
        }),
        status: effectiveStatus,
        rawStatus: r.status,
        overallStatus: r.overall_status || effectiveStatus,
        overall_status: r.overall_status || effectiveStatus,
        isOverdue,
        isLate: Boolean(r.is_late) || isOverdue,
        lateMinutes: r.late_minutes || 0,
        emergency: Boolean(r.emergency),
        guardianConsent: Boolean(r.guardian_consent),
        parentPhone: parentContact.parentPhone,
        parent_phone: parentContact.parentPhone,
        parentName: parentContact.parentName,
        parent_name: parentContact.parentName,
        parentRelation: parentContact.parentRelation,
        parent_relation: parentContact.parentRelation,
        hasParentPhone: parentContact.hasParentPhone,
        fatherPhone: r.father_phone || "",
        motherPhone: r.mother_phone || "",
        guardianPhone: parentContact.parentPhone || "",
        guardianName: parentContact.parentName || "",
        guardian_name: parentContact.parentName || "",
        guardianRelation: parentContact.parentRelation || "",
        guardian_relation: parentContact.parentRelation || "",
        studentPhone: r.student_phone || "",
        photoUrl: resolvedPhoto,
        studentPhoto: resolvedPhoto,
        photo_url: resolvedPhoto,
        qrToken: r.qr_token || null,
        qr_token: r.qr_token || null,

        // Reviewer Assignments
        assignedStaffUserId: r.assigned_staff_user_id || null,
        assigned_staff_user_id: r.assigned_staff_user_id || null,
        assignedHodUserId: r.assigned_hod_user_id || null,
        assigned_hod_user_id: r.assigned_hod_user_id || null,
        assignedAt: r.assigned_at || null,
        assigned_at: r.assigned_at || null,

        // Staff Review Snapshot
        staffApprovalStatus: r.staff_approval_status || (isHome ? "PENDING" : "NOT_REQUIRED"),
        staff_approval_status: r.staff_approval_status || (isHome ? "PENDING" : "NOT_REQUIRED"),
        staffApprovedBy: r.staff_approved_by || null,
        staff_approved_by: r.staff_approved_by || null,
        staffApprovedAt: r.staff_approved_at || null,
        staff_approved_at: r.staff_approved_at || null,
        staffRemarks: r.staff_remarks || null,
        staff_remarks: r.staff_remarks || null,

        // HOD Review Snapshot
        hodApprovalStatus: r.hod_approval_status || (isHome ? "PENDING" : "NOT_REQUIRED"),
        hod_approval_status: r.hod_approval_status || (isHome ? "PENDING" : "NOT_REQUIRED"),
        hodApprovedBy: r.hod_approved_by || null,
        hod_approved_by: r.hod_approved_by || null,
        hodApprovedAt: r.hod_approved_at || null,
        hod_approved_at: r.hod_approved_at || null,
        hodRemarks: r.hod_remarks || null,
        hod_remarks: r.hod_remarks || null,

        // Warden Review Snapshot
        wardenApprovalStatus: r.warden_approval_status || "PENDING",
        warden_approval_status: r.warden_approval_status || "PENDING",
        wardenApprovedBy: r.warden_approved_by || null,
        warden_approved_by: r.warden_approved_by || null,
        wardenApprovedAt: r.warden_approved_at || null,
        warden_approved_at: r.warden_approved_at || null,
        wardenRemarks: r.warden_remarks || null,
        warden_remarks: r.warden_remarks || null,
        wardenReason: r.warden_reason || r.warden_remarks || null,
        warden_reason: r.warden_reason || r.warden_remarks || null,

        appliedAt: r.created_at,
        createdAt: r.created_at,
        created_at: r.created_at,
        updatedAt: r.updated_at,
      };
    });

    return NextResponse.json({
      ok: true,
      data,
      fallbackPolicy,
      total: data.length,
    });
  } catch (err) {
    console.error("[API outpass list] Error:", err);
    return NextResponse.json(
      { ok: false, message: err.message || "Failed to retrieve outpasses from database." },
      { status: 500 }
    );
  }
}
