import { NextResponse } from "next/server";
import { getPool } from "@/lib/db/mysql.js";
import { verifyGateToken, recordGateScanFailure } from "@/lib/server/gateTokenEngine.js";
import { sendPushToUser } from "@/lib/server/webPush.js";
import { getHostelPolicies } from "@/lib/server/hostelPolicy.js";
import { verifyServerSession } from "@/lib/auth/session.js";

export const dynamic = "force-dynamic";

/**
 * POST /api/gate/movement
 * Execute confirmed OUT or IN movement immediately with full database transactions & row-level locking.
 */
export async function POST(request) {
  let conn = null;

  try {
    const body = await request.json();
    const { passId, action, qrText, source = "student_camera" } = body;

    const normalizedAction = (action || "").toUpperCase();
    if (!["OUT", "IN"].includes(normalizedAction)) {
      return NextResponse.json(
        { ok: false, code: "INVALID_ACTION", message: "Movement action must be either 'OUT' or 'IN'." },
        { status: 400 }
      );
    }

    if (!passId) {
      return NextResponse.json(
        { ok: false, code: "MISSING_PASS_ID", message: "passId is required to record movement." },
        { status: 400 }
      );
    }

    if (!qrText) {
      return NextResponse.json(
        { ok: false, code: "MISSING_QR", message: "Gate QR token is required to authorize movement." },
        { status: 400 }
      );
    }

    // 1. Authenticate Student strictly from verified server-side Session Cookie
    const verification = await verifyServerSession(request);
    if (!verification.ok) {
      return NextResponse.json(
        { ok: false, code: verification.code || "UNAUTHENTICATED", message: "You must be authenticated as a student to submit gate movement." },
        { status: verification.status || 401 }
      );
    }
    const sessionUser = verification.session;
    if (String(sessionUser.role || "").toLowerCase() !== "student") {
      return NextResponse.json(
        { ok: false, code: "FORBIDDEN", message: "Forbidden: Only students can record gate movement." },
        { status: 403 }
      );
    }

    const authStudentId = String(sessionUser.studentId || sessionUser.id).trim();

    const { policies } = await getHostelPolicies();
    if (policies.qr_gate_verification_enabled === false || policies.out_in_movement_tracking_enabled === false) {
      return NextResponse.json(
        { ok: false, code: "POLICY_DISABLED", message: "Gate QR movement tracking is currently disabled by hostel policy." },
        { status: 403 }
      );
    }
    const debounceSeconds = Math.max(5, Math.min(120, Number(policies.duplicate_scan_debounce_seconds || 10)));

    // 2. Cryptographic Token Verification
    const expectedGate = (body.gateId || "MAIN").toUpperCase();
    const tokenCheck = await verifyGateToken(qrText, expectedGate, authStudentId);
    if (!tokenCheck.valid) {
      await recordGateScanFailure({
        studentId: authStudentId,
        gateId: expectedGate,
        code: tokenCheck.code,
        message: tokenCheck.message,
        source,
      });
      return NextResponse.json(
        { ok: false, code: tokenCheck.code, message: tokenCheck.message },
        { status: 400 }
      );
    }

    const gateId = tokenCheck.gateId || expectedGate;
    const gateName = "Main Campus Gate";

    // 3. Begin Database Transaction
    const pool = getPool();
    conn = await pool.getConnection();
    await conn.beginTransaction();

    // 4. Anti-duplicate scan debounce check
    const [recentScans] = await conn.execute(
      `SELECT id, action, timestamp
       FROM security_logs
       WHERE student_id = ? AND verification_status IN ('VERIFIED', 'LATE_RETURN')
         AND timestamp > DATE_SUB(NOW(), INTERVAL ? SECOND)
       LIMIT 1`,
      [authStudentId, debounceSeconds]
    );

    if (recentScans && recentScans.length > 0) {
      await conn.rollback();
      await recordGateScanFailure({
        studentId: authStudentId,
        gateId,
        code: "DUPLICATE_SUBMISSION",
        message: "Duplicate movement attempt within debounce window.",
        source,
      });
      return NextResponse.json(
        {
          ok: false,
          code: "DUPLICATE_SUBMISSION",
          message: `This movement has already been recorded. Please wait ${debounceSeconds} seconds before scanning again.`,
        },
        { status: 409 }
      );
    }

    // 5. Row-level Lock (FOR UPDATE)
    const [passRows] = await conn.execute(
      `SELECT *,
              TIMESTAMPDIFF(SECOND, NOW(), departure_time) AS seconds_to_exit,
              TIMESTAMPDIFF(SECOND, NOW(), expected_return_time) AS seconds_to_return
       FROM outpasses
       WHERE (id = ? OR pass_number = ?)
       FOR UPDATE`,
      [passId, passId]
    );

    if (!passRows || passRows.length === 0) {
      await conn.rollback();
      return NextResponse.json(
        { ok: false, code: "PASS_NOT_FOUND", message: "Specified outpass record does not exist." },
        { status: 404 }
      );
    }

    const pass = passRows[0];

    // Verify ownership: pass must belong to the authenticated student
    if (String(pass.student_id) !== authStudentId) {
      const [ownerRows] = await conn.execute(
        `SELECT id, student_id
         FROM students
         WHERE (id = ? OR student_id = ?)
           AND (id = ? OR student_id = ?)
         LIMIT 1`,
        [pass.student_id, pass.student_id, authStudentId, authStudentId]
      );

      if (!ownerRows || ownerRows.length === 0) {
        await conn.rollback();
        return NextResponse.json(
          { ok: false, code: "FORBIDDEN", message: "Unauthorized: You can only record gate movement for your own outpass." },
          { status: 403 }
        );
      }
    }

    const currentStatus = (pass.status || "").toLowerCase();
    const scanId = `SCAN-${Date.now()}-${Math.random().toString(36).substring(2, 7).toUpperCase()}`;
    const tokenRef = tokenCheck.nonce || "NONCE_VERIFIED";

    // 6. Execute Specific Movement
    const isHomePass =
      String(pass.type || pass.outpass_type || "").toLowerCase().includes("home") ||
      String(pass.workflow_type || "").toUpperCase() === "HOME";

    if (normalizedAction === "OUT") {
      const nowMs = Date.now();
      const depMs = pass.departure_time ? new Date(pass.departure_time).getTime() : null;
      const retMs = pass.expected_return_time ? new Date(pass.expected_return_time).getTime() : null;
      const secToExit = depMs !== null && Number.isFinite(depMs) ? Math.floor((depMs - nowMs) / 1000) : null;
      const secToReturn = retMs !== null && Number.isFinite(retMs) ? Math.floor((retMs - nowMs) / 1000) : null;

      if (["approved", "gate_pass_issued"].includes(currentStatus) && !pass.actual_exit_time) {
        if (isHomePass) {
          // Home Outpass: window is [departure_time, expected_return_time)
          if (retMs !== null && secToReturn <= 0) {
            await conn.execute(
              `UPDATE outpasses SET status = 'expired', overall_status = 'expired', updated_at = NOW() WHERE id = ?`,
              [pass.id]
            );
            await conn.commit();
            return NextResponse.json(
              {
                ok: false,
                code: "EXPIRED_NOT_USED",
                message: "Your Home Outpass has expired because exit was not recorded before the expected return time.",
              },
              { status: 409 }
            );
          }
          if (depMs !== null && secToExit > 0) {
            await conn.rollback();
            return NextResponse.json(
              {
                ok: false,
                code: "EXIT_WINDOW_NOT_OPEN",
                message: "Exit scanning is not open yet. Please scan at or after your scheduled Exit Time.",
              },
              { status: 403 }
            );
          }
        } else {
          // Local Outpass: valid only on its approved Asia/Kolkata calendar date from departure_time until expected_return_time
          const istFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" });
          const isDifferentIstDayPast =
            depMs !== null &&
            secToExit < 0 &&
            istFmt.format(new Date(depMs)) !== istFmt.format(new Date(nowMs));

          if ((retMs !== null && secToReturn <= 0) || isDifferentIstDayPast) {
            await conn.execute(
              `UPDATE outpasses SET status = 'expired', overall_status = 'expired', updated_at = NOW() WHERE id = ?`,
              [pass.id]
            );
            await conn.commit();
            return NextResponse.json(
              {
                ok: false,
                code: "EXPIRED_NOT_USED",
                message: "Your Local Outpass has expired because exit was not recorded within the approved day and return window.",
              },
              { status: 409 }
            );
          }
          if (depMs !== null && secToExit > 0) {
            await conn.rollback();
            return NextResponse.json(
              {
                ok: false,
                code: "EXIT_WINDOW_NOT_OPEN",
                message: "Exit scanning is not open yet. Please scan at or after your scheduled Exit Time.",
              },
              { status: 403 }
            );
          }
        }
      }

      if (!["approved", "gate_pass_issued"].includes(currentStatus)) {
        await conn.rollback();
        return NextResponse.json(
          {
            ok: false,
            code: "INVALID_STATE_FOR_EXIT",
            message:
              currentStatus === "out" || currentStatus === "overdue"
                ? "This movement has already been recorded. You are currently outside campus."
                : currentStatus === "returned"
                ? "This movement has already been recorded and the pass is closed."
                : "Your pass is not valid. Please contact your Warden.",
          },
          { status: 409 }
        );
      }

      if (pass.actual_exit_time) {
        await conn.rollback();
        return NextResponse.json(
          { ok: false, code: "ALREADY_EXITED", message: "This movement has already been recorded." },
          { status: 409 }
        );
      }

      await conn.execute(
        `UPDATE outpasses
         SET status = 'out', overall_status = 'out', actual_exit_time = NOW(), updated_at = NOW()
         WHERE id = ?`,
        [pass.id]
      );

      await conn.execute(
        `INSERT INTO security_logs (
          id, pass_id, student_id, action, gate_id, timestamp, verified_by, is_manual,
          is_late, late_minutes, notes, scan_type, verification_status, qr_token_reference, created_at
        ) VALUES (?, ?, ?, 'EXIT', ?, NOW(), ?, 0, 0, 0, 'Campus exit confirmed by student scan', 'EXIT', 'VERIFIED', ?, NOW())`,
        [scanId, pass.id, authStudentId, gateId, source, tokenRef]
      );

      await conn
        .execute(
          `INSERT INTO gate_movement_summaries (pass_id, pass_number, student_id, gate_id, gate_station, exit_at, movement_status)
           VALUES (?, ?, ?, ?, ?, NOW(), 'OUTSIDE CAMPUS')
           ON DUPLICATE KEY UPDATE
             exit_at = COALESCE(exit_at, NOW()),
             movement_status = IF(entry_at IS NOT NULL, 'RETURNED', 'OUTSIDE CAMPUS'),
             updated_at = NOW()`,
          [pass.id, pass.pass_number || pass.id, authStudentId, gateId, gateName]
        )
        .catch(() => {});

      await conn.execute(
        `INSERT INTO pass_timeline (pass_id, status, label, actor, note, timestamp)
         VALUES (?, 'out', 'Campus Exit Confirmed', 'Security Gate', ?, NOW())`,
        [pass.id, `Exited campus through ${gateName}`]
      );

      const notifId = `NOTIF-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
      await conn
        .execute(
          `INSERT INTO notifications (id, user_id, title, message, type, is_read, pass_id, created_at)
           VALUES (?, ?, 'Campus Exit Confirmed', ?, 'gate_exit', 0, ?, NOW())`,
          [notifId, authStudentId, `Your departure through ${gateName} has been recorded. Please return before curfew.`, pass.id]
        )
        .catch(() => {});

      await conn.commit();

      sendPushToUser(authStudentId, {
        title: "Campus Exit Confirmed",
        body: `Your departure through ${gateName} has been recorded. Please return before curfew.`,
        type: "gate_exit",
        passId: pass.id,
        url: `/student/passes/${pass.id}`,
      }).catch(() => {});

      return NextResponse.json({
        ok: true,
        data: {
          action: "OUT",
          passId: pass.id,
          passNumber: pass.pass_number,
          status: "out",
          actualExitTime: new Date().toISOString(),
          gate: { id: gateId, name: gateName },
          message: "EXIT completed successfully.",
        },
      });
    } else if (normalizedAction === "IN") {
      if (!["out", "overdue"].includes(currentStatus)) {
        await conn.rollback();
        return NextResponse.json(
          {
            ok: false,
            code: "INVALID_STATE_FOR_RETURN",
            message:
              currentStatus === "returned"
                ? "This movement has already been recorded."
                : "Your pass is not valid for campus return. Please contact your Warden.",
          },
          { status: 409 }
        );
      }

      if (pass.actual_return_time) {
        await conn.rollback();
        return NextResponse.json(
          { ok: false, code: "ALREADY_RETURNED", message: "This movement has already been recorded." },
          { status: 409 }
        );
      }

      const retMs = pass.expected_return_time ? new Date(pass.expected_return_time).getTime() : null;
      const secToReturn =
        retMs !== null && Number.isFinite(retMs)
          ? Math.floor((retMs - Date.now()) / 1000)
          : null;
      const isLate = secToReturn !== null ? secToReturn < 0 : false;
      const lateMinutes = isLate ? Math.max(1, Math.round(Math.abs(secToReturn) / 60)) : 0;

      await conn.execute(
        `UPDATE outpasses
         SET status = 'returned', overall_status = 'returned', actual_return_time = NOW(),
             is_late = ?, late_minutes = ?, updated_at = NOW()
         WHERE id = ?`,
        [isLate ? 1 : 0, lateMinutes, pass.id]
      );

      await conn.execute(
        `INSERT INTO security_logs (
          id, pass_id, student_id, action, gate_id, timestamp, verified_by, is_manual,
          is_late, late_minutes, notes, scan_type, verification_status, qr_token_reference, created_at
        ) VALUES (?, ?, ?, 'ENTRY', ?, NOW(), ?, 0, ?, ?, ?, 'ENTRY', ?, ?, NOW())`,
        [
          scanId,
          pass.id,
          authStudentId,
          gateId,
          source,
          isLate ? 1 : 0,
          lateMinutes,
          isLate ? `Late return recorded (${lateMinutes} minutes overdue)` : "Campus return confirmed by student scan",
          isLate ? "LATE_RETURN" : "VERIFIED",
          tokenRef,
        ]
      );

      await conn
        .execute(
          `INSERT INTO gate_movement_summaries (pass_id, pass_number, student_id, gate_id, gate_station, entry_at, is_late, late_minutes, movement_status)
           VALUES (?, ?, ?, ?, ?, NOW(), ?, ?, 'RETURNED')
           ON DUPLICATE KEY UPDATE
             entry_at = COALESCE(entry_at, NOW()),
             is_late = VALUES(is_late),
             late_minutes = VALUES(late_minutes),
             movement_status = 'RETURNED',
             updated_at = NOW()`,
          [pass.id, pass.pass_number || pass.id, authStudentId, gateId, gateName, isLate ? 1 : 0, lateMinutes]
        )
        .catch(() => {});

      await conn.execute(
        `INSERT INTO pass_timeline (pass_id, status, label, actor, note, timestamp)
         VALUES (?, 'returned', ?, 'Security Gate', ?, NOW())`,
        [
          pass.id,
          isLate ? `Returned Late (${lateMinutes}m)` : "Campus Return Confirmed",
          `Entered campus through ${gateName}`,
        ]
      );

      const notifId = `NOTIF-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
      await conn
        .execute(
          `INSERT INTO notifications (id, user_id, title, message, type, is_read, pass_id, created_at)
           VALUES (?, ?, ?, ?, 'gate_entry', 0, ?, NOW())`,
          [
            notifId,
            authStudentId,
            isLate ? `Late Return Recorded (${lateMinutes}m)` : "Campus Return Confirmed",
            isLate
              ? `Your return through ${gateName} was recorded ${lateMinutes} minutes after your expected return time.`
              : `Your return through ${gateName} has been recorded. Welcome back!`,
            pass.id,
          ]
        )
        .catch(() => {});

      await conn.commit();

      sendPushToUser(authStudentId, {
        title: isLate ? `Late Return Recorded (${lateMinutes}m)` : "Campus Return Confirmed",
        body: isLate
          ? `Your return through ${gateName} was recorded ${lateMinutes}m after expected return time.`
          : `Your return through ${gateName} has been recorded. Welcome back!`,
        type: "gate_entry",
        passId: pass.id,
        url: `/student/passes/${pass.id}`,
      }).catch(() => {});

      return NextResponse.json({
        ok: true,
        data: {
          action: "IN",
          passId: pass.id,
          passNumber: pass.pass_number,
          status: "returned",
          isLate,
          lateMinutes,
          actualReturnTime: new Date().toISOString(),
          gate: { id: gateId, name: gateName },
          message: "ENTRY completed successfully.",
        },
      });
    }
  } catch (error) {
    if (conn) {
      try {
        await conn.rollback();
      } catch {}
    }
    console.error("POST /api/gate/movement error:", error);
    return NextResponse.json(
      { ok: false, code: "INTERNAL_ERROR", message: "Database error recording movement." },
      { status: 500 }
    );
  } finally {
    if (conn) conn.release();
  }
}
