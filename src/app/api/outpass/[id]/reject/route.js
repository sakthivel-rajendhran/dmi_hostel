import { NextResponse } from "next/server";
import { query, getPool } from "@/lib/db/mysql.js";
import { normalizeDepartment } from "@/lib/services/reviewerAssignmentService.js";
import { sendPushToUser } from "@/lib/server/webPush.js";
import {
  getAuthenticatedWarden,
  resolveStudentHostel,
  canWardenManageHostel,
  formatHostelLabel,
} from "@/lib/auth/wardenSession.js";
import {
  insertNotificationIdempotent,
  getWardenRecipientsForStudent,
  recordApprovalHistory,
} from "@/lib/server/outpassHelpers.js";
import {
  getActiveFallbackPolicy,
  evaluateWardenFallbackEligibility,
} from "@/lib/server/fallbackPolicy.js";
import {
  STAFF_APPROVAL_SETTING_KEY,
  HOD_APPROVAL_SETTING_KEY,
  getApprovalControlStatus,
} from "@/lib/server/approvalControls.js";
import { verifyServerSession } from "@/lib/auth/session.js";

export async function POST(request, context) {
  try {
    const params = await context.params;
    const id = params?.id;
    const body = await request.json();

    const actorName = body.actorName || body.name || "Hostel Authority";
    const rawRemarks = body.remarks || body.reason || body.note || "";
    const remarks = String(rawRemarks).trim();

    // 0. Check server session cookie (HMAC + MySQL user_sessions verified)
    const verification = await verifyServerSession(request);
    if (!verification.ok) {
      return NextResponse.json(
        { ok: false, code: verification.code || "UNAUTHENTICATED", message: verification.message || "Authentication required." },
        { status: verification.status || 401 }
      );
    }
    const sessionUser = verification.session;

    if (sessionUser.role === "student") {
      return NextResponse.json(
        { ok: false, code: "FORBIDDEN", message: "Unauthorized: Students cannot reject outpasses." },
        { status: 403 }
      );
    }

    const effectiveRole = String(sessionUser.role || "").toLowerCase();
    const effectiveUserId = String(sessionUser.id).trim();
    const effectiveName = sessionUser.name || actorName;

    if (effectiveRole === "staff") {
      const staffApprovalEnabled = await getApprovalControlStatus(STAFF_APPROVAL_SETTING_KEY);
      if (!staffApprovalEnabled) {
        return NextResponse.json(
          {
            ok: false,
            code: "STAFF_APPROVAL_DISABLED",
            message: "Staff Approval Status is currently turned OFF. New recommendations cannot be submitted.",
          },
          { status: 403 }
        );
      }
    } else if (effectiveRole === "hod") {
      const hodApprovalEnabled = await getApprovalControlStatus(HOD_APPROVAL_SETTING_KEY);
      if (!hodApprovalEnabled) {
        return NextResponse.json(
          {
            ok: false,
            code: "HOD_APPROVAL_DISABLED",
            message: "HOD Approval Status is currently turned OFF. New rejection decisions cannot be submitted.",
          },
          { status: 403 }
        );
      }
    }

    // MANDATORY REMARKS ENFORCEMENT
    if (!remarks) {
      return NextResponse.json(
        {
          ok: false,
          code: "MISSING_REMARKS",
          message: "Rejection reason / remarks are mandatory.",
        },
        { status: 400 }
      );
    }

    // 1. Fetch outpass + student hostel info from MySQL
    const passRows = await query(
      `SELECT o.*, s.gender AS student_gender, s.hostel_type AS student_hostel_type
       FROM outpasses o
       LEFT JOIN students s ON (s.id = o.student_id OR s.student_id = o.student_id)
       WHERE o.id = ? OR o.pass_number = ?
       LIMIT 1`,
      [id, id]
    );

    if (!passRows || passRows.length === 0) {
      return NextResponse.json(
        { ok: false, code: "NOT_FOUND", message: "Outpass request not found." },
        { status: 404 }
      );
    }

    const currentPass = passRows[0];
    const currentStatus = (currentPass.status || "").toLowerCase();
    const isHome = (currentPass.type || "").toLowerCase().includes("home");
    const passYear = parseInt(currentPass.year || 1, 10);
    const passDept = normalizeDepartment(currentPass.department);

    // 2. Validate current pass state before allowing rejection
    if (currentStatus === "out" || currentStatus === "returned") {
      return NextResponse.json(
        {
          ok: false,
          code: "INVALID_STATE",
          message: `Cannot reject pass #${currentPass.pass_number || currentPass.id}: Resident has already exited/returned (${currentStatus}).`,
        },
        { status: 400 }
      );
    }

    if (currentStatus === "rejected") {
      return NextResponse.json(
        {
          ok: false,
          code: "ALREADY_REJECTED",
          message: `Pass #${currentPass.pass_number || currentPass.id} has already been rejected.`,
        },
        { status: 400 }
      );
    }

    // 3. STAFF REJECTION
    if (effectiveRole === "staff") {
      const staffApprovalEnabled = await getApprovalControlStatus(STAFF_APPROVAL_SETTING_KEY);
      if (!staffApprovalEnabled) {
        return NextResponse.json(
          {
            ok: false,
            code: "STAFF_APPROVAL_DISABLED",
            message: "Staff Approval Status is currently turned OFF. New recommendations cannot be submitted.",
          },
          { status: 403 }
        );
      }

      if (!isHome) {
        return NextResponse.json(
          { ok: false, code: "INVALID_ACTION", message: "Staff rejection is only applicable for Home Outpasses." },
          { status: 400 }
        );
      }

      // RBAC check
      const isFYReviewer = effectiveUserId === "FY_STAFF";
      const isAssigned = currentPass.assigned_staff_user_id === effectiveUserId;
      let isDeptMatch = false;
      if (sessionUser?.department) {
        const userDept = normalizeDepartment(sessionUser.department);
        isDeptMatch = userDept === passDept && passYear > 1;
      }

      if (!isAssigned && !isFYReviewer && !isDeptMatch && effectiveUserId !== "SYSTEM") {
        return NextResponse.json(
          {
            ok: false,
            code: "FORBIDDEN",
            message: `Forbidden: You are not authorized to reject this pass (${currentPass.department} Year ${currentPass.year}).`,
          },
          { status: 403 }
        );
      }

      if ((currentPass.staff_approval_status || "PENDING").toUpperCase() !== "PENDING") {
        return NextResponse.json(
          { ok: false, code: "ALREADY_REVIEWED", message: "Staff has already submitted a recommendation for this pass." },
          { status: 409 }
        );
      }

      // Staff "Not Recommended" does NOT automatically reject the application;
      // it forwards to HOD for the final decision while disabling Warden fallback.
      await query(
        `UPDATE outpasses
         SET status = 'pending',
             overall_status = 'PENDING_HOD',
             staff_approval_status = 'NOT_RECOMMENDED',
             staff_approved_by = ?,
             staff_approved_at = NOW(),
             staff_remarks = ?,
             updated_at = NOW()
         WHERE id = ? AND status IN ('pending', 'recommended') AND COALESCE(staff_approval_status, 'PENDING') = 'PENDING'`,
        [effectiveName, remarks, currentPass.id]
      );

      await query(
        `INSERT INTO pass_timeline (pass_id, status, label, actor, note, timestamp)
         VALUES (?, 'pending', 'Staff Marked Not Recommended (Forwarded to HOD)', ?, ?, NOW())`,
        [currentPass.id, effectiveName, remarks]
      );

      await recordApprovalHistory({
        outpassId: currentPass.id,
        actorUserId: effectiveUserId,
        actorName: effectiveName,
        actorRole: "staff",
        action: "NOT_RECOMMENDED",
        previousStatus: currentPass.overall_status,
        newStatus: "PENDING_HOD",
        remarks,
      });

      await insertNotificationIdempotent({
        userId: currentPass.student_id,
        title: "Pass Reviewed by Staff",
        message: `Your ${currentPass.type} was marked Not Recommended by staff and forwarded to HOD for final decision.`,
        type: "pass_recommended",
        passId: currentPass.id,
        eventKey: `STAFF_NOT_REC:${currentPass.id}:STUDENT`,
      });

      if (currentPass.assigned_hod_user_id) {
        await insertNotificationIdempotent({
          userId: currentPass.assigned_hod_user_id,
          title: `Home Pass Not Recommended: ${currentPass.student_name}`,
          message: `Staff marked Home Pass for ${currentPass.student_name} (${currentPass.department} - Year ${currentPass.year}) as Not Recommended: ${remarks}`,
          type: "pass_rejected",
          passId: currentPass.id,
          eventKey: `STAFF_NOT_REC:${currentPass.id}:HOD`,
        });
        await sendPushToUser(currentPass.assigned_hod_user_id, {
          title: `Home Pass Not Recommended: ${currentPass.student_name}`,
          body: `${currentPass.department} Year ${currentPass.year} · Awaiting HOD decision.`,
          type: "pass_rejected",
          passId: currentPass.id,
          url: "/hod/requests",
          eventKey: `STAFF_NOT_REC:${currentPass.id}:HOD`,
        }).catch(() => {});
      }

      await sendPushToUser(currentPass.student_id, {
        title: "Pass Not Recommended by Staff",
        body: `Your ${currentPass.type} request was marked Not Recommended by staff: ${remarks}`,
        type: "pass_rejected",
        passId: currentPass.id,
        url: `/student/passes/${currentPass.id}`,
      });

      return NextResponse.json({
        ok: true,
        data: { id: currentPass.id, status: "pending", overall_status: "PENDING_HOD", staff_approval_status: "NOT_RECOMMENDED" },
        message: "Marked Not Recommended by staff and forwarded to HOD for final decision.",
      });
    }

    // 4. HOD REJECTION
    if (effectiveRole === "hod") {
      const hodApprovalEnabled = await getApprovalControlStatus(HOD_APPROVAL_SETTING_KEY);
      if (!hodApprovalEnabled) {
        return NextResponse.json(
          {
            ok: false,
            code: "HOD_APPROVAL_DISABLED",
            message: "HOD Approval Status is currently turned OFF. New rejection decisions cannot be submitted.",
          },
          { status: 403 }
        );
      }

      if (!isHome) {
        return NextResponse.json(
          { ok: false, code: "INVALID_ACTION", message: "HOD rejection is only applicable for Home Outpasses." },
          { status: 400 }
        );
      }

      // RBAC check
      const isFYReviewer = effectiveUserId === "FY_HOD";
      const isAssigned = currentPass.assigned_hod_user_id === effectiveUserId;
      let isDeptMatch = false;
      if (sessionUser?.department) {
        const userDept = normalizeDepartment(sessionUser.department);
        isDeptMatch = userDept === passDept && passYear > 1;
      }

      if (!isAssigned && !isFYReviewer && !isDeptMatch && effectiveUserId !== "SYSTEM") {
        return NextResponse.json(
          {
            ok: false,
            code: "FORBIDDEN",
            message: `Forbidden: You are not authorized to reject this pass (${currentPass.department} Year ${currentPass.year}).`,
          },
          { status: 403 }
        );
      }

      await query(
        `UPDATE outpasses
         SET status = 'rejected',
             overall_status = 'HOD_REJECTED',
             hod_approval_status = 'REJECTED',
             hod_approved_by = ?,
             hod_approved_at = NOW(),
             hod_remarks = ?,
             warden_approval_status = 'NOT_REQUIRED',
             warden_reason = ?,
             updated_at = NOW()
         WHERE id = ? AND status != 'rejected'`,
        [effectiveName, remarks, remarks, currentPass.id]
      );

      await query(
        `INSERT INTO pass_timeline (pass_id, status, label, actor, note, timestamp)
         VALUES (?, 'rejected', 'Rejected by HOD', ?, ?, NOW())`,
        [currentPass.id, effectiveName, remarks]
      );

      await recordApprovalHistory({
        outpassId: currentPass.id,
        actorUserId: effectiveUserId,
        actorName: effectiveName,
        actorRole: "hod",
        action: "HOD_REJECT",
        previousStatus: currentPass.overall_status,
        newStatus: "HOD_REJECTED",
        remarks,
      });

      await insertNotificationIdempotent({
        userId: currentPass.student_id,
        title: "Pass Rejected by HOD",
        message: `Your ${currentPass.type} request was rejected by HOD: ${remarks}`,
        type: "pass_rejected",
        passId: currentPass.id,
        eventKey: `HOD_REJECT:${currentPass.id}:STUDENT`,
      });

      const wardenIds = await getWardenRecipientsForStudent({
        gender: currentPass.student_gender,
        hostel_type: currentPass.student_hostel_type,
      });
      await Promise.all(
        wardenIds.map((wId) =>
          insertNotificationIdempotent({
            userId: wId,
            title: `Home Pass Rejected by HOD: ${currentPass.student_name}`,
            message: `Home Pass for ${currentPass.student_name} (${currentPass.department} - Year ${currentPass.year}) was rejected by HOD.`,
            type: "pass_rejected",
            passId: currentPass.id,
            eventKey: `HOD_REJECT:${currentPass.id}:WARDEN`,
          })
        )
      );

      await sendPushToUser(currentPass.student_id, {
        title: "Pass Rejected by HOD",
        body: `Your ${currentPass.type} request was rejected by HOD: ${remarks}`,
        type: "pass_rejected",
        passId: currentPass.id,
        url: `/student/passes/${currentPass.id}`,
      });

      return NextResponse.json({
        ok: true,
        data: { id: currentPass.id, status: "rejected", overall_status: "HOD_REJECTED" },
        message: "Pass rejected by HOD.",
      });
    }

    // 5. WARDEN REJECTION (Enforces Boys/Girls hostel isolation + Configurable Option A/B Fallback Policy)
    if (effectiveRole === "warden" || effectiveRole === "admin") {
      if (effectiveRole === "warden") {
        const wAuth = await getAuthenticatedWarden(request);
        if (wAuth.error) return wAuth.error;
        const studentHostel = resolveStudentHostel({
          gender: currentPass.student_gender,
          hostel_type: currentPass.student_hostel_type,
        });
        if (!canWardenManageHostel(wAuth.wardenScope, studentHostel)) {
          return NextResponse.json(
            {
              ok: false,
              code: "FORBIDDEN",
              message: `Access denied: ${formatHostelLabel(wAuth.wardenScope)} Warden cannot reject a ${formatHostelLabel(studentHostel)} request.`,
            },
            { status: 403 }
          );
        }
      }

      const conn = await getPool().getConnection();
      try {
        await conn.beginTransaction();

        const [lockedRows] = await conn.execute(
          `SELECT id, type, workflow_type, status, staff_approval_status, hod_approval_status, warden_approval_status
           FROM outpasses
           WHERE id = ?
           FOR UPDATE`,
          [currentPass.id]
        );
        const locked = lockedRows?.[0];
        if (!locked) {
          await conn.rollback();
          return NextResponse.json(
            { ok: false, code: "NOT_FOUND", message: "Outpass request not found." },
            { status: 404 }
          );
        }

        const activePolicy = await getActiveFallbackPolicy(conn);
        const eligibility = evaluateWardenFallbackEligibility(locked, activePolicy);
        if (!eligibility.eligible) {
          await conn.rollback();
          return NextResponse.json(
            {
              ok: false,
              code: eligibility.reasonCode || "FALLBACK_NOT_ELIGIBLE",
              message: `Cannot reject: ${eligibility.label}.`,
            },
            { status: 409 }
          );
        }

        const [updateResult] = await conn.execute(
          `UPDATE outpasses
           SET status = 'rejected',
               overall_status = 'WARDEN_REJECTED',
               warden_approval_status = 'REJECTED',
               warden_approved_by = ?,
               warden_approved_at = NOW(),
               warden_remarks = ?,
               warden_reason = ?,
               updated_at = NOW()
           WHERE id = ? AND status IN ('pending', 'recommended')`,
          [effectiveName, remarks, remarks, currentPass.id]
        );

        if (updateResult.affectedRows === 0) {
          await conn.rollback();
          return NextResponse.json(
            { ok: false, code: "CONCURRENT_MODIFICATION", message: "Pass has already been rejected or modified concurrently." },
            { status: 409 }
          );
        }

        await conn.execute(
          `INSERT INTO pass_timeline (pass_id, status, label, actor, note, timestamp)
           VALUES (?, 'rejected', ?, ?, ?, NOW())`,
          [
            currentPass.id,
            isHome ? "Warden Fallback Rejection" : "Application Rejected by Warden",
            effectiveName,
            remarks,
          ]
        );

        await conn.commit();
      } catch (txErr) {
        await conn.rollback();
        throw txErr;
      } finally {
        conn.release();
      }

      await recordApprovalHistory({
        outpassId: currentPass.id,
        actorUserId: effectiveUserId,
        actorName: effectiveName,
        actorRole: "warden",
        action: isHome ? "WARDEN_FALLBACK_REJECT" : "WARDEN_REJECT",
        previousStatus: currentPass.overall_status,
        newStatus: "WARDEN_REJECTED",
        remarks,
      });

      await insertNotificationIdempotent({
        userId: currentPass.student_id,
        title: "Pass Application Declined",
        message: `Your ${currentPass.type} request was rejected by Hostel Warden: ${remarks}`,
        type: "pass_rejected",
        passId: currentPass.id,
        eventKey: `WARDEN_REJECT:${currentPass.id}:STUDENT`,
      });

      await sendPushToUser(currentPass.student_id, {
        title: "Pass Application Declined",
        body: `Your ${currentPass.type} request was rejected by Chief Warden: ${remarks}`,
        type: "pass_rejected",
        passId: currentPass.id,
        url: `/student/passes/${currentPass.id}`,
      });

      return NextResponse.json({
        ok: true,
        data: { id: currentPass.id, status: "rejected", overall_status: "WARDEN_REJECTED" },
        message: "Outpass application rejected by Chief Warden.",
      });
    }

    return NextResponse.json(
      {
        ok: false,
        code: "FORBIDDEN",
        message: "Unauthorized role for rejecting passes.",
      },
      { status: 403 }
    );
  } catch (err) {
    console.error("[API reject] Error:", err);
    return NextResponse.json(
      { ok: false, message: err.message || "Failed to process rejection." },
      { status: 500 }
    );
  }
}
