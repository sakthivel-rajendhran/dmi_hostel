import crypto from "crypto";
import { NextResponse } from "next/server";
import { query, getPool } from "@/lib/db/mysql.js";
import {
  getAuthenticatedWarden,
  canWardenManageHostel,
  formatHostelLabel,
} from "@/lib/auth/wardenSession.js";
import {
  insertNotificationIdempotent,
  getWardenRecipientsForStudent,
} from "@/lib/server/outpassHelpers.js";
import { sendPushToUser } from "@/lib/server/webPush.js";
import { getHostelPolicies } from "@/lib/server/hostelPolicy.js";
import { deleteCloudinaryAsset } from "@/lib/server/cloudinary.js";
import {
  ensureComplaintTables,
  getVerifiedSession,
  getAuthenticatedStudent,
  saveComplaintImage,
  formatComplaintRow,
} from "@/lib/server/complaintHelpers.js";

async function fetchComplaintDetails(idOrNumber) {
  const rows = await query(
    `SELECT hc.*,
            s.name AS student_name,
            s.reg_no,
            s.department,
            s.year,
            s.room_number AS student_room_number,
            s.hostel_type,
            s.gender,
            s.phone AS student_phone,
            w.name AS assigned_warden_name
     FROM hostel_complaints hc
     LEFT JOIN students s ON s.id = hc.student_id
     LEFT JOIN users w ON w.id = hc.assigned_warden_id
     WHERE hc.id = ? OR hc.complaint_number = ?
     LIMIT 1`,
    [idOrNumber, idOrNumber]
  );
  return rows?.[0] || null;
}

export async function GET(request, context) {
  try {
    await ensureComplaintTables();
    const { id } = await context.params;
    const session = await getVerifiedSession(request);
    if (!session || !session.role) {
      return NextResponse.json(
        { ok: false, message: "Authentication required." },
        { status: 401 }
      );
    }

    const role = String(session.role).toLowerCase();
    const complaint = await fetchComplaintDetails(id);
    if (!complaint) {
      return NextResponse.json(
        { ok: false, message: "Complaint not found." },
        { status: 404 }
      );
    }

    if (role === "student") {
      const auth = await getAuthenticatedStudent(request);
      if (auth.error) return auth.error;
      if (complaint.student_id !== auth.student.id) {
        return NextResponse.json(
          { ok: false, message: "Forbidden: You can only view your own complaints." },
          { status: 403 }
        );
      }
    } else if (role === "warden") {
      const wAuth = await getAuthenticatedWarden(request);
      if (wAuth.error) return wAuth.error;
      if (!canWardenManageHostel(wAuth.wardenScope, complaint.hostel_id)) {
        return NextResponse.json(
          {
            ok: false,
            message: `Access denied: ${formatHostelLabel(wAuth.wardenScope)} Warden cannot access ${formatHostelLabel(complaint.hostel_id)} complaints.`,
          },
          { status: 403 }
        );
      }
    } else {
      return NextResponse.json(
        { ok: false, message: "Forbidden: Unauthorized role." },
        { status: 403 }
      );
    }

    const [attachments, history] = await Promise.all([
      query(
        `SELECT id, complaint_id, file_url, file_type, mime_type, file_size, uploaded_by, created_at
         FROM hostel_complaint_attachments
         WHERE complaint_id = ?
         ORDER BY created_at ASC`,
        [complaint.id]
      ),
      query(
        `SELECT id, complaint_id, previous_status, new_status, action, remarks,
                performed_by, performed_by_name, performed_by_role, created_at
         FROM hostel_complaint_history
         WHERE complaint_id = ?
         ORDER BY created_at ASC`,
        [complaint.id]
      ),
    ]);

    return NextResponse.json({
      ok: true,
      data: {
        ...formatComplaintRow(complaint),
        studentPhone: complaint.student_phone || null,
        attachments: (attachments || []).map((a) => ({
          id: a.id,
          fileUrl: a.file_url,
          fileType: a.file_type,
          mimeType: a.mime_type,
          fileSize: a.file_size,
          uploadedBy: a.uploaded_by,
          createdAt: a.created_at,
        })),
        history: (history || []).map((h) => ({
          id: h.id,
          previousStatus: h.previous_status,
          newStatus: h.new_status,
          action: h.action,
          remarks: h.remarks,
          performedBy: h.performed_by,
          performedByName: h.performed_by_name,
          performedByRole: h.performed_by_role,
          createdAt: h.created_at,
        })),
      },
    });
  } catch (err) {
    console.error("[API complaints/[id] GET] Error:", err);
    return NextResponse.json(
      { ok: false, message: err.message || "Failed to load complaint details." },
      { status: 500 }
    );
  }
}

