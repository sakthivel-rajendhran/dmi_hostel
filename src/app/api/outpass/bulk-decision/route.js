import { NextResponse } from "next/server";
import crypto from "crypto";
import { getPool } from "@/lib/db/mysql.js";
import { sendPushToUser } from "@/lib/server/webPush.js";
import {
  getAuthenticatedWarden,
  resolveStudentHostel,
  canWardenManageHostel,
  formatHostelLabel,
} from "@/lib/auth/wardenSession.js";
import {
  insertNotificationIdempotent,
  recordApprovalHistory,
  ensureOutpassNumberSequenceTable,
  allocateNextOutpassNumber,
} from "@/lib/server/outpassHelpers.js";
import {
  getActiveFallbackPolicy,
  evaluateWardenFallbackEligibility,
} from "@/lib/server/fallbackPolicy.js";

const MAX_BULK_IDS = 500;

export async function POST(request) {
  try {
    const auth = await getAuthenticatedWarden(request);
    if (auth.error) return auth.error;

    const body = await request.json().catch(() => ({}));
    const action = String(body?.action || "").trim().toLowerCase();
    const rawIds = Array.isArray(body?.ids) ? body.ids : [];
    const uniqueIds = Array.from(
      new Set(rawIds.map((id) => String(id || "").trim()).filter(Boolean))
    );

    if (action !== "approve" && action !== "reject") {
      return NextResponse.json(
        { ok: false, code: "INVALID_ACTION", message: "Action must be 'approve' or 'reject'." },
        { status: 400 }
      );
    }

    if (uniqueIds.length === 0) {
      return NextResponse.json(
        { ok: false, code: "EMPTY_SELECTION", message: "Please select at least one pending outpass." },
        { status: 400 }
      );
    }

    if (uniqueIds.length > MAX_BULK_IDS) {
      return NextResponse.json(
        { ok: false, code: "TOO_MANY_IDS", message: `Cannot process more than ${MAX_BULK_IDS} outpasses at once.` },
        { status: 400 }
      );
    }

    const remarks = String(body?.remarks || body?.reason || body?.note || "").trim();
    if (action === "reject" && !remarks) {
      return NextResponse.json(
        { ok: false, code: "MISSING_REMARKS", message: "Rejection reason / remarks are mandatory." },
        { status: 400 }
      );
    }

    const effectiveUserId = String(auth.warden.id).trim();
    const effectiveName = auth.warden.name || "Hostel Warden";
    const wardenScope = auth.wardenScope;

    if (action === "approve") {
      await ensureOutpassNumberSequenceTable();
    }

    const pool = getPool();
    const succeededIds = [];
    const failed = [];

    for (const targetId of uniqueIds) {
      const conn = await pool.getConnection();
      let committedPass = null;
      let passNumber = null;
      let qrToken = null;
      let isHome = false;
      let appliedNote = "";

      try {
        await conn.beginTransaction();

        const [rows] = await conn.execute(
          `SELECT o.*, s.gender AS student_gender, s.hostel_type AS student_hostel_type
           FROM outpasses o
           LEFT JOIN students s ON (s.id = o.student_id OR s.student_id = o.student_id)
           WHERE o.id = ?
           FOR UPDATE`,
          [targetId]
        );

        const locked = rows?.[0];
        if (!locked) {
          await conn.rollback();
          failed.push({
            id: targetId,
            code: "NOT_FOUND",
            message: "Outpass record not found.",
          });
          continue;
        }

        const studentHostel = resolveStudentHostel({
          gender: locked.student_gender,
          hostel_type: locked.student_hostel_type,
        });
        if (!canWardenManageHostel(wardenScope, studentHostel)) {
          await conn.rollback();
          failed.push({
            id: locked.id,
            passNumber: locked.pass_number || locked.id,
            code: "FORBIDDEN",
            message: `${formatHostelLabel(wardenScope)} Warden cannot manage ${formatHostelLabel(studentHostel)} requests.`,
          });
          continue;
        }

        const currentStatus = String(locked.status || "").toLowerCase();
        if (!["pending", "recommended"].includes(currentStatus)) {
          await conn.rollback();
          failed.push({
            id: locked.id,
            passNumber: locked.pass_number || locked.id,
            code: "INVALID_STATE",
            message: `Already processed (${locked.status}).`,
          });
          continue;
        }

        const activePolicy = await getActiveFallbackPolicy(conn);
        const eligibility = evaluateWardenFallbackEligibility(locked, activePolicy);
        if (!eligibility.eligible) {
          await conn.rollback();
          failed.push({
            id: locked.id,
            passNumber: locked.pass_number || locked.id,
            code: eligibility.reasonCode || "FALLBACK_NOT_ELIGIBLE",
            message: eligibility.label || "Not eligible for Warden decision.",
          });
          continue;
        }

        isHome =
          String(locked.type || "").toLowerCase().includes("home") ||
          String(locked.workflow_type || "").toUpperCase() === "HOME";

        if (action === "approve") {
          const qrSignature = crypto.randomBytes(8).toString("hex").toUpperCase();
          qrToken = `DMI-PASS-${locked.id}-${qrSignature}`;
          appliedNote = remarks || (isHome ? "Approved by Warden (Fallback Approval)" : "Approved for campus exit");
          passNumber = /^P\d{4,}$/.test(String(locked.pass_number || ""))
            ? locked.pass_number
            : await allocateNextOutpassNumber(conn);

          const [upd] = await conn.execute(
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
            [passNumber, effectiveName, appliedNote, appliedNote, qrToken, locked.id]
          );

          if (upd.affectedRows === 0) {
            await conn.rollback();
            failed.push({
              id: locked.id,
              passNumber: locked.pass_number || locked.id,
              code: "CONCURRENT_MODIFICATION",
              message: "Outpass status changed concurrently.",
            });
            continue;
          }

          await conn.execute(
            `INSERT INTO pass_timeline (pass_id, status, label, actor, note, timestamp)
             VALUES (?, 'approved', ?, ?, ?, NOW())`,
            [
              locked.id,
              isHome ? "Warden Fallback Approval & Gate Pass Issued" : "Gate Pass Issued & QR Generated",
              effectiveName,
              appliedNote,
            ]
          );
        } else {
          appliedNote = remarks;
          const [upd] = await conn.execute(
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
            [effectiveName, appliedNote, appliedNote, locked.id]
          );

          if (upd.affectedRows === 0) {
            await conn.rollback();
            failed.push({
              id: locked.id,
              passNumber: locked.pass_number || locked.id,
              code: "CONCURRENT_MODIFICATION",
              message: "Outpass status changed concurrently.",
            });
            continue;
          }

          await conn.execute(
            `INSERT INTO pass_timeline (pass_id, status, label, actor, note, timestamp)
             VALUES (?, 'rejected', ?, ?, ?, NOW())`,
            [
              locked.id,
              isHome ? "Warden Fallback Rejection" : "Application Rejected by Warden",
              effectiveName,
              appliedNote,
            ]
          );
        }

        await conn.commit();
        committedPass = locked;
        succeededIds.push(locked.id);
      } catch (txErr) {
        await conn.rollback().catch(() => {});
        failed.push({
          id: targetId,
          code: "DATABASE_ERROR",
          message: txErr?.message || "Database error while processing outpass.",
        });
      } finally {
        conn.release();
      }

      // Post-commit audit history & notifications (non-fatal)
      if (committedPass) {
        try {
          if (action === "approve") {
            await recordApprovalHistory({
              outpassId: committedPass.id,
              actorUserId: effectiveUserId,
              actorName: effectiveName,
              actorRole: "warden",
              action: isHome ? "WARDEN_FALLBACK_APPROVE" : "WARDEN_APPROVE",
              previousStatus: committedPass.overall_status,
              newStatus: "APPROVED",
              remarks: appliedNote,
            });
            await insertNotificationIdempotent({
              userId: committedPass.student_id,
              title: "Gate Pass Issued",
              message: `Your ${committedPass.type} has been officially approved. Your digital Gate QR is now ready for scanning at the Main Gate.`,
              type: "pass_approved",
              passId: committedPass.id,
              eventKey: `WARDEN_APPROVE:${committedPass.id}:STUDENT`,
            });
            sendPushToUser(committedPass.student_id, {
              title: "Gate Pass Issued",
              body: `Your ${committedPass.type} has been officially approved. Your digital Gate QR is now ready for scanning at the Main Gate.`,
              type: "pass_approved",
              passId: committedPass.id,
              url: `/student/passes/${committedPass.id}`,
            }).catch(() => {});
          } else {
            await recordApprovalHistory({
              outpassId: committedPass.id,
              actorUserId: effectiveUserId,
              actorName: effectiveName,
              actorRole: "warden",
              action: isHome ? "WARDEN_FALLBACK_REJECT" : "WARDEN_REJECT",
              previousStatus: committedPass.overall_status,
              newStatus: "WARDEN_REJECTED",
              remarks: appliedNote,
            });
            await insertNotificationIdempotent({
              userId: committedPass.student_id,
              title: "Pass Application Declined",
              message: `Your ${committedPass.type} request was rejected by Hostel Warden: ${appliedNote}`,
              type: "pass_rejected",
              passId: committedPass.id,
              eventKey: `WARDEN_REJECT:${committedPass.id}:STUDENT`,
            });
            sendPushToUser(committedPass.student_id, {
              title: "Pass Application Declined",
              body: `Your ${committedPass.type} request was rejected by Chief Warden: ${appliedNote}`,
              type: "pass_rejected",
              passId: committedPass.id,
              url: `/student/passes/${committedPass.id}`,
            }).catch(() => {});
          }
        } catch (postErr) {
          console.warn("[API bulk-decision] Post-commit notification/history warning:", postErr?.message);
        }
      }
    }

    return NextResponse.json({
      ok: true,
      action,
      requestedCount: uniqueIds.length,
      processedCount: succeededIds.length,
      failedCount: failed.length,
      succeededIds,
      failed,
    });
  } catch (err) {
    console.error("[API POST /api/outpass/bulk-decision] Error:", err);
    return NextResponse.json(
      { ok: false, message: err?.message || "Failed to process bulk outpass decision." },
      { status: 500 }
    );
  }
}
