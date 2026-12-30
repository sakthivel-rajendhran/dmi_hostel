import { after, NextResponse } from "next/server";
import crypto from "crypto";
import { query, withTransaction } from "@/lib/db/mysql.js";
import { resolveHomeOutpassReviewers } from "@/lib/services/reviewerAssignmentService.js";
import { calculateProfileCompletion } from "@/lib/utils/profileCompletion.js";
import {
  getIstDayUtcRange,
  insertNotificationIdempotent,
  getWardenRecipientsForStudent,
  recordApprovalHistory,
  ensureOutpassNumberSequenceTable,
  allocateNextOutpassNumber,
} from "@/lib/server/outpassHelpers.js";
import { getHostelPolicies } from "@/lib/server/hostelPolicy.js";
import { resolveStudentHostel } from "@/lib/auth/wardenSession.js";
import {
  findActiveHolidayConfigForPass,
  ensureHolidayOutpassTables,
} from "@/lib/server/holidayOutpass.js";
import { sendPushToUser } from "@/lib/server/webPush.js";
import { verifyServerSession } from "@/lib/auth/session.js";

export async function POST(request) {
  try {
    const verification = await verifyServerSession(request);
    if (!verification.ok) {
      return NextResponse.json(
        { ok: false, code: verification.code || "UNAUTHENTICATED", message: verification.message || "Authentication required." },
        { status: verification.status || 401 }
      );
    }
    const sessionUser = verification.session;

    const body = await request.json();

    const sessionRole = String(sessionUser.role || "").toLowerCase();
    const authStudentId = sessionUser.studentId || sessionUser.id;
    const stuId = sessionRole === "student" ? authStudentId : (body.studentId || body.student_id);
    if (!stuId) {
      return NextResponse.json(
        { ok: false, message: "student_id is required." },
        { status: 400 }
      );
    }

    if (sessionRole === "student" && body.studentId && String(body.studentId) !== String(authStudentId)) {
      return NextResponse.json(
        { ok: false, code: "FORBIDDEN", message: "Unauthorized: You cannot submit an outpass for another student." },
        { status: 403 }
      );
    }
    if (!["student", "warden", "admin"].includes(sessionRole)) {
      return NextResponse.json(
        { ok: false, code: "FORBIDDEN", message: "Unauthorized role for outpass application." },
        { status: 403 }
      );
    }

    if (!body.destination || !String(body.destination).trim()) {
      return NextResponse.json(
        { ok: false, code: "MISSING_DESTINATION", message: "Destination is required." },
        { status: 400 }
      );
    }

    const passType = (body.type || body.outpass_type || "").toLowerCase().includes("home") ? "Home Pass" : "Local Pass";

    // Validate exit and return date/time
    const rawDep = body.departureTime || body.departure_time || body.fromTime;
    const rawRet = body.expectedReturnTime || body.expected_return_time || body.toTime;
    if (!rawDep || !rawRet) {
      return NextResponse.json(
        { ok: false, code: "MISSING_DATES", message: "Departure time and expected return time are required." },
        { status: 400 }
      );
    }

    const depTime = new Date(rawDep);
    const retTime = new Date(rawRet);
    if (isNaN(depTime.getTime()) || isNaN(retTime.getTime())) {
      return NextResponse.json(
        { ok: false, code: "INVALID_DATES", message: "Invalid departure or return date/time format." },
        { status: 400 }
      );
    }

    if (retTime.getTime() <= depTime.getTime()) {
      return NextResponse.json(
        { ok: false, code: "INVALID_INTERVAL", message: "Expected return time must be strictly later than departure time." },
        { status: 400 }
      );
    }

    if (passType === "Local Pass") {
      // Local pass must be on the same calendar day in Asia/Kolkata
      const depDateStr = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(depTime);
      const retDateStr = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(retTime);
      if (depDateStr !== retDateStr) {
        return NextResponse.json(
          { ok: false, code: "LOCAL_SAME_DAY", message: "Local Outpass departure and return must occur on the same calendar day." },
          { status: 400 }
        );
      }

      // Local pass return time must be <= 09:00 PM curfew in Asia/Kolkata
      const retHoursIST = parseInt(
        new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Kolkata", hour: "numeric", hour12: false }).format(retTime),
        10
      );
      const retMinutesIST = parseInt(
        new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Kolkata", minute: "numeric" }).format(retTime),
        10
      );
      if (retHoursIST > 21 || (retHoursIST === 21 && retMinutesIST > 0)) {
        return NextResponse.json(
          { ok: false, code: "CURFEW_EXCEEDED", message: "Local Outpass curfew exceeded: Expected return time cannot be later than 09:00 PM." },
          { status: 400 }
        );
      }
    }

    // Single consolidated query: verify student account status & fetch full profile (avoids 2 sequential TiDB round-trips)
    let studentProfileRows = await query(
      `SELECT s.*, u.email,
              COALESCE(u.account_status, s.account_status, 'PENDING_WARDEN') AS user_account_status,
              u.status AS user_status
       FROM students s
       LEFT JOIN users u ON u.id = s.id
       WHERE s.id = ?
       LIMIT 1`,
      [stuId]
    );
    if (!studentProfileRows || studentProfileRows.length === 0) {
      studentProfileRows = await query(
        `SELECT s.*, u.email,
                COALESCE(u.account_status, s.account_status, 'PENDING_WARDEN') AS user_account_status,
                u.status AS user_status
         FROM students s
         LEFT JOIN users u ON u.id = s.id OR u.id = s.student_id
         WHERE s.student_id = ?
         LIMIT 1`,
        [stuId]
      );
    }

    if (!studentProfileRows || studentProfileRows.length === 0) {
      return NextResponse.json(
        { ok: false, code: "STUDENT_NOT_FOUND", message: "Student profile record not found." },
        { status: 404 }
      );
    }

    const studentInfo = studentProfileRows[0];
    const acc = String(studentInfo.user_account_status || "").toUpperCase();
    if (acc === "PENDING_WARDEN" || acc === "PENDING") {
      return NextResponse.json(
        { ok: false, code: "PENDING_APPROVAL", message: "Account is awaiting Warden approval. Outpasses cannot be applied." },
        { status: 403 }
      );
    }
    if (acc === "REJECTED") {
      return NextResponse.json(
        { ok: false, code: "ACCOUNT_REJECTED", message: "Account has been rejected. Outpasses cannot be applied." },
        { status: 403 }
      );
    }
    if (studentInfo.user_status === "Disabled" || studentInfo.user_status === "disabled") {
      return NextResponse.json(
        { ok: false, code: "ACCOUNT_DISABLED", message: "Account is disabled." },
        { status: 403 }
      );
    }

    if (String(studentInfo.hostel_occupancy_status || "ACTIVE").toUpperCase() === "VACATED") {
      return NextResponse.json(
        {
          ok: false,
          code: "HOSTEL_VACATED",
          message: "You have been marked as vacated from the hostel and cannot submit new gate pass applications.",
        },
        { status: 403 }
      );
    }
    const profileStats = calculateProfileCompletion(studentInfo);
    if (!profileStats.meets80Threshold) {
      return NextResponse.json(
        {
          ok: false,
          code: "PROFILE_INCOMPLETE_80",
          message: "Complete at least 80% of your profile to apply for a Gate Pass.",
          percentage: profileStats.percentage,
          threshold: 80,
          missingFields: profileStats.missingFields,
        },
        { status: 403 }
      );
    }

    const canonicalStudentId = studentInfo.id || stuId;

    // Idempotency / duplicate check & Local Outpass daily limit check in parallel
    const idempotencyKey = body.idempotencyKey || body.requestId || body.clientSubmissionId || null;

    const dupPromise = idempotencyKey
      ? query(
          `SELECT id, pass_number, status, overall_status, departure_time, expected_return_time, destination, type
           FROM outpasses
           WHERE student_id = ?
             AND idempotency_key = ?
           LIMIT 1`,
          [canonicalStudentId, idempotencyKey]
        )
      : query(
          `SELECT id, pass_number, status, overall_status, departure_time, expected_return_time, destination, type
           FROM outpasses
           WHERE student_id = ?
             AND type = ?
             AND destination = ?
             AND departure_time = ?
             AND expected_return_time = ?
             AND created_at >= NOW() - INTERVAL 5 SECOND
           LIMIT 1`,
          [canonicalStudentId, passType, body.destination, depTime, retTime]
        );

    const localLimitPromise =
      passType === "Local Pass"
        ? (async () => {
            const { policies } = await getHostelPolicies();
            const dailyLimit = Math.max(1, Number(policies.local_outpass_daily_limit || 1));
            const { startUtc, endUtc, istDateStr } = getIstDayUtcRange(depTime);
            const rows = await query(
              `SELECT id, pass_number, status
               FROM outpasses
               WHERE student_id = ?
                 AND type = 'Local Pass'
                 AND status != 'cancelled'
                 AND departure_time >= ?
                 AND departure_time < ?`,
              [canonicalStudentId, startUtc, endUtc]
            );
            return { dailyLimit, istDateStr, rows };
          })()
        : Promise.resolve(null);

    const [dupRows, localLimitResult] = await Promise.all([dupPromise, localLimitPromise]);

    if (dupRows && dupRows.length > 0) {
      const existing = dupRows[0];
      return NextResponse.json({
        ok: true,
        data: {
          ...existing,
          studentId: canonicalStudentId,
          student_id: canonicalStudentId,
          passNumber: existing.pass_number,
          outpass_type: existing.type,
          departureTime: existing.departure_time,
          expectedReturnTime: existing.expected_return_time,
          overallStatus: existing.overall_status,
        },
        isRetry: true,
        message: `${passType} application already submitted.`,
      });
    }

    if (localLimitResult && localLimitResult.rows && localLimitResult.rows.length >= localLimitResult.dailyLimit) {
      return NextResponse.json(
        {
          ok: false,
          code: "LOCAL_DAILY_LIMIT",
          message: `You can submit at most ${localLimitResult.dailyLimit} Local Outpass application${localLimitResult.dailyLimit === 1 ? "" : "s"} per calendar day (${localLimitResult.istDateStr}).`,
        },
        { status: 409 }
      );
    }

    const passId = `OP-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    // Outpass Number (P + YY + sequence) is generated only upon final approval.
    const passNumber = null;

    const isHome = passType === "Home Pass";
    const studentName = studentInfo.name || body.studentName || "Student";
    const department = studentInfo.department || body.department || "CSE";
    const year = studentInfo.year || body.year || 1;
    const roomNumber = studentInfo.room_number || body.roomNo || body.roomNumber || null;
    const floor = studentInfo.floor || body.floor || null;
    const studentContact = body.studentPhone || studentInfo.phone || null;
    const guardianContact = body.guardianPhone || studentInfo.guardian_phone || null;

    const workflowType = isHome ? "HOME" : "LOCAL";

    // Holiday Outpass Auto-Approval & Reviewer Resolution in parallel for Home Pass
    const studentHostelScope = resolveStudentHostel(studentInfo);
    const [activeHolidayConfig, reviewers] = isHome
      ? await Promise.all([
          findActiveHolidayConfigForPass({
            hostelScope: studentHostelScope,
            departureTime: depTime,
            submissionTime: new Date(),
          }),
          resolveHomeOutpassReviewers({ year, department }),
        ])
      : [null, null];

    if (isHome && activeHolidayConfig) {
      await Promise.all([
        ensureOutpassNumberSequenceTable(),
        ensureHolidayOutpassTables(),
      ]);

      const holidayRemark = `HOLIDAY_AUTO_APPROVAL: ${activeHolidayConfig.holiday_name} (${activeHolidayConfig.start_date} to ${activeHolidayConfig.end_date})`;
      const actingWardenName = activeHolidayConfig.activated_by_name || activeHolidayConfig.activated_by || "Hostel Warden";
      const qrToken = `DMI-QR-${passId}-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;

      const txResult = await withTransaction(async (conn) => {
        if (idempotencyKey) {
          const [dupRows] = await conn.execute(
            `SELECT id, pass_number, status, overall_status, departure_time, expected_return_time, destination, type
             FROM outpasses
             WHERE student_id = ? AND idempotency_key = ?
             LIMIT 1`,
            [stuId, idempotencyKey]
          );
          if (dupRows?.length) {
            return { duplicate: true, row: dupRows[0] };
          }
        }

        const allocatedPassNumber = await allocateNextOutpassNumber(conn);

        await conn.execute(
          `INSERT INTO outpasses (
             id, pass_number, student_id, type, destination, reason,
             departure_time, expected_return_time, status, emergency, guardian_consent, guardian_phone,
             student_name, department, year, room_number, floor,
             outpass_type, workflow_type, overall_status,
             staff_approval_status, hod_approval_status, warden_approval_status,
             warden_approved_by, warden_approved_at, warden_remarks, warden_reason,
             qr_token, qr_generated_at, approval_type, holiday_config_id,
             student_contact, guardian_contact, idempotency_key
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'approved', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'HOME', 'APPROVED', 'NOT_REQUIRED', 'NOT_REQUIRED', 'APPROVED', ?, NOW(), ?, ?, ?, NOW(), 'HOLIDAY_AUTO_APPROVAL', ?, ?, ?, ?)`,
          [
            passId,
            allocatedPassNumber,
            stuId,
            passType,
            body.destination,
            body.reason || "Holiday Home Outpass",
            depTime,
            retTime,
            Boolean(body.emergency),
            Boolean(body.guardianConsent !== false),
            guardianContact,
            studentName,
            department,
            year,
            roomNumber,
            floor,
            passType,
            actingWardenName,
            holidayRemark,
            holidayRemark,
            qrToken,
            activeHolidayConfig.id,
            studentContact,
            guardianContact,
            idempotencyKey,
          ]
        );

        const logId = `HLOG-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
        await conn.execute(
          `INSERT INTO holiday_outpass_logs (
             id, holiday_config_id, holiday_name, outpass_id, pass_number,
             student_id, student_name, department, room_number, hostel_scope,
             destination, departure_time, expected_return_time,
             approval_type, acting_warden_id, acting_warden_name
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'HOLIDAY_AUTO_APPROVAL', ?, ?)`,
          [
            logId,
            activeHolidayConfig.id,
            activeHolidayConfig.holiday_name,
            passId,
            allocatedPassNumber,
            stuId,
            studentName,
            department,
            roomNumber,
            studentHostelScope,
            body.destination,
            depTime,
            retTime,
            activeHolidayConfig.activated_by,
            actingWardenName,
          ]
        );

        await conn.execute(
          `INSERT INTO pass_timeline (pass_id, status, label, actor, note, timestamp)
           VALUES (?, 'approved', ?, ?, ?, NOW())`,
          [
            passId,
            `Holiday Auto-Approval & Gate Pass Issued (${activeHolidayConfig.holiday_name})`,
            actingWardenName,
            holidayRemark,
          ]
        );

        const histId = `HIST-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
        await conn.execute(
          `INSERT INTO outpass_approval_history (
             id, outpass_id, actor_user_id, actor_name, actor_role,
             action, previous_status, new_status, remarks
           ) VALUES (?, ?, ?, ?, 'warden', 'HOLIDAY_AUTO_APPROVAL', 'NEW', 'APPROVED', ?)`,
          [histId, passId, activeHolidayConfig.activated_by, actingWardenName, holidayRemark]
        ).catch(() => {});

        return { duplicate: false, passNumber: allocatedPassNumber };
      });

      if (txResult.duplicate) {
        return NextResponse.json({
          ok: true,
          data: txResult.row,
          isRetry: true,
          message: "Home Pass application already submitted.",
        });
      }

      await insertNotificationIdempotent({
        userId: stuId,
        title: `Holiday Home Pass Approved (${txResult.passNumber})`,
        message: `Your Home Pass to ${body.destination} was automatically approved under ${activeHolidayConfig.holiday_name}. Gate Pass ${txResult.passNumber} is ready.`,
        type: "pass_approved",
        passId,
        eventKey: `HOLIDAY_APPROVE:${passId}:STUDENT`,
      });
      after(async () => {
        await sendPushToUser(stuId, {
          title: `Holiday Home Pass Approved (${txResult.passNumber})`,
          body: `Your Home Pass to ${body.destination} was automatically approved. Gate Pass ${txResult.passNumber} is ready.`,
          type: "pass_approved",
          passId,
          url: `/student/passes/${passId}`,
          eventKey: `HOLIDAY_APPROVE:${passId}:STUDENT`,
        }).catch(() => {});
      });

      return NextResponse.json({
        ok: true,
        holidayAutoApproved: true,
        data: {
          id: passId,
          pass_number: txResult.passNumber,
          student_id: stuId,
          student_name: studentName,
          department,
          year,
          room_number: roomNumber || "—",
          outpass_type: passType,
          destination: body.destination,
          departure_time: depTime,
          expected_return_time: retTime,
          overall_status: "APPROVED",
          approval_type: "HOLIDAY_AUTO_APPROVAL",
        },
        message: `Home Pass automatically approved under Holiday Mode (${activeHolidayConfig.holiday_name}). Gate Pass ${txResult.passNumber} issued!`,
      });
    }

    let overallStatus = "PENDING_WARDEN";
    let staffApprovalStatus = "NOT_REQUIRED";
    let hodApprovalStatus = "NOT_REQUIRED";
    let assignedStaffUserId = null;
    let assignedHodUserId = null;
    let assignedAt = null;

    if (isHome && reviewers) {
      assignedStaffUserId = reviewers.staffUserId;
      assignedHodUserId = reviewers.hodUserId;
      assignedAt = new Date();
      staffApprovalStatus = "PENDING";
      hodApprovalStatus = "PENDING";
      overallStatus = "PENDING_STAFF";
    }

    const wardenApprovalStatus = "PENDING";

    // Authoritative MySQL persistence
    await query(
      `INSERT INTO outpasses (
         id, pass_number, student_id, type, destination, reason,
         departure_time, expected_return_time, status, emergency, guardian_consent, guardian_phone,
         student_name, department, year, room_number, floor,
         outpass_type, workflow_type, overall_status, staff_approval_status, hod_approval_status, warden_approval_status,
         assigned_staff_user_id, assigned_hod_user_id, assigned_at,
         student_contact, guardian_contact, idempotency_key
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE updated_at = CURRENT_TIMESTAMP`,
      [
        passId,
        passNumber,
        stuId,
        passType,
        body.destination,
        body.reason || "General outpass",
        depTime,
        retTime,
        "pending",
        Boolean(body.emergency),
        Boolean(body.guardianConsent !== false),
        guardianContact,
        studentName,
        department,
        year,
        roomNumber,
        floor,
        passType,
        workflowType,
        overallStatus,
        staffApprovalStatus,
        hodApprovalStatus,
        wardenApprovalStatus,
        assignedStaffUserId,
        assignedHodUserId,
        assignedAt,
        studentContact,
        guardianContact,
        idempotencyKey,
      ]
    );

    // Record in MySQL pass_timeline & outpass_approval_history in parallel
    const isEmergencyPass = Boolean(body.emergency);
    await Promise.all([
      query(
        `INSERT INTO pass_timeline (pass_id, status, label, actor, note, timestamp)
         VALUES (?, 'submitted', ?, ?, ?, NOW())`,
        [
          passId,
          isEmergencyPass ? "Emergency Medical Pass Submitted" : "Outpass Request Submitted",
          studentInfo.name || "Student",
          isEmergencyPass
            ? `URGENT MEDICAL: ${body.reason || "Medical Appointment / Hospital Emergency"}`
            : (body.reason || "Standard student request"),
        ]
      ).catch(() => {}),
      recordApprovalHistory({
        outpassId: passId,
        actorUserId: stuId,
        actorName: studentName,
        actorRole: "student",
        action: "SUBMITTED",
        previousStatus: null,
        newStatus: overallStatus,
        remarks: body.reason || "Outpass application submitted",
      }),
    ]);

    // Run non-blocking in-app & push notifications after response is sent
    after(async () => {
      try {
        await insertNotificationIdempotent({
          userId: stuId,
          title: isEmergencyPass ? "Urgent Emergency Pass Submitted" : `${passType} Submitted`,
          message: isEmergencyPass
            ? `Your emergency medical pass to ${body.destination} has been submitted with high priority for urgent Warden review.`
            : isHome
            ? `Your Home Pass to ${body.destination} has been submitted and routed to your Staff Advisor, HOD, and Hostel Warden.`
            : `Your ${passType} to ${body.destination} has been submitted and is awaiting Warden approval.`,
          type: isEmergencyPass ? "emergency_pass" : "pass_submitted",
          passId,
          eventKey: `SUBMIT:${passId}:STUDENT`,
        });

        const pushTasks = [];

        if (isHome && assignedStaffUserId) {
          await insertNotificationIdempotent({
            userId: assignedStaffUserId,
            title: `New Home Outpass: ${studentName}`,
            message: `Resident ${studentName} (${department} - Year ${year}) has submitted a Home Outpass to ${body.destination} awaiting your recommendation.`,
            type: "pass_submitted",
            passId,
            eventKey: `SUBMIT:${passId}:STAFF`,
          });
          pushTasks.push(
            sendPushToUser(assignedStaffUserId, {
              title: `New Home Outpass: ${studentName}`,
              body: `${department} Year ${year} · To ${body.destination}`,
              type: "pass_submitted",
              passId,
              url: "/staff/requests",
              eventKey: `SUBMIT:${passId}:STAFF`,
            }).catch(() => {})
          );
        }

        if (isHome && assignedHodUserId) {
          await insertNotificationIdempotent({
            userId: assignedHodUserId,
            title: `New Home Outpass: ${studentName}`,
            message: `Resident ${studentName} (${department} - Year ${year}) has submitted a Home Outpass to ${body.destination}.`,
            type: "pass_submitted",
            passId,
            eventKey: `SUBMIT:${passId}:HOD`,
          });
          pushTasks.push(
            sendPushToUser(assignedHodUserId, {
              title: `New Home Outpass: ${studentName}`,
              body: `${department} Year ${year} · To ${body.destination}`,
              type: "pass_submitted",
              passId,
              url: "/hod/requests",
              eventKey: `SUBMIT:${passId}:HOD`,
            }).catch(() => {})
          );
        }

        const wardenIds = await getWardenRecipientsForStudent(studentInfo);
        await Promise.all(
          wardenIds.map(async (wId) => {
            await insertNotificationIdempotent({
              userId: wId,
              title: isEmergencyPass
                ? `URGENT: Emergency Medical Pass - ${studentName}`
                : `New ${passType}: ${studentName}`,
              message: isEmergencyPass
                ? `Urgent Medical / Hospital pass requested by ${studentName} to ${body.destination}. Requires immediate clearance.`
                : `${studentName} (${department} - Year ${year}) submitted a ${passType} to ${body.destination}.`,
              type: isEmergencyPass ? "emergency_pass" : "pass_submitted",
              passId,
              eventKey: `SUBMIT:${passId}:WARDEN`,
            });
            pushTasks.push(
              sendPushToUser(wId, {
                title: isEmergencyPass
                  ? `URGENT: Emergency Pass - ${studentName}`
                  : `New ${passType}: ${studentName}`,
                body: `${department} Year ${year} · To ${body.destination}`,
                type: isEmergencyPass ? "emergency_pass" : "pass_submitted",
                passId,
                url: "/warden/approvals",
                eventKey: `SUBMIT:${passId}:WARDEN:${wId}`,
              }).catch(() => {})
            );
          })
        );

        if (pushTasks.length > 0) {
          await Promise.allSettled(pushTasks);
        }
      } catch (notifErr) {
        console.warn("[API apply] Background notification error:", notifErr?.message);
      }
    });

    const nowIso = new Date().toISOString();
    const createdRecord = {
      id: passId,
      pass_number: passNumber,
      passNumber,
      student_id: stuId,
      studentId: stuId,
      student_name: studentName,
      studentName,
      department: department,
      year: year,
      room_number: roomNumber || "305",
      roomNumber: roomNumber || "305",
      outpass_type: passType,
      type: passType,
      workflowType,
      workflow_type: workflowType,
      destination: body.destination,
      reason: body.reason || "General outpass",
      fromTime: depTime,
      departure_time: depTime,
      departureTime: depTime,
      toTime: retTime,
      expected_return_time: retTime,
      expectedReturnTime: retTime,
      overall_status: overallStatus,
      overallStatus: overallStatus,
      status: "pending",
      emergency: Boolean(body.emergency),
      staffApprovalStatus,
      hodApprovalStatus,
      wardenApprovalStatus,
      assigned_staff_user_id: assignedStaffUserId,
      assigned_hod_user_id: assignedHodUserId,
      appliedAt: nowIso,
      createdAt: nowIso,
      created_at: nowIso,
    };

    return NextResponse.json({
      ok: true,
      data: createdRecord,
      message: "Outpass submitted successfully.",
    });
  } catch (err) {
    console.error("[API apply] Error:", err);
    return NextResponse.json(
      { ok: false, message: err.message || "Failed to submit outpass request." },
      { status: 500 }
    );
  }
}
