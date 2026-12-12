import { NextResponse } from "next/server";
import writeXlsxFile from "write-excel-file/node";
import { query } from "@/lib/db/mysql.js";
import { getAuthenticatedWarden } from "@/lib/auth/wardenSession.js";
import { normalizeDepartment } from "@/lib/services/reviewerAssignmentService.js";

export const dynamic = "force-dynamic";

function formatDateTimeIst(value) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(d);
}

function toStringCell(val) {
  return { type: String, value: val === null || val === undefined ? "" : String(val) };
}

export async function GET(request) {
  try {
    const auth = await getAuthenticatedWarden(request);
    if (auth.error) return auth.error;

    const { searchParams } = new URL(request.url);
    const department = (searchParams.get("department") || "all").trim();
    const statusFilter = (searchParams.get("status") || "all").trim().toLowerCase();
    const search = (searchParams.get("search") || "").trim().toLowerCase();

    const whereClauses = [
      "(LOWER(COALESCE(o.status, '')) IN ('approved', 'gate_pass_issued', 'out', 'overdue', 'returned') OR o.actual_exit_time IS NOT NULL)",
    ];
    const params = [];

    if (auth.wardenScope === "BOYS") {
      whereClauses.push(
        "(UPPER(COALESCE(s.hostel_type, '')) IN ('BOYS', 'BOYS_HOSTEL') OR (s.hostel_type IS NULL AND LOWER(COALESCE(s.gender, '')) IN ('male', 'm', 'boy', 'boys')))"
      );
    } else if (auth.wardenScope === "GIRLS") {
      whereClauses.push(
        "(UPPER(COALESCE(s.hostel_type, '')) IN ('GIRLS', 'GIRLS_HOSTEL') OR (s.hostel_type IS NULL AND LOWER(COALESCE(s.gender, '')) IN ('female', 'f', 'girl', 'girls')))"
      );
    }

    if (department && department.toLowerCase() !== "all") {
      const normDept = normalizeDepartment(department);
      whereClauses.push("(UPPER(COALESCE(s.department, o.department, '')) = ?)");
      params.push(normDept);
    }

    if (search) {
      const like = `%${search}%`;
      whereClauses.push(
        "(LOWER(COALESCE(s.name, o.student_name, '')) LIKE ? OR LOWER(COALESCE(o.student_id, '')) LIKE ? OR LOWER(COALESCE(s.reg_no, '')) LIKE ? OR LOWER(COALESCE(o.pass_number, o.id, '')) LIKE ? OR LOWER(COALESCE(o.destination, '')) LIKE ? OR LOWER(COALESCE(o.reason, '')) LIKE ?)"
      );
      params.push(like, like, like, like, like, like);
    }

    const whereSQL = "WHERE " + whereClauses.join(" AND ");
    const rows = await query(
      `SELECT
        o.id,
        o.pass_number,
        o.student_id,
        COALESCE(s.name, o.student_name, '') AS student_name,
        COALESCE(s.reg_no, '') AS reg_no,
        COALESCE(s.department, o.department, '') AS department,
        COALESCE(s.year, o.year, '') AS year,
        COALESCE(s.room_number, o.room_number, '') AS room_number,
        COALESCE(s.gender, '') AS gender,
        COALESCE(o.type, o.outpass_type, '') AS outpass_type,
        COALESCE(o.destination, '') AS destination,
        o.status,
        o.actual_exit_time,
        o.actual_return_time,
        o.expected_return_time,
        o.is_late,
        o.late_minutes,
        gms.gate_station,
        gms.gate_id
       FROM outpasses o
       LEFT JOIN students s ON (s.student_id = o.student_id OR s.id = o.student_id)
       LEFT JOIN gate_movement_summaries gms ON gms.pass_id = o.id
       ${whereSQL}
       ORDER BY o.updated_at DESC, o.created_at DESC`,
      params
    );

    const nowTs = Date.now();
    const mapped = [];

    for (const r of rows || []) {
      const rawSt = String(r.status || "").toLowerCase();
      const hasExit = Boolean(r.actual_exit_time);
      const hasReturn = Boolean(r.actual_return_time);
      const expTime = r.expected_return_time ? new Date(r.expected_return_time).getTime() : 0;
      const isOut = rawSt === "out" || (hasExit && !hasReturn && rawSt !== "returned");
      const isOverdue = (isOut || rawSt === "overdue") && expTime > 0 && expTime < nowTs;

      let movementStatus = null;
      if (rawSt === "returned" || hasReturn) {
        movementStatus = "RETURNED";
      } else if (isOverdue || rawSt === "overdue") {
        movementStatus = "OVERDUE";
      } else if (isOut) {
        movementStatus = "OUTSIDE";
      } else if (rawSt === "approved" || rawSt === "gate_pass_issued") {
        movementStatus = "APPROVED";
      }

      if (!movementStatus) continue;
      if (statusFilter !== "all" && movementStatus.toLowerCase() !== statusFilter) {
        continue;
      }

      mapped.push([
        toStringCell(r.student_name),
        toStringCell(r.student_id),
        toStringCell(r.reg_no),
        toStringCell(r.department),
        toStringCell(r.year),
        toStringCell(r.room_number),
        toStringCell(r.gender),
        toStringCell(r.pass_number || r.id),
        toStringCell(r.outpass_type),
        toStringCell(r.destination),
        toStringCell(formatDateTimeIst(r.actual_exit_time)),
        toStringCell(formatDateTimeIst(r.actual_return_time)),
        toStringCell(formatDateTimeIst(r.expected_return_time)),
        toStringCell(movementStatus),
        toStringCell(r.gate_station || (r.gate_id === "MAIN" ? "Main Campus Gate" : r.gate_id) || "Main Campus Gate"),
        toStringCell(r.is_late ? `Late (${r.late_minutes || 0}m)` : "On Time"),
      ]);
    }

    if (mapped.length === 0) {
      return NextResponse.json({
        ok: true,
        empty: true,
        message: "No matching records found.",
        total: 0,
      });
    }

    const headerRow = [
      "Student Name",
      "Student ID",
      "Register Number",
      "Department",
      "Year",
      "Room Number",
      "Gender",
      "Gate Pass ID",
      "Outpass Type",
      "Destination",
      "OUT Date and Time",
      "IN Date and Time",
      "Expected Return",
      "Movement Status",
      "Checkpoint",
      "Late Status",
    ].map((h) => ({ value: h, fontWeight: "bold" }));

    const sheetObj = await writeXlsxFile([headerRow, ...mapped], {
      sheet: "Gate Movements",
    });
    const buffer = await sheetObj.toBuffer();

    const todayStr = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
    const filename = `DMI_Gate_Movement_Export_${todayStr}.xlsx`;

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "X-Export-Count": String(mapped.length),
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("[API GET /api/warden/gate-passes/export] Error:", err?.code, err?.message);
    return NextResponse.json(
      { ok: false, message: "Database query or Excel generation failed." },
      { status: 500 }
    );
  }
}
