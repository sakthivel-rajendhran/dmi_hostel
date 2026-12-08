import { NextResponse } from "next/server";
import { query } from "@/lib/db/mysql.js";
import { normalizeHostelScope } from "@/lib/auth/wardenSession.js";

export const dynamic = "force-dynamic";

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
 * GET /api/gate/history
 * Returns actual gate movement logs from MySQL security_logs table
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

    const role = String(session.role).toLowerCase();
    const { searchParams } = new URL(request.url);
    let studentId = searchParams.get("studentId");
    const passId = searchParams.get("passId") || searchParams.get("pass_id");
    const gateId = searchParams.get("gateId");
    const action = searchParams.get("action");
    const parsedLimit = parseInt(searchParams.get("limit") || "50", 10);
    const limit = Math.min(Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : 50, 200);

    if (role === "student") {
      studentId = String(session.studentId || session.id).trim();
    }

    let sql = `
      SELECT sl.id, sl.pass_id, sl.student_id, sl.action, sl.gate_id, sl.timestamp,
             sl.verified_by, sl.is_late, sl.late_minutes, sl.notes, sl.scan_type,
             sl.verification_status, sl.created_at,
             s.name as student_name, s.reg_no, s.department, s.room_number,
             o.pass_number, o.destination, o.reason, o.status as pass_status,
             o.expected_return_time, o.actual_exit_time, o.actual_return_time
      FROM security_logs sl
      LEFT JOIN students s ON s.id = sl.student_id OR s.student_id = sl.student_id
      LEFT JOIN outpasses o ON o.id = sl.pass_id OR o.pass_number = sl.pass_id
      WHERE 1=1
    `;
    const params = [];

    if (role === "warden") {
      const wRows = await query(
        `SELECT assigned_hostel FROM users WHERE id = ? AND role = 'warden' LIMIT 1`,
        [String(session.id).trim()]
      );
      const scope = normalizeHostelScope(wRows?.[0]?.assigned_hostel);
      if (scope === "BOYS") {
        sql += ` AND (UPPER(COALESCE(s.hostel_type, '')) IN ('BOYS', 'BOYS_HOSTEL') OR (s.hostel_type IS NULL AND LOWER(COALESCE(s.gender, '')) IN ('male', 'm', 'boy', 'boys')))`;
      } else if (scope === "GIRLS") {
        sql += ` AND (UPPER(COALESCE(s.hostel_type, '')) IN ('GIRLS', 'GIRLS_HOSTEL') OR (s.hostel_type IS NULL AND LOWER(COALESCE(s.gender, '')) IN ('female', 'f', 'girl', 'girls')))`;
      }
    }

    if (studentId) {
      sql += ` AND (sl.student_id = ? OR s.id = ? OR s.student_id = ?)`;
      params.push(studentId, studentId, studentId);
    }

    if (passId) {
      sql += ` AND (sl.pass_id = ? OR o.id = ? OR o.pass_number = ?)`;
      params.push(passId, passId, passId);
    }

    if (gateId) {
      sql += ` AND sl.gate_id = ?`;
      params.push(gateId);
    }

    if (action) {
      sql += ` AND sl.action = ?`;
      params.push(action.toUpperCase());
    }

    sql += ` ORDER BY sl.timestamp DESC LIMIT ${limit}`;

    const logs = await query(sql, params);

    return NextResponse.json({
      ok: true,
      data: logs || [],
      count: logs?.length || 0,
    });
  } catch (err) {
    console.error("[API gate history] Error:", err);
    return NextResponse.json(
      { ok: false, message: "Failed to fetch gate history." },
      { status: 500 }
    );
  }
}
