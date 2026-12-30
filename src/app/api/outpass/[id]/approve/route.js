import { after, NextResponse } from "next/server";
import { query, getPool } from "@/lib/db/mysql.js";
import crypto from "crypto";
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
  ensureOutpassNumberSequenceTable,
  allocateNextOutpassNumber,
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
import { ensureDepartmentStaffSchema } from "@/lib/server/departmentStaff.js";

export async function POST(request, context) {
  try {
    const params = await context.params;
    const id = params?.id;
    const body = await request.json();

    const actorName = body.actorName || body.name || "Hostel Authority";
    const remarks = body.remarks || body.note || "";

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
        { ok: false, code: "FORBIDDEN", message: "Unauthorized: Students cannot approve outpasses." },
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
            message: "HOD Approval Status is currently turned OFF. New approval decisions cannot be submitted.",
          },
          { status: 403 }
        );
      }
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

    // 2. Validate current pass state before allowing approval
    if (currentStatus === "out" || currentStatus === "returned") {
      return NextResponse.json(
        {
          ok: false,
          code: "INVALID_STATE",
          message: `Cannot approve pass #${currentPass.pass_number || currentPass.id}: Resident has already exited/returned (${currentStatus}).`,
        },
        { status: 400 }
      );
    }

    if (currentStatus === "rejected") {
      return NextResponse.json(
        {
          ok: false,
          code: "INVALID_STATE",
          message: `Cannot approve pass #${currentPass.pass_number || currentPass.id}: Pass has already been rejected.`,
        },
        { status: 400 }
      );
    }

    // 3. STAFF ACTION (Staff Approval Status already verified in Step 0)
    if (effectiveRole === "staff") {

      if (!isHome) {
        return NextResponse.json(
          { ok: false, code: "INVALID_ACTION", message: "Staff recommendation is only applicable for Home Outpasses." },
          { status: 400 }
        );
      }

      // RBAC check first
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
            message: `Forbidden: You are not authorized to review this pass (${currentPass.department} Year ${currentPass.year}).`,
          },
          { status: 403 }
        );
      }

      if (currentPass.staff_approval_status === "APPROVED") {
        return NextResponse.json(
          { ok: false, code: "ALREADY_APPROVED", message: "This pass has already been recommended by staff." },
          { status: 400 }
        );
      }

      const staffMemberId = String(body?.staffMemberId || body?.staff_member_id || "").trim();
      if (!staffMemberId) {
        return NextResponse.json(
          {
            ok: false,
            code: "STAFF_IDENTITY_REQUIRED",
            message: "Please select your name from 'Recommended By' before recommending this pass.",
          },
          { status: 400 }
        );
      }

      await ensureDepartmentStaffSchema();
      const staffDeptRows = await query(
        `SELECT sp.department FROM staff_profiles sp WHERE sp.user_id = ? LIMIT 1`,
        [effectiveUserId]
      );
      let resolvedStaffDept = staffDeptRows?.[0]?.department || sessionUser?.department || "";
      if (!resolvedStaffDept && effectiveUserId.toUpperCase() === "FY_STAFF") {
        resolvedStaffDept = "FY";
      } else if (!resolvedStaffDept && effectiveUserId.toUpperCase().endsWith("_STAFF")) {
        resolvedStaffDept = effectiveUserId.toUpperCase().replace(/_STAFF$/, "");
      }
      const normStaffDept =
        String(resolvedStaffDept).trim().toUpperCase() === "FY"
          ? "FY"
          : normalizeDepartment(resolvedStaffDept || "CSE");

      const memberRows = await query(
        `SELECT id, department, staff_name, is_active
         FROM department_staff_members
         WHERE id = ?
         LIMIT 1`,
        [staffMemberId]
      );
      const selectedMember = memberRows?.[0];
      if (!selectedMember || Number(selectedMember.is_active) !== 1) {
        return NextResponse.json(
          {
            ok: false,
            code: "INVALID_STAFF_IDENTITY",
            message: "Selected staff member is no longer active. Please refresh and select an active faculty member.",
          },
          { status: 400 }
        );
      }
      if (String(selectedMember.department).toUpperCase() !== String(normStaffDept).toUpperCase()) {
        return NextResponse.json(
          {
            ok: false,
            code: "FORBIDDEN",
            message: "Forbidden: Selected staff member does not belong to your department.",
          },
          { status: 403 }
        );
      }

      const selectedStaffName = selectedMember.staff_name;
      const staffNote = remarks || "Recommended by Staff / Class In-charge";

      const staffUpdateResult = await query(
        `UPDATE outpasses
         SET overall_status = 'PENDING_HOD',
             staff_approval_status = 'APPROVED',
             staff_approved_by = ?,
             staff_identity_id = ?,
             staff_name_snapshot = ?,
             staff_approved_at = NOW(),
             staff_remarks = ?,
             updated_at = NOW()
         WHERE id = ? AND status IN ('pending', 'recommended') AND COALESCE(staff_approval_status, 'PENDING') = 'PENDING'`,
        [selectedStaffName, selectedMember.id, selectedStaffName, staffNote, currentPass.id]
      );

      if (!staffUpdateResult?.affectedRows) {
        return NextResponse.json(
          { ok: false, code: "ALREADY_REVIEWED", message: "This pass has already been reviewed." },
          { status: 409 }
        );
      }

      await query(
        `INSERT INTO pass_timeline (pass_id, status, label, actor, note, timestamp)
         VALUES (?, 'pending', 'Recommended by Staff', ?, ?, NOW())`,
        [currentPass.id, selectedStaffName, staffNote]
      );

      await recordApprovalHistory({
        outpassId: currentPass.id,
        actorUserId: effectiveUserId,
        actorName: selectedStaffName,
        actorRole: "staff",
        action: "RECOMMEND",
        previousStatus: currentPass.overall_status,
        newStatus: "PENDING_HOD",
        remarks: staffNote,
      });

      // Student notification (idempotent)
      await insertNotificationIdempotent({
        userId: currentPass.student_id,
        title: "Pass Recommended by Staff",
        message: "Your Home Pass has been recommended by staff and forwarded to the Head of Department (HOD).",
        type: "pass_recommended",
        passId: currentPass.id,
        eventKey: `STAFF_RECOMMEND:${currentPass.id}:STUDENT`,
      });

      const staffPushTasks = [
        sendPushToUser(currentPass.student_id, {
          title: "Pass Recommended by Staff",
          body: "Your Home Pass has been recommended by staff and forwarded to the Head of Department (HOD).",
          type: "pass_recommended",
          passId: currentPass.id,
          url: `/student/passes/${currentPass.id}`,
          eventKey: `STAFF_RECOMMEND:${currentPass.id}:STUDENT`,
        }).catch(() => {}),
      ];

      // HOD notification (idempotent)
      if (currentPass.assigned_hod_user_id) {
        await insertNotificationIdempotent({
          userId: currentPass.assigned_hod_user_id,
          title: "Home Pass Recommended by Staff",
          message: `Home Pass for ${currentPass.student_name} (${currentPass.department} - Year ${currentPass.year}) has been recommended by staff and is awaiting your decision.`,
          type: "pass_recommended",
          passId: currentPass.id,
          eventKey: `STAFF_RECOMMEND:${currentPass.id}:HOD`,
        });
        staffPushTasks.push(
          sendPushToUser(currentPass.assigned_hod_user_id, {
            title: "Home Pass Recommended by Staff",
            body: `${currentPass.student_name} (${currentPass.department} - Year ${currentPass.year}) is awaiting HOD decision.`,
            type: "pass_recommended",
            passId: currentPass.id,
            url: "/hod/requests",
            eventKey: `STAFF_RECOMMEND:${currentPass.id}:HOD`,
          }).catch(() => {})
        );
      }

      after(async () => {
        await Promise.allSettled(staffPushTasks);
      });

      return NextResponse.json({
        ok: true,
        data: { id: currentPass.id, status: "pending", overall_status: "PENDING_HOD" },
        message: "Home Pass recommended by staff successfully and forwarded to HOD.",
      });
    }

    // 4. HOD ACTION (Recommends Staff-recommended Home Pass to Warden; NOT final approval)
    if (effectiveRole === "hod") {
      const hodApprovalEnabled = await getApprovalControlStatus(HOD_APPROVAL_SETTING_KEY);
      if (!hodApprovalEnabled) {
        return NextResponse.json(
          {
            ok: false,
            code: "HOD_APPROVAL_DISABLED",
            message: "HOD Approval Status is currently turned OFF. New recommendations cannot be submitted.",
          },
          { status: 403 }
        );
      }

      if (!isHome) {
        return NextResponse.json(
          { ok: false, code: "INVALID_ACTION", message: "HOD recommendation is only applicable for Home Outpasses." },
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
            message: `Forbidden: You are not authorized to review this pass (${currentPass.department} Year ${currentPass.year}).`,
          },
          { status: 403 }
        );
      }

      if (String(currentPass.staff_approval_status || "PENDING").toUpperCase() !== "APPROVED") {
        return NextResponse.json(
          {
            ok: false,
            code: "STAFF_RECOMMENDATION_REQUIRED",
            message: "Staff recommendation is required before HOD can recommend this outpass to the Warden.",
          },
          { status: 409 }
        );
      }

      if (currentPass.hod_approval_status === "APPROVED" || currentStatus === "approved") {
        return NextResponse.json(
          { ok: false, code: "ALREADY_RECOMMENDED", message: "This pass has already been recommended by HOD." },
          { status: 409 }
        );
      }

      const hodNote = remarks || "Recommended by HOD & Forwarded to Warden";

      const hodConn = await getPool().getConnection();
      try {
        await hodConn.beginTransaction();

        const [lockedHodRows] = await hodConn.execute(
          `SELECT status, staff_approval_status, hod_approval_status, warden_approval_status
           FROM outpasses
           WHERE id = ?
           FOR UPDATE`,
          [currentPass.id]
        );
        const lockedHod = lockedHodRows?.[0];
        if (
          !lockedHod ||
          !["pending", "recommended"].includes((lockedHod.status || "").toLowerCase()) ||
          (lockedHod.staff_approval_status || "PENDING").toUpperCase() !== "APPROVED" ||
          (lockedHod.hod_approval_status || "PENDING").toUpperCase() !== "PENDING" ||
          ["APPROVED", "REJECTED"].includes((lockedHod.warden_approval_status || "PENDING").toUpperCase())
        ) {
          await hodConn.rollback();
          return NextResponse.json(
            { ok: false, code: "CONCURRENT_MODIFICATION", message: "Outpass is not eligible for HOD recommendation." },
            { status: 409 }
          );
        }

        const [updateResult] = await hodConn.execute(
          `UPDATE outpasses
           SET status = 'recommended',
               overall_status = 'PENDING_WARDEN',
               hod_approval_status = 'APPROVED',
               hod_approved_by = ?,
               hod_approved_at = NOW(),
               hod_remarks = ?,
               warden_approval_status = 'PENDING',
               updated_at = NOW()
           WHERE id = ? AND status IN ('pending', 'recommended')
             AND COALESCE(staff_approval_status, 'PENDING') = 'APPROVED'
             AND COALESCE(hod_approval_status, 'PENDING') = 'PENDING'`,
          [effectiveName, hodNote, currentPass.id]
        );

        if (updateResult.affectedRows === 0) {
          await hodConn.rollback();
          return NextResponse.json(
            { ok: false, code: "CONCURRENT_MODIFICATION", message: "Outpass status was already changed concurrently." },
            { status: 409 }
          );
        }

        await hodConn.execute(
          `INSERT INTO pass_timeline (pass_id, status, label, actor, note, timestamp)
           VALUES (?, 'recommended', 'Recommended by HOD & Forwarded to Warden', ?, ?, NOW())`,
          [currentPass.id, effectiveName, hodNote]
        );

        await hodConn.commit();
      } catch (txErr) {
        await hodConn.rollback();
        throw txErr;
      } finally {
        hodConn.release();
      }

      await recordApprovalHistory({
        outpassId: currentPass.id,
        actorUserId: effectiveUserId,
        actorName: effectiveName,
        actorRole: "hod",
        action: "HOD_RECOMMEND",
        previousStatus: currentPass.overall_status,
        newStatus: "PENDING_WARDEN",
        remarks: hodNote,
      });

      // Student notification (idempotent)
      await insertNotificationIdempotent({
        userId: currentPass.student_id,
        title: "Pass Recommended by HOD",
        message: "Your Home Pass has been recommended by HOD and forwarded to the Hostel Warden for final approval.",
        type: "pass_recommended",
        passId: currentPass.id,
        eventKey: `HOD_RECOMMEND:${currentPass.id}:STUDENT`,
      });

      const hodPushTasks = [
        sendPushToUser(currentPass.student_id, {
          title: "Pass Recommended by HOD",
          body: "Your Home Pass has been recommended by HOD and forwarded to the Hostel Warden for final approval.",
          type: "pass_recommended",
          passId: currentPass.id,
          url: `/student/passes/${currentPass.id}`,
        }).catch(() => {}),
      ];

      // Notify appropriate Warden(s) for final approval
      const wardenIds = await getWardenRecipientsForStudent({
        gender: currentPass.student_gender,
        hostel_type: currentPass.student_hostel_type,
      });
      await Promise.all(
        wardenIds.map((wId) =>
          insertNotificationIdempotent({
            userId: wId,
            title: `Home Pass Awaiting Warden Approval: ${currentPass.student_name}`,
            message: `Home Pass for ${currentPass.student_name} (${currentPass.department} - Year ${currentPass.year}) was recommended by HOD and awaits your final approval.`,
            type: "pass_recommended",
            passId: currentPass.id,
            eventKey: `HOD_RECOMMEND:${currentPass.id}:WARDEN`,
          })
        )
      );

      after(async () => {
        await Promise.allSettled(hodPushTasks);
      });

      return NextResponse.json({
        ok: true,
        data: { id: currentPass.id, status: "recommended", overall_status: "PENDING_WARDEN" },
        message: "Home Pass recommended by HOD and forwarded to Warden for final approval.",
      });
    }

    // 5. WARDEN ACTION (Enforces Boys/Girls hostel isolation + Configurable Option A/B Fallback Policy)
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
              message: `Access denied: ${formatHostelLabel(wAuth.wardenScope)} Warden cannot approve a ${formatHostelLabel(studentHostel)} request.`,
            },
            { status: 403 }
          );
        }
      }

      // Generate unique QR verification token
      const qrSignature = crypto.randomBytes(8).toString("hex").toUpperCase();
      const qrToken = `DMI-PASS-${currentPass.id}-${qrSignature}`;
      const wardenNote = remarks || (isHome ? "Approved by Warden (Fallback Approval)" : "Approved for campus exit");
      let passNumber = null;

      await ensureOutpassNumberSequenceTable();
      const conn = await getPool().getConnection();
      try {
        await conn.beginTransaction();

        const [lockedRows] = await conn.execute(
          `SELECT id, type, workflow_type, status, staff_approval_status, hod_approval_status, warden_approval_status, pass_number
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
              message: `Cannot approve: ${eligibility.label}.`,
            },
            { status: 409 }
          );
        }

        passNumber = /^P\d{4,}$/.test(String(locked.pass_number || ""))
          ? locked.pass_number
          : await allocateNextOutpassNumber(conn);

        const [updateResult] = await conn.execute(
          `UPDATE outpasses
           SET pass_number = ?,
               status = 'approved',
               overall_status = 'APPROVED',
               warden_approval_status = 'APPROVED',
               warden_approved_by = ?,
               warden_approved_at = NOW(),
               warden_remarks = ?,
               warden_reason = ?,
               qr_token = ?,
               qr_generated_at = NOW(),
               updated_at = NOW()
           WHERE id = ? AND status IN ('pending', 'recommended')`,
          [passNumber, effectiveName, wardenNote, wardenNote, qrToken, currentPass.id]
        );

        if (updateResult.affectedRows === 0) {
          await conn.rollback();
          return NextResponse.json(
            { ok: false, code: "CONCURRENT_MODIFICATION", message: "Outpass status was already changed concurrently." },
            { status: 409 }
          );
        }

        await conn.execute(
          `INSERT INTO pass_timeline (pass_id, status, label, actor, note, timestamp)
           VALUES (?, 'approved', ?, ?, ?, NOW())`,
          [
            currentPass.id,
            isHome ? "Warden Fallback Approval & Gate Pass Issued" : "Gate Pass Issued & QR Generated",
            effectiveName,
            wardenNote,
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
        action: isHome ? "WARDEN_FALLBACK_APPROVE" : "WARDEN_APPROVE",
        previousStatus: currentPass.overall_status,
        newStatus: "APPROVED",
        remarks: wardenNote,
      });

      await insertNotificationIdempotent({
        userId: currentPass.student_id,
        title: "Gate Pass Issued",
        message: `Your ${currentPass.type} has been officially approved. Your digital Gate QR is now ready for scanning at the Main Gate.`,
        type: "pass_approved",
        passId: currentPass.id,
        eventKey: `WARDEN_APPROVE:${currentPass.id}:STUDENT`,
      });

      await sendPushToUser(currentPass.student_id, {
        title: "Gate Pass Issued",
        body: `Your ${currentPass.type} has been officially approved. Your digital Gate QR is now ready for scanning at the Main Gate.`,
        type: "pass_approved",
        passId: currentPass.id,
        url: `/student/passes/${currentPass.id}`,
      });

      return NextResponse.json({
        ok: true,
        data: {
          id: currentPass.id,
          passNumber,
          pass_number: passNumber,
          status: "approved",
          overall_status: "APPROVED",
          qrToken,
        },
        message: "Outpass approved and gate pass issued successfully.",
      });
    }

    return NextResponse.json(
      {
        ok: false,
        code: "FORBIDDEN",
        message: "Unauthorized role for approving outpasses.",
      },
      { status: 403 }
    );
  } catch (err) {
    console.error("[API approve] Error:", err);
    return NextResponse.json(
      { ok: false, message: err.message || "Failed to approve outpass." },
      { status: 500 }
    );
  }
}