export async function PATCH(request, context) {
  try {
    await ensureComplaintTables();
    const { id } = await context.params;
    const session = await getVerifiedSession(request);
    if (!session || !session.role) {
      return NextResponse.json(
        { ok: false, message: "Authentication required." },
        { status: 401 }
      );
    }

    const contentType = request.headers.get("content-type") || "";
    let action = "";
    let remarks = "";
    let resolutionDescription = "";
    let rejectionReason = "";
    let reopenReason = "";
    let photoInput = null;

    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      action = String(form.get("action") || "").trim().toLowerCase();
      remarks = String(form.get("remarks") || "").trim();
      resolutionDescription = String(form.get("resolutionDescription") || "").trim();
      rejectionReason = String(form.get("rejectionReason") || "").trim();
      reopenReason = String(form.get("reopenReason") || "").trim();
      const file = form.get("photo");
      if (file && typeof file === "object" && file.size > 0) {
        photoInput = file;
      }
    } else {
      const body = await request.json();
      action = String(body.action || "").trim().toLowerCase();
      remarks = String(body.remarks || "").trim();
      resolutionDescription = String(body.resolutionDescription || "").trim();
      rejectionReason = String(body.rejectionReason || "").trim();
      reopenReason = String(body.reopenReason || "").trim();
      if (body.photoDataUrl) photoInput = body.photoDataUrl;
    }

    const role = String(session.role).toLowerCase();

    // Student Reopen Action
    if (action === "reopen") {
      const auth = await getAuthenticatedStudent(request);
      if (auth.error) return auth.error;
      const { student } = auth;

      const { policies } = await getHostelPolicies();
      if (policies.complaint_reopening_enabled === false) {
        return NextResponse.json(
          { ok: false, code: "POLICY_DISABLED", message: "Complaint reopening is currently disabled by hostel policy." },
          { status: 403 }
        );
      }

      if (!reopenReason && !remarks) {
        return NextResponse.json(
          { ok: false, message: "Please provide a reason for reopening this complaint." },
          { status: 400 }
        );
      }
      const reasonText = reopenReason || remarks;

      const conn = await getPool().getConnection();
      let complaintRow;
      const historyId = `CMH-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
      try {
        await conn.beginTransaction();

        const [lockedRows] = await conn.execute(
          `SELECT * FROM hostel_complaints WHERE id = ? OR complaint_number = ? FOR UPDATE`,
          [id, id]
        );
        const locked = lockedRows?.[0];
        if (!locked) {
          await conn.rollback();
          return NextResponse.json({ ok: false, message: "Complaint not found." }, { status: 404 });
        }
        if (locked.student_id !== student.id) {
          await conn.rollback();
          return NextResponse.json(
            { ok: false, message: "Forbidden: You can only reopen your own complaints." },
            { status: 403 }
          );
        }
        if (locked.status === "Rejected") {
          await conn.rollback();
          return NextResponse.json(
            { ok: false, message: "Rejected complaints cannot be reopened." },
            { status: 409 }
          );
        }
        if (locked.status !== "Resolved") {
          await conn.rollback();
          return NextResponse.json(
            { ok: false, message: "Only resolved complaints can be reopened." },
            { status: 409 }
          );
        }

        await conn.execute(
          `UPDATE hostel_complaints
           SET status = 'Reopened',
               reopen_reason = ?,
               updated_at = NOW()
           WHERE id = ?`,
          [reasonText, locked.id]
        );

        await conn.execute(
          `INSERT INTO hostel_complaint_history (
             id, complaint_id, previous_status, new_status, action, remarks,
             performed_by, performed_by_name, performed_by_role
           ) VALUES (?, ?, 'Resolved', 'Reopened', 'COMPLAINT_REOPENED', ?, ?, ?, 'student')`,
          [historyId, locked.id, reasonText, student.id, student.name || "Student"]
        );

        await conn.commit();
        complaintRow = locked;
      } catch (txErr) {
        await conn.rollback();
        throw txErr;
      } finally {
        conn.release();
      }

      const wardenIds = await getWardenRecipientsForStudent(student);
      const recipients = wardenIds.length > 0
        ? wardenIds
        : complaintRow.assigned_warden_id
        ? [complaintRow.assigned_warden_id]
        : [];

      await Promise.all(
        recipients.map(async (wId) => {
          const notifTitle = `Complaint Reopened: ${complaintRow.complaint_number}`;
          const notifMsg = `${student.name} reopened "${complaintRow.title}": ${reasonText}`;
          await insertNotificationIdempotent({
            userId: wId,
            title: notifTitle,
            message: notifMsg,
            type: "complaint_reopened",
            passId: complaintRow.id,
            eventKey: `COMPLAINT_REOPEN:${historyId}`,
          });
          await sendPushToUser(wId, {
            title: notifTitle,
            body: notifMsg,
            type: "complaint_reopened",
            url: `/warden/complaints?id=${complaintRow.id}`,
          });
        })
      );

      const updated = await fetchComplaintDetails(complaintRow.id);
      return NextResponse.json({
        ok: true,
        data: formatComplaintRow(updated),
        message: "Complaint reopened and assigned Warden notified.",
      });
    }

    // Warden Management Actions
    if (role !== "warden") {
      return NextResponse.json(
        { ok: false, message: "Forbidden: Warden authorization required." },
        { status: 403 }
      );
    }

    const wAuth = await getAuthenticatedWarden(request);
    if (wAuth.error) return wAuth.error;
    const { warden, wardenScope } = wAuth;

    const validActions = ["under_review", "in_progress", "add_update", "resolve", "reject"];
    if (!validActions.includes(action)) {
      return NextResponse.json(
        { ok: false, message: "Invalid complaint management action." },
        { status: 400 }
      );
    }

    if (action === "add_update" && !remarks) {
      return NextResponse.json(
        { ok: false, message: "Please enter investigation remarks." },
        { status: 400 }
      );
    }
    if (action === "resolve" && !resolutionDescription) {
      return NextResponse.json(
        { ok: false, message: "Resolution description is required before marking as Resolved." },
        { status: 400 }
      );
    }
    if (action === "reject" && !rejectionReason && !remarks) {
      return NextResponse.json(
        { ok: false, message: "Rejection reason is mandatory when rejecting a complaint." },
        { status: 400 }
      );
    }

    const { policies: activePolicies } = await getHostelPolicies();
    let resolutionPhoto = null;
    if (photoInput && action === "resolve") {
      try {
        resolutionPhoto = await saveComplaintImage(photoInput, "resolution", {
          maxMb: activePolicies.photo_upload_max_mb,
          allowedFormats: activePolicies.allowed_file_formats,
        });
      } catch (imgErr) {
        return NextResponse.json(
          { ok: false, message: imgErr.message || "Invalid resolution photo." },
          { status: 400 }
        );
      }
    }

    const conn = await getPool().getConnection();
    let lockedComplaint = null;
    let newStatus = "";
    let historyAction = "";
    let historyRemarks = "";
    const historyId = `CMH-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

    try {
      await conn.beginTransaction();

      const [lockedRows] = await conn.execute(
        `SELECT * FROM hostel_complaints WHERE id = ? OR complaint_number = ? FOR UPDATE`,
        [id, id]
      );
      const locked = lockedRows?.[0];
      if (!locked) {
        await conn.rollback();
        return NextResponse.json({ ok: false, message: "Complaint not found." }, { status: 404 });
      }

      if (!canWardenManageHostel(wardenScope, locked.hostel_id)) {
        await conn.rollback();
        return NextResponse.json(
          {
            ok: false,
            message: `Access denied: ${formatHostelLabel(wardenScope)} Warden cannot manage ${formatHostelLabel(locked.hostel_id)} complaints.`,
          },
          { status: 403 }
        );
      }

      const prevStatus = locked.status;

      // Enforce strictly sequential status workflow:
      // Submitted (or Reopened) -> Under Review -> In Progress -> Resolved
      // Reject is allowed only for non-finalized complaints (not Resolved, not Rejected).
      const ALLOWED_NEXT_ACTIONS = {
        Submitted: ["under_review", "add_update", "reject"],
        Reopened: ["under_review", "add_update", "reject"],
        "Under Review": ["in_progress", "add_update", "reject"],
        "In Progress": ["resolve", "add_update", "reject"],
        Resolved: [],
        Rejected: [],
      };

      const TARGET_STATUS_MAP = {
        under_review: "Under Review",
        in_progress: "In Progress",
        resolve: "Resolved",
        reject: "Rejected",
      };

      const targetStatus = TARGET_STATUS_MAP[action];
      if (targetStatus && prevStatus === targetStatus) {
        await conn.rollback();
        return NextResponse.json(
          {
            ok: false,
            code: "DUPLICATE_TRANSITION",
            message: `Complaint is already in '${prevStatus}' status.`,
          },
          { status: 409 }
        );
      }

      const allowed = ALLOWED_NEXT_ACTIONS[prevStatus] || [];
      if (!allowed.includes(action)) {
        await conn.rollback();
        return NextResponse.json(
          {
            ok: false,
            code: "INVALID_STATUS_TRANSITION",
            message:
              prevStatus === "Resolved" || prevStatus === "Rejected"
                ? `Complaint is already ${prevStatus} and cannot be modified.`
                : `Invalid transition from '${prevStatus}' using action '${action}'.`,
          },
          { status: 409 }
        );
      }

      if (action === "add_update" && String(locked.warden_remarks || "").trim() === remarks) {
        await conn.rollback();
        return NextResponse.json(
          {
            ok: false,
            code: "DUPLICATE_REMARK",
            message: "This investigation remark is already saved.",
          },
          { status: 409 }
        );
      }

      if (action === "under_review") {
        newStatus = "Under Review";
        historyAction = "MARKED_UNDER_REVIEW";
        historyRemarks = remarks || "Complaint is under Warden review.";
        await conn.execute(
          `UPDATE hostel_complaints
           SET status = 'Under Review',
               assigned_warden_id = COALESCE(assigned_warden_id, ?),
               warden_remarks = COALESCE(NULLIF(?, ''), warden_remarks),
               updated_at = NOW()
           WHERE id = ?`,
          [warden.id, remarks, locked.id]
        );
      } else if (action === "in_progress") {
        newStatus = "In Progress";
        historyAction = "MARKED_IN_PROGRESS";
        historyRemarks = remarks || "Maintenance / resolution work is in progress.";
        await conn.execute(
          `UPDATE hostel_complaints
           SET status = 'In Progress',
               assigned_warden_id = COALESCE(assigned_warden_id, ?),
               warden_remarks = COALESCE(NULLIF(?, ''), warden_remarks),
               updated_at = NOW()
           WHERE id = ?`,
          [warden.id, remarks, locked.id]
        );
      } else if (action === "add_update") {
        newStatus = prevStatus;
        historyAction = "WARDEN_REMARK_ADDED";
        historyRemarks = remarks;
        await conn.execute(
          `UPDATE hostel_complaints
           SET assigned_warden_id = COALESCE(assigned_warden_id, ?),
               warden_remarks = ?,
               updated_at = NOW()
           WHERE id = ?`,
          [warden.id, remarks, locked.id]
        );
      } else if (action === "resolve") {
        newStatus = "Resolved";
        historyAction = "COMPLAINT_RESOLVED";
        historyRemarks = resolutionDescription;
        await conn.execute(
          `UPDATE hostel_complaints
           SET status = 'Resolved',
               assigned_warden_id = COALESCE(assigned_warden_id, ?),
               warden_remarks = COALESCE(NULLIF(?, ''), warden_remarks),
               resolution_description = ?,
               resolved_at = NOW(),
               updated_at = NOW()
           WHERE id = ?`,
          [warden.id, remarks, resolutionDescription, locked.id]
        );

        if (resolutionPhoto) {
          const attId = `CMA-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
          await conn.execute(
            `INSERT INTO hostel_complaint_attachments (
               id, complaint_id, file_url, file_type, mime_type, file_size, uploaded_by
             ) VALUES (?, ?, ?, 'resolution_photo', ?, ?, ?)`,
            [
              attId,
              locked.id,
              resolutionPhoto.fileUrl,
              resolutionPhoto.mimeType,
              resolutionPhoto.fileSize,
              warden.id,
            ]
          );
        }
      } else if (action === "reject") {
        const finalRejection = rejectionReason || remarks;
        newStatus = "Rejected";
        historyAction = "COMPLAINT_REJECTED";
        historyRemarks = finalRejection;
        await conn.execute(
          `UPDATE hostel_complaints
           SET status = 'Rejected',
               assigned_warden_id = COALESCE(assigned_warden_id, ?),
               rejection_reason = ?,
               warden_remarks = COALESCE(NULLIF(?, ''), warden_remarks),
               updated_at = NOW()
           WHERE id = ?`,
          [warden.id, finalRejection, remarks, locked.id]
        );
      }

      await conn.execute(
        `INSERT INTO hostel_complaint_history (
           id, complaint_id, previous_status, new_status, action, remarks,
           performed_by, performed_by_name, performed_by_role
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'warden')`,
        [
          historyId,
          locked.id,
          prevStatus,
          newStatus,
          historyAction,
          historyRemarks,
          warden.id,
          warden.name || "Hostel Warden",
        ]
      );

      await conn.commit();
      lockedComplaint = locked;
    } catch (txErr) {
      await conn.rollback();
      if (resolutionPhoto?.publicId) {
        await deleteCloudinaryAsset(resolutionPhoto.publicId);
      }
      throw txErr;
    } finally {
      conn.release();
    }

    const notifMap = {
      under_review: {
        type: "complaint_under_review",
        title: `Complaint ${lockedComplaint.complaint_number} Under Review`,
        message: `Your complaint "${lockedComplaint.title}" is now Under Review by the Hostel Warden.`,
      },
      in_progress: {
        type: "complaint_in_progress",
        title: `Complaint ${lockedComplaint.complaint_number} In Progress`,
        message: `Work has started on your complaint "${lockedComplaint.title}".`,
      },
      add_update: {
        type: "complaint_updated",
        title: `Update on Complaint ${lockedComplaint.complaint_number}`,
        message: `Warden note: ${historyRemarks}`,
      },
      resolve: {
        type: "complaint_resolved",
        title: `Complaint ${lockedComplaint.complaint_number} Resolved`,
        message: `Your complaint "${lockedComplaint.title}" has been marked Resolved: ${historyRemarks}`,
      },
      reject: {
        type: "complaint_rejected",
        title: `Complaint ${lockedComplaint.complaint_number} Rejected`,
        message: `Your complaint "${lockedComplaint.title}" was rejected: ${historyRemarks}`,
      },
    };

    if (activePolicies.complaint_notifications_enabled !== false) {
      const n = notifMap[action];
      await insertNotificationIdempotent({
        userId: lockedComplaint.student_id,
        title: n.title,
        message: n.message,
        type: n.type,
        passId: lockedComplaint.id,
        eventKey: `COMPLAINT_ACTION:${historyId}`,
      });
      await sendPushToUser(lockedComplaint.student_id, {
        title: n.title,
        body: n.message,
        type: n.type,
        url: `/student/complaints?id=${lockedComplaint.id}`,
      });
    }

    const updated = await fetchComplaintDetails(lockedComplaint.id);
    return NextResponse.json({
      ok: true,
      data: formatComplaintRow(updated),
      message: `Complaint ${lockedComplaint.complaint_number} updated (${newStatus}).`,
    });
  } catch (err) {
    console.error("[API complaints/[id] PATCH] Error:", err);
    return NextResponse.json(
      { ok: false, message: err.message || "Failed to update complaint." },
      { status: 500 }
    );
  }
}
