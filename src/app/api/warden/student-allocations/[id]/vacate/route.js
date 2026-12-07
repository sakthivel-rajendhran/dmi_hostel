import { NextResponse } from "next/server";
import { getPool } from "@/lib/db/mysql.js";
import {
  getAuthenticatedWarden,
  resolveStudentHostel,
  canWardenManageHostel,
  formatHostelLabel,
} from "@/lib/auth/wardenSession.js";

/**
 * POST /api/warden/student-allocations/[id]/vacate
 * Marks an active student as VACATED, records vacating timestamp and Warden ID,
 * and releases the allocated room inside a MySQL transaction.
 * Preserves all user, student, outpass, gate movement, and notification history.
 */
export async function POST(request, { params }) {
  try {
    const auth = await getAuthenticatedWarden(request);
    if (auth.error) return auth.error;

    const { id } = await params;
    const cleanId = id ? String(id).trim() : "";
    if (!cleanId) {
      return NextResponse.json(
        { ok: false, message: "Student ID is required." },
        { status: 400 }
      );
    }

    const pool = getPool();
    const conn = await pool.getConnection();

    let resultData = null;

    try {
      await conn.beginTransaction();

      // Lock student row to prevent duplicate concurrent vacate operations
      const [rows] = await conn.execute(
        `SELECT
          u.id AS user_id,
          u.role,
          s.id AS student_pk,
          s.student_id,
          s.reg_no,
          s.name,
          s.department,
          s.year,
          s.gender,
          s.hostel_type,
          s.floor,
          s.room_number,
          COALESCE(s.hostel_occupancy_status, 'ACTIVE') AS hostel_occupancy_status
         FROM users u
         INNER JOIN students s ON (s.id = u.id OR s.student_id = u.id)
         WHERE (u.id = ? OR s.student_id = ?) AND u.role = 'student'
         LIMIT 1
         FOR UPDATE`,
        [cleanId, cleanId]
      );

      if (!rows || rows.length === 0) {
        await conn.rollback();
        return NextResponse.json(
          { ok: false, message: "Student record not found." },
          { status: 404 }
        );
      }

      const student = rows[0];

      if (String(student.hostel_occupancy_status).toUpperCase() === "VACATED") {
        await conn.rollback();
        return NextResponse.json(
          { ok: false, message: "Student has already been vacated from the hostel." },
          { status: 409 }
        );
      }

      const studentHostel = resolveStudentHostel(student);
      if (!canWardenManageHostel(auth.wardenScope, studentHostel)) {
        await conn.rollback();
        return NextResponse.json(
          {
            ok: false,
            message: `Access denied: ${formatHostelLabel(auth.wardenScope)} Warden cannot vacate a ${formatHostelLabel(studentHostel)} student.`,
          },
          { status: 403 }
        );
      }

      const storedHostelType = studentHostel === "UNASSIGNED" ? null : studentHostel;

      await conn.execute(
        `UPDATE students
         SET
           hostel_occupancy_status = 'VACATED',
           hostel_type = COALESCE(hostel_type, ?),
           vacated_at = NOW(),
           vacated_by = ?,
           vacated_by_name = ?,
           previous_floor = floor,
           previous_room_number = room_number,
           floor = NULL,
           room_number = NULL,
           room_verified = 0,
           updated_at = NOW()
         WHERE id = ? OR student_id = ?`,
        [
          storedHostelType,
          auth.warden.id,
          auth.warden.name,
          student.user_id,
          student.student_id || student.user_id,
        ]
      );

      await conn.commit();

      resultData = {
        id: student.user_id,
        studentId: student.student_id || student.user_id,
        name: student.name,
        regNo: student.reg_no,
        department: student.department,
        year: student.year,
        hostelType: storedHostelType || studentHostel,
        hostelLabel: formatHostelLabel(storedHostelType || studentHostel),
        previousFloor: student.floor || null,
        previousRoomNumber: student.room_number || null,
        hostelOccupancyStatus: "VACATED",
        vacatedBy: auth.warden.id,
        vacatedByName: auth.warden.name,
        vacatedAt: new Date().toISOString(),
      };
    } catch (txErr) {
      await conn.rollback();
      throw txErr;
    } finally {
      conn.release();
    }

    return NextResponse.json({
      ok: true,
      message: `${resultData.name} (${resultData.studentId}) has been marked as vacated and their room has been released.`,
      data: resultData,
    });
  } catch (err) {
    console.error("POST /api/warden/student-allocations/[id]/vacate error:", {
      code: err?.code,
      message: err?.message,
    });
    return NextResponse.json(
      { ok: false, message: "Failed to vacate student." },
      { status: 500 }
    );
  }
}
