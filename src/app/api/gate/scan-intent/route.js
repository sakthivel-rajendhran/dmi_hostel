import { NextResponse } from "next/server";
import { query } from "@/lib/db/mysql.js";
import { verifyGateToken, recordGateScanFailure } from "@/lib/server/gateTokenEngine.js";
import { getHostelPolicies } from "@/lib/server/hostelPolicy.js";
import { verifyServerSession } from "@/lib/auth/session.js";
import { expireUnusedOutpasses } from "@/lib/server/outpassExpiry.js";

export const dynamic = "force-dynamic";

/**
 * POST /api/gate/scan-intent
 * Step 1 of Option B: Validate Gate QR + Authenticate Student + Retrieve Outpass & Permitted Action
 * DOES NOT modify the database.
 */
export async function POST(request) {
  try {
    const body = await request.json();
    const qrText = (body.qrText || body.token || "").trim();

    if (!qrText) {
      return NextResponse.json(
        { ok: false, code: "MISSING_QR", message: "QR code data is required." },
        { status: 400 }
      );
    }

    // 1. Authenticate student strictly from verified server-side session cookie
    const verification = await verifyServerSession(request);
    if (!verification.ok) {
      return NextResponse.json(
        { ok: false, code: verification.code || "UNAUTHENTICATED", message: "You must be logged in as a student to scan gate QR." },
        { status: verification.status || 401 }
      );
    }
    const sessionUser = verification.session;
    if (String(sessionUser.role || "").toLowerCase() !== "student") {
      return NextResponse.json(
        { ok: false, code: "FORBIDDEN", message: "Forbidden: Only students can execute gate QR scans." },
        { status: 403 }
      );
    }

    const studentId = String(sessionUser.studentId || sessionUser.id).trim();

    const { policies } = await getHostelPolicies();
    if (policies.qr_gate_verification_enabled === false) {
      return NextResponse.json(
        { ok: false, code: "POLICY_DISABLED", message: "QR Gate Verification is currently disabled by hostel policy." },
        { status: 403 }
      );
    }

    // 2. Cryptographic Gate Token Verification
    const expectedGate = (body.gateId || "MAIN").toUpperCase();
    const tokenCheck = await verifyGateToken(qrText, expectedGate, studentId);
    if (!tokenCheck.valid) {
      await recordGateScanFailure({
        studentId,
        gateId: expectedGate,
        code: tokenCheck.code,
        message: tokenCheck.message,
        source: "scan_intent",
      });
      return NextResponse.json(
        { ok: false, code: tokenCheck.code, message: tokenCheck.message },
        { status: 400 }
      );
    }

    // 3. Expire any unused passes past scheduled exit time, then query student outpasses
    await expireUnusedOutpasses();
    const passRows = await query(
      `SELECT o.*, s.name as student_full_name, s.reg_no, s.department as student_dept, s.room_number as student_room,
              TIMESTAMPDIFF(SECOND, NOW(), o.departure_time) AS seconds_to_exit,
              TIMESTAMPDIFF(SECOND, NOW(), o.expected_return_time) AS seconds_to_return
       FROM outpasses o
       LEFT JOIN students s ON s.id = o.student_id OR s.student_id = o.student_id
       WHERE o.student_id = ? OR o.student_id = (SELECT id FROM users WHERE id = ? LIMIT 1)
       ORDER BY o.created_at DESC`,
      [studentId, studentId]
    );

    if (!passRows || passRows.length === 0) {
      return NextResponse.json(
        {
          ok: false,
          code: "NO_ACTIVE_PASS",
          message: "No outpass record found for your account. Please submit an application.",
        },
        { status: 404 }
      );
    }

    // Find the relevant actionable pass
    // Eligible active statuses: 'gate_pass_issued', 'approved', 'out', 'overdue'
    let targetPass = passRows.find((r) => {
      const st = (r.status || "").toLowerCase();
      return ["out", "overdue", "approved", "gate_pass_issued"].includes(st);
    });

    if (!targetPass) {
      // Check for informative feedback
      const pendingPass = passRows.find((r) => ["pending", "recommended"].includes((r.status || "").toLowerCase()));
      if (pendingPass) {
        const isRec = (pendingPass.status || "").toLowerCase() === "recommended";
        return NextResponse.json(
          {
            ok: false,
            code: "PENDING_APPROVAL",
            message: isRec
              ? "Your Home Outpass has been recommended by staff and is awaiting Chief Warden final approval."
              : "Your outpass is awaiting approval. Gate scanning is locked until approved.",
          },
          { status: 403 }
        );
      }

      const rejectedPass = passRows.find((r) => (r.status || "").toLowerCase() === "rejected");
      if (rejectedPass) {
        return NextResponse.json(
          {
            ok: false,
            code: "REJECTED_PASS",
            message: `Your outpass application was rejected: "${rejectedPass.warden_reason || 'Declined by hostel authority.'}".`,
          },
          { status: 403 }
        );
      }

      const returnedPass = passRows.find((r) => (r.status || "").toLowerCase() === "returned");
      if (returnedPass) {
        return NextResponse.json(
          {
            ok: false,
            code: "ALREADY_COMPLETED",
            message: "Your previous outpass has already been used for both exit and return and is now completed.",
          },
          { status: 400 }
        );
      }

      const expiredPass = passRows.find((r) => (r.status || "").toLowerCase() === "expired");
      if (expiredPass) {
        return NextResponse.json(
          {
            ok: false,
            code: "EXPIRED_NOT_USED",
            message: "Your outpass has expired because exit was not recorded before the scheduled exit time.",
          },
          { status: 403 }
        );
      }

      return NextResponse.json(
        {
          ok: false,
          code: "NO_ACTIONABLE_PASS",
          message: "No approved active outpass eligible for campus movement.",
        },
        { status: 404 }
      );
    }

    const currentStatus = (targetPass.status || "").toLowerCase();
    const expectedReturnTime = targetPass.expected_return_time ? new Date(targetPass.expected_return_time).getTime() : 0;
    const nowTime = Date.now();
    const isOverdue = expectedReturnTime > 0 && nowTime > expectedReturnTime;
    const overdueMinutes = isOverdue ? Math.round((nowTime - expectedReturnTime) / 60000) : 0;

    let permittedAction = null;
    let outEnabled = false;
    let inEnabled = false;

    // Movement evaluation:
    const isHomePass =
      String(targetPass.type || targetPass.outpass_type || "").toLowerCase().includes("home") ||
      String(targetPass.workflow_type || "").toUpperCase() === "HOME";
    const depMsVal = targetPass.departure_time ? new Date(targetPass.departure_time).getTime() : null;
    const retMsVal = targetPass.expected_return_time ? new Date(targetPass.expected_return_time).getTime() : null;
    const secToExit = depMsVal !== null && Number.isFinite(depMsVal) ? Math.floor((depMsVal - nowTime) / 1000) : null;
    const secToReturn = retMsVal !== null && Number.isFinite(retMsVal) ? Math.floor((retMsVal - nowTime) / 1000) : null;

    if (currentStatus === "approved" || currentStatus === "gate_pass_issued") {
      const istFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" });
      const depMs = secToExit !== null ? nowTime + secToExit * 1000 : (targetPass.departure_time ? new Date(targetPass.departure_time).getTime() : null);
      const isDifferentIstDayPast =
        !isHomePass &&
        depMs !== null &&
        (secToExit !== null ? secToExit < 0 : depMs < nowTime) &&
        istFmt.format(new Date(depMs)) !== istFmt.format(new Date(nowTime));

      if ((secToReturn !== null && secToReturn <= 0) || isDifferentIstDayPast) {
        return NextResponse.json(
          {
            ok: false,
            code: "EXPIRED_NOT_USED",
            message: isHomePass
              ? "Your Home Outpass has expired because exit was not recorded before the expected return time."
              : "Your Local Outpass has expired because exit was not recorded within the approved day and return window.",
          },
          { status: 403 }
        );
      }
      if (secToExit !== null && secToExit > 0) {
        const isDifferentFutureDay = depMs !== null && istFmt.format(new Date(depMs)) !== istFmt.format(new Date(nowTime));
        const availStr = depMs !== null
          ? new Intl.DateTimeFormat("en-IN", {
              timeZone: "Asia/Kolkata",
              ...(isDifferentFutureDay ? { day: "numeric", month: "short" } : {}),
              hour: "numeric",
              minute: "2-digit",
              hour12: true,
            }).format(new Date(depMs))
          : "scheduled Exit Time";
        return NextResponse.json(
          {
            ok: false,
            code: "EXIT_WINDOW_NOT_OPEN",
            message: `Exit scanning available from ${availStr}.`,
          },
          { status: 403 }
        );
      }
      // First Scan: Pass approved, within exit window
      permittedAction = "OUT";
      outEnabled = true;
      inEnabled = false;
    } else if (currentStatus === "out" || currentStatus === "overdue") {
      // Second Scan: Pass exited, returning to campus
      // CRITICAL: Overdue status NEVER blocks return!
      permittedAction = "IN";
      outEnabled = false;
      inEnabled = true;
    } else if (currentStatus === "returned") {
      permittedAction = "COMPLETED";
      outEnabled = false;
      inEnabled = false;
    }

    return NextResponse.json({
      ok: true,
      data: {
        token: qrText,
        gate: {
          id: tokenCheck.gateId || "MAIN",
          name: "Main Campus Gate",
        },
        pass: {
          id: targetPass.id,
          passNumber: targetPass.pass_number,
          studentId: targetPass.student_id,
          studentName: targetPass.student_name || targetPass.student_full_name,
          department: targetPass.department || targetPass.student_dept,
          roomNumber: targetPass.room_number || targetPass.student_room,
          destination: targetPass.destination,
          reason: targetPass.reason,
          status: targetPass.status,
          departureTime: targetPass.departure_time,
          expectedReturnTime: targetPass.expected_return_time,
          actualExitTime: targetPass.actual_exit_time,
          actualReturnTime: targetPass.actual_return_time,
        },
        permittedAction,
        actions: {
          out: {
            enabled: outEnabled,
            label: "OUT - Leaving Campus",
          },
          in: {
            enabled: inEnabled,
            label: "IN - Returning to Campus",
          },
        },
        isOverdue,
        overdueMinutes,
        message:
          permittedAction === "OUT"
            ? "Approved outpass verified! Please confirm your campus exit."
            : permittedAction === "IN"
            ? isOverdue
              ? `Check-in available. Note: Return is overdue by ${overdueMinutes} minutes. Return is allowed.`
              : "Check-in available! Please confirm your campus return."
            : "Pass already completed.",
      },
    });
  } catch (err) {
    console.error("[API scan-intent] Error:", err);
    return NextResponse.json(
      { ok: false, message: err.message || "Failed to process scan intent." },
      { status: 500 }
    );
  }
}
