import crypto from "crypto";
import fs from "fs";
import path from "path";
import {
  resolveStudentHostel,
  canWardenManageHostel,
  formatHostelLabel,
} from "@/lib/auth/wardenSession.js";

/**
 * Permanently delete a VACATED student and their personal records inside a single MySQL transaction,
 * while anonymizing institutional security/movement audit records.
 *
 * Accepts any mysql2 pool so it can be verified against an isolated test database.
 */
export async function permanentlyDeleteVacatedStudent(pool, { targetId, warden, wardenScope }) {
  const cleanTarget = String(targetId || "").trim();
  if (!cleanTarget) {
    return { ok: false, status: 400, code: "MISSING_ID", message: "Student ID is required." };
  }

  const conn = await pool.getConnection();
  const filesToDeleteAfterCommit = [];

  try {
    await conn.beginTransaction();

    // 1. Lock the target student & user row
    const [rows] = await conn.execute(
      `SELECT
         u.id AS user_id,
         u.role,
         u.avatar_url,
         s.id AS student_pk,
         s.student_id,
         s.department,
         s.year,
         s.gender,
         s.hostel_type,
         COALESCE(s.hostel_occupancy_status, 'ACTIVE') AS hostel_occupancy_status,
         s.vacated_at,
         s.photo_url
       FROM users u
       INNER JOIN students s ON (s.id = u.id OR s.student_id = u.id)
       WHERE (u.id = ? OR s.id = ? OR s.student_id = ?) AND u.role = 'student'
       LIMIT 1
       FOR UPDATE`,
      [cleanTarget, cleanTarget, cleanTarget]
    );

    if (!rows || rows.length === 0) {
      await conn.rollback();
      return { ok: false, status: 404, code: "NOT_FOUND", message: "Student record not found." };
    }

    const student = rows[0];

    // 2. Enforce VACATED status
    if (String(student.hostel_occupancy_status).toUpperCase() !== "VACATED") {
      await conn.rollback();
      return {
        ok: false,
        status: 409,
        code: "NOT_VACATED",
        message: "Only vacated students can be permanently deleted. Active hostel residents cannot be deleted.",
      };
    }

    // 3. Enforce Boys / Girls hostel isolation
    const studentHostel = resolveStudentHostel(student);
    if (!canWardenManageHostel(wardenScope, studentHostel)) {
      await conn.rollback();
      return {
        ok: false,
        status: 403,
        code: "FORBIDDEN",
        message: `Access denied: ${formatHostelLabel(wardenScope)} Warden cannot delete a ${formatHostelLabel(studentHostel)} student.`,
      };
    }

    const idVariants = Array.from(
      new Set([student.user_id, student.student_pk, student.student_id].filter(Boolean))
    );
    const idPlaceholders = idVariants.map(() => "?").join(",");

    // Collect local photo paths to unlink after commit
    for (const pUrl of [student.photo_url, student.avatar_url]) {
      if (pUrl && typeof pUrl === "string" && pUrl.startsWith("/uploads/profiles/")) {
        filesToDeleteAfterCommit.push(path.join(process.cwd(), "public", pUrl));
      }
    }

    // Collect complaint attachment file paths to unlink after commit
    const [cmpAtts] = await conn.execute(
      `SELECT hca.file_url
       FROM hostel_complaint_attachments hca
       INNER JOIN hostel_complaints hc ON hc.id = hca.complaint_id
       WHERE hc.student_id IN (${idPlaceholders})`,
      idVariants
    ).catch(() => [[]]);
    for (const att of cmpAtts || []) {
      if (att.file_url && typeof att.file_url === "string" && att.file_url.startsWith("/uploads/complaints/")) {
        filesToDeleteAfterCommit.push(path.join(process.cwd(), "public", att.file_url));
      }
    }

    // Collect student's outpass IDs
    const [passRows] = await conn.execute(
      `SELECT id FROM outpasses WHERE student_id IN (${idPlaceholders})`,
      idVariants
    );
    const passIds = (passRows || []).map((r) => r.id);

    // 4. Institutional Audit Protection:
    // Anonymize security_logs and gate_movement_summaries instead of destroying gate history.
    // outpass_approval_history contains no student PII (only reviewer ID/name/action) and is retained.
    const anonRef = `ANON-${crypto
      .createHash("sha256")
      .update(`${student.user_id}:${Date.now()}`)
      .digest("hex")
      .slice(0, 8)
      .toUpperCase()}`;

    await conn.execute(
      `UPDATE security_logs
       SET student_id = ?, notes = NULL, device_location = NULL
       WHERE student_id IN (${idPlaceholders})`,
      [anonRef, ...idVariants]
    );

    await conn.execute(
      `UPDATE gate_movement_summaries
       SET student_id = ?
       WHERE student_id IN (${idPlaceholders})`,
      [anonRef, ...idVariants]
    );

    // 5. Permanently delete student-owned dependent records (child -> parent)
    if (passIds.length > 0) {
      const passPh = passIds.map(() => "?").join(",");
      await conn.execute(`DELETE FROM gate_tokens WHERE pass_id IN (${passPh})`, passIds).catch(() => {});
      await conn.execute(`DELETE FROM pass_timeline WHERE pass_id IN (${passPh})`, passIds);
    }
    await conn.execute(`DELETE FROM gate_tokens WHERE student_id IN (${idPlaceholders})`, idVariants).catch(() => {});

    await conn.execute(
      `DELETE FROM notifications WHERE user_id IN (${idPlaceholders})${
        passIds.length > 0 ? ` OR pass_id IN (${passIds.map(() => "?").join(",")})` : ""
      }`,
      [...idVariants, ...passIds]
    );

    await conn.execute(`DELETE FROM push_subscriptions WHERE user_id IN (${idPlaceholders}) OR student_id IN (${idPlaceholders})`, [
      ...idVariants,
      ...idVariants,
    ]);
    await conn.execute(`DELETE FROM password_resets WHERE user_id IN (${idPlaceholders})`, idVariants);
    await conn.execute(`DELETE FROM student_photos WHERE student_id IN (${idPlaceholders}) OR user_id IN (${idPlaceholders})`, [
      ...idVariants,
      ...idVariants,
    ]);
    await conn.execute(`DELETE FROM letters WHERE student_id IN (${idPlaceholders})`, idVariants);
    await conn.execute(`DELETE FROM allocation_decisions WHERE student_id IN (${idPlaceholders})`, idVariants);
    await conn.execute(`DELETE FROM student_registration_approvals WHERE student_id IN (${idPlaceholders})`, idVariants);
    await conn.execute(`DELETE FROM complaints WHERE student_id IN (${idPlaceholders})`, idVariants);

    // hostel_complaint_attachments & hostel_complaint_history cascade from hostel_complaints
    await conn.execute(`DELETE FROM hostel_complaints WHERE student_id IN (${idPlaceholders})`, idVariants);
    await conn.execute(`DELETE FROM outpasses WHERE student_id IN (${idPlaceholders})`, idVariants);

    // Delete parent student & user records
    await conn.execute(`DELETE FROM students WHERE id IN (${idPlaceholders}) OR student_id IN (${idPlaceholders})`, [
      ...idVariants,
      ...idVariants,
    ]);
    await conn.execute(`DELETE FROM users WHERE id IN (${idPlaceholders}) AND role = 'student'`, idVariants);

    // 6. Record anonymized institutional audit log of the permanent deletion
    await conn.execute(
      `INSERT INTO audit_logs (user_id, user_name, user_role, action, entity_type, entity_id, details)
       VALUES (?, ?, 'warden', 'PERMANENT_DELETE_VACATED_STUDENT', 'student', ?, ?)`,
      [
        warden.id,
        warden.name || "Warden",
        anonRef,
        JSON.stringify({
          anonymizedRef: anonRef,
          hostel: studentHostel,
          department: student.department,
          year: student.year,
          vacatedAt: student.vacated_at,
          outpassesRemoved: passIds.length,
        }),
      ]
    );

    await conn.commit();

    // 7. Clean up local uploaded files after commit
    for (const filePath of filesToDeleteAfterCommit) {
      try {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      } catch {
        // Non-fatal file cleanup
      }
    }

    return {
      ok: true,
      status: 200,
      data: {
        deletedUserId: student.user_id,
        deletedStudentId: student.student_id || student.student_pk,
        anonymizedAuditRef: anonRef,
      },
      message: "Vacated student records permanently deleted.",
    };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}
