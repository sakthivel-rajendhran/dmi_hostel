import crypto from "crypto";
import { after, NextResponse } from "next/server";
import { query, getPool } from "@/lib/db/mysql.js";
import {
  getAuthenticatedWarden,
  resolveStudentHostel,
} from "@/lib/auth/wardenSession.js";
import {
  insertNotificationIdempotent,
  getWardenRecipientsForStudent,
} from "@/lib/server/outpassHelpers.js";
import { sendPushToUser } from "@/lib/server/webPush.js";
import { getHostelPolicies } from "@/lib/server/hostelPolicy.js";
import { deleteCloudinaryAsset } from "@/lib/server/cloudinary.js";
import {
  COMPLAINT_CATEGORIES,
  COMPLAINT_PRIORITIES,
  ensureComplaintTables,
  getVerifiedSession,
  getAuthenticatedStudent,
  saveComplaintImage,
  assignWardenForHostel,
  generateNextComplaintNumber,
  formatComplaintRow,
} from "@/lib/server/complaintHelpers.js";

export async function GET(request) {
  try {
    await ensureComplaintTables();
    const session = await getVerifiedSession(request);
    if (!session || !session.role) {
      return NextResponse.json(
        { ok: false, message: "Authentication required." },
        { status: 401 }
      );
    }

    const role = String(session.role).toLowerCase();
    const whereClauses = [];
    const params = [];
    const scopeWhere = [];
    const scopeParams = [];

    if (role === "student") {
      const auth = await getAuthenticatedStudent(request);
      if (auth.error) return auth.error;
      whereClauses.push("hc.student_id = ?");
      params.push(auth.student.id);
      scopeWhere.push("hc.student_id = ?");
      scopeParams.push(auth.student.id);
    } else if (role === "warden") {
      const wAuth = await getAuthenticatedWarden(request);
      if (wAuth.error) return wAuth.error;
      if (wAuth.wardenScope === "BOYS" || wAuth.wardenScope === "GIRLS") {
        whereClauses.push("hc.hostel_id = ?");
        params.push(wAuth.wardenScope);
        scopeWhere.push("hc.hostel_id = ?");
        scopeParams.push(wAuth.wardenScope);
      }
    } else {
      return NextResponse.json(
        { ok: false, message: "Forbidden: Only students and wardens can access hostel complaints." },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(request.url);
    const search = (searchParams.get("search") || "").trim().toLowerCase();
    const category = (searchParams.get("category") || "").trim();
    const priority = (searchParams.get("priority") || "").trim();
    const status = (searchParams.get("status") || "").trim();
    const date = (searchParams.get("date") || "").trim();
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(searchParams.get("limit") || "10", 10) || 10));
    const offset = (page - 1) * limit;

    if (search) {
      const like = `%${search}%`;
      whereClauses.push(
        "(LOWER(hc.complaint_number) LIKE ? OR LOWER(hc.id) LIKE ? OR LOWER(hc.title) LIKE ? OR LOWER(COALESCE(s.name, '')) LIKE ? OR LOWER(hc.student_id) LIKE ?)"
      );
      params.push(like, like, like, like, like);
    }

    if (category && category !== "ALL") {
      whereClauses.push("hc.category = ?");
      params.push(category);
    }

    if (priority && priority !== "ALL") {
      whereClauses.push("hc.priority = ?");
      params.push(priority);
    }

    if (status && status !== "ALL") {
      whereClauses.push("hc.status = ?");
      params.push(status);
    }

    if (date) {
      whereClauses.push("DATE(hc.created_at) = ?");
      params.push(date);
    }

    const whereSQL = whereClauses.length ? `WHERE ${whereClauses.join(" AND ")}` : "";
    const scopeSQL = scopeWhere.length ? `WHERE ${scopeWhere.join(" AND ")}` : "";

    const [countRows, statsRows, rows] = await Promise.all([
      query(
        `SELECT COUNT(*) AS total
         FROM hostel_complaints hc
         LEFT JOIN students s ON s.id = hc.student_id
         ${whereSQL}`,
        params
      ),
      query(
        `SELECT
           COUNT(*) AS total,
           SUM(CASE WHEN hc.status = 'Submitted' THEN 1 ELSE 0 END) AS new_complaints,
           SUM(CASE WHEN hc.status = 'Under Review' THEN 1 ELSE 0 END) AS under_review,
           SUM(CASE WHEN hc.status = 'In Progress' THEN 1 ELSE 0 END) AS in_progress,
           SUM(CASE WHEN hc.status = 'Resolved' THEN 1 ELSE 0 END) AS resolved,
           SUM(CASE WHEN hc.priority = 'Urgent' AND hc.status NOT IN ('Resolved', 'Rejected') THEN 1 ELSE 0 END) AS urgent
         FROM hostel_complaints hc
         ${scopeSQL}`,
        scopeParams
      ),
      query(
        `SELECT hc.*,
                s.name AS student_name,
                s.reg_no,
                s.department,
                s.year,
                s.room_number AS student_room_number,
                s.hostel_type,
                s.gender,
                w.name AS assigned_warden_name
         FROM hostel_complaints hc
         LEFT JOIN students s ON s.id = hc.student_id
         LEFT JOIN users w ON w.id = hc.assigned_warden_id
         ${whereSQL}
         ORDER BY
           CASE WHEN hc.priority = 'Urgent' AND hc.status NOT IN ('Resolved', 'Rejected') THEN 0 ELSE 1 END,
           hc.created_at DESC
         LIMIT ${limit} OFFSET ${offset}`,
        params
      ),
    ]);

    const total = Number(countRows?.[0]?.total || 0);
    const sRow = statsRows?.[0] || {};
    const stats = {
      total: Number(sRow.total || 0),
      newComplaints: Number(sRow.new_complaints || 0),
      underReview: Number(sRow.under_review || 0),
      inProgress: Number(sRow.in_progress || 0),
      resolved: Number(sRow.resolved || 0),
      urgent: Number(sRow.urgent || 0),
    };

    return NextResponse.json({
      ok: true,
      data: (rows || []).map(formatComplaintRow),
      stats,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (err) {
    console.error("[API complaints GET] Error:", err);
    return NextResponse.json(
      { ok: false, message: err.message || "Failed to fetch complaints." },
      { status: 500 }
    );
  }
}

export async function POST(request) {
  try {
    await ensureComplaintTables();
    const auth = await getAuthenticatedStudent(request);
    if (auth.error) return auth.error;
    const { student } = auth;

    const { policies } = await getHostelPolicies();
    if (policies.complaint_submission_enabled === false) {
      return NextResponse.json(
        { ok: false, code: "POLICY_DISABLED", message: "Complaint submission is currently disabled by hostel policy." },
        { status: 403 }
      );
    }

    const contentType = request.headers.get("content-type") || "";
    let category = "Other";
    let title = "";
    let description = "";
    let priority = "Medium";
    let location = "";
    // Always use the authenticated student's current room allocation from MySQL (never trust browser input).
    const roomNumber = student.room_number || null;
    let photoInput = null;

    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const rawCat = String(form.get("category") || "").trim();
      if (rawCat && COMPLAINT_CATEGORIES.includes(rawCat)) category = rawCat;
      title = String(form.get("title") || "").trim();
      description = String(form.get("description") || "").trim();
      const rawPri = String(form.get("priority") || "").trim();
      if (rawPri && COMPLAINT_PRIORITIES.includes(rawPri)) priority = rawPri;
      location = String(form.get("location") || "").trim();
      const file = form.get("photo");
      if (file && typeof file === "object" && file.size > 0) {
        photoInput = file;
      }
    } else {
      const body = await request.json();
      const rawCat = String(body.category || "").trim();
      if (rawCat && COMPLAINT_CATEGORIES.includes(rawCat)) category = rawCat;
      title = String(body.title || "").trim();
      description = String(body.description || "").trim();
      const rawPri = String(body.priority || "").trim();
      if (rawPri && COMPLAINT_PRIORITIES.includes(rawPri)) priority = rawPri;
      location = String(body.location || "").trim();
      if (body.photoDataUrl) photoInput = body.photoDataUrl;
    }

    if (!title || title.length < 3) {
      return NextResponse.json(
        { ok: false, message: "Complaint title is required (minimum 3 characters)." },
        { status: 400 }
      );
    }
    if (!description || description.length < 5) {
      return NextResponse.json(
        { ok: false, message: "Detailed description is required (minimum 5 characters)." },
        { status: 400 }
      );
    }
    if (!COMPLAINT_PRIORITIES.includes(priority)) {
      return NextResponse.json(
        { ok: false, message: "Invalid priority level selected." },
        { status: 400 }
      );
    }
    if (!location) {
      return NextResponse.json(
        { ok: false, message: "Location is required." },
        { status: 400 }
      );
    }

    let uploadedPhoto = null;
    if (photoInput) {
      if (policies.complaint_image_attachments_enabled === false) {
        return NextResponse.json(
          { ok: false, code: "POLICY_DISABLED", message: "Complaint image attachments are currently disabled by hostel policy." },
          { status: 403 }
        );
      }
      try {
        uploadedPhoto = await saveComplaintImage(photoInput, "complaint", {
          maxMb: policies.photo_upload_max_mb,
          allowedFormats: policies.allowed_file_formats,
        });
      } catch (imgErr) {
        return NextResponse.json(
          { ok: false, message: imgErr.message || "Invalid photo attachment." },
          { status: 400 }
        );
      }
    }

    const hostelId = resolveStudentHostel(student);
    const assignedWarden = await assignWardenForHostel(hostelId);
    const complaintId = `CMP-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    const historyId = `CMH-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    let complaintNumber = "";

    const conn = await getPool().getConnection();
    try {
      await conn.beginTransaction();

      complaintNumber = await generateNextComplaintNumber(conn);

      await conn.execute(
        `INSERT INTO hostel_complaints (
           id, complaint_number, student_id, hostel_id, category, title, description,
           priority, location, room_number, status, assigned_warden_id
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Submitted', ?)`,
        [
          complaintId,
          complaintNumber,
          student.id,
          hostelId,
          category,
          title,
          description,
          priority,
          location,
          roomNumber,
          assignedWarden?.id || null,
        ]
      );

      if (uploadedPhoto) {
        const attachmentId = `CMA-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
        await conn.execute(
          `INSERT INTO hostel_complaint_attachments (
             id, complaint_id, file_url, file_type, mime_type, file_size, uploaded_by
           ) VALUES (?, ?, ?, 'complaint_photo', ?, ?, ?)`,
          [
            attachmentId,
            complaintId,
            uploadedPhoto.fileUrl,
            uploadedPhoto.mimeType,
            uploadedPhoto.fileSize,
            student.id,
          ]
        );
      }

      await conn.execute(
        `INSERT INTO hostel_complaint_history (
           id, complaint_id, previous_status, new_status, action, remarks,
           performed_by, performed_by_name, performed_by_role
         ) VALUES (?, ?, NULL, 'Submitted', 'COMPLAINT_SUBMITTED', ?, ?, ?, 'student')`,
        [
          historyId,
          complaintId,
          `Complaint submitted (${priority} priority) — ${category}`,
          student.id,
          student.name || "Student",
        ]
      );

      await conn.commit();
    } catch (txErr) {
      await conn.rollback();
      if (uploadedPhoto?.publicId) {
        await deleteCloudinaryAsset(uploadedPhoto.publicId);
      }
      throw txErr;
    } finally {
      conn.release();
    }

    // Notify assigned Warden(s) if complaint notifications are enabled by policy
    if (policies.complaint_notifications_enabled !== false) {
      const wardenIds = await getWardenRecipientsForStudent(student);
      const recipients = wardenIds.length > 0
        ? wardenIds
        : assignedWarden?.id
        ? [assignedWarden.id]
        : [];

      const pushTasks = [];
      await Promise.all(
        recipients.map(async (wId) => {
          const notifTitle =
            priority === "Urgent"
              ? `URGENT Complaint ${complaintNumber}: ${title}`
              : `New Hostel Complaint ${complaintNumber}`;
          const notifMsg = `${student.name} (${student.department} · Room ${roomNumber || "N/A"}) reported ${category} at ${location}.`;
          await insertNotificationIdempotent({
            userId: wId,
            title: notifTitle,
            message: notifMsg,
            type: "complaint_submitted",
            passId: complaintId,
            eventKey: `COMPLAINT_SUBMIT:${complaintId}`,
          });
          pushTasks.push(
            sendPushToUser(wId, {
              title: notifTitle,
              body: notifMsg,
              type: "complaint_submitted",
              url: `/warden/complaints?id=${complaintId}`,
              eventKey: `COMPLAINT_SUBMIT:${complaintId}:${wId}`,
            }).catch(() => {})
          );
        })
      );
      if (pushTasks.length > 0) {
        after(async () => {
          await Promise.allSettled(pushTasks);
        });
      }
    }

    const createdRows = await query(
      `SELECT hc.*,
              s.name AS student_name,
              s.reg_no,
              s.department,
              s.year,
              s.room_number AS student_room_number,
              s.hostel_type,
              s.gender,
              w.name AS assigned_warden_name
       FROM hostel_complaints hc
       LEFT JOIN students s ON s.id = hc.student_id
       LEFT JOIN users w ON w.id = hc.assigned_warden_id
       WHERE hc.id = ?
       LIMIT 1`,
      [complaintId]
    );

    return NextResponse.json(
      {
        ok: true,
        data: formatComplaintRow(createdRows[0]),
        message: `Complaint ${complaintNumber} submitted successfully.`,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("[API complaints POST] Error:", err);
    return NextResponse.json(
      { ok: false, message: err.message || "Failed to submit complaint." },
      { status: 500 }
    );
  }
}
