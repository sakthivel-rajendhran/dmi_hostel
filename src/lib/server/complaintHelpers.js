import crypto from "crypto";
import { NextResponse } from "next/server";
import { query } from "@/lib/db/mysql.js";
import { resolveStudentHostel } from "@/lib/auth/wardenSession.js";
import { getImageDimensions } from "@/lib/utils/image-dimensions.js";
import { uploadComplaintImageToCloudinary } from "@/lib/server/cloudinary.js";
import { verifyServerSession } from "@/lib/auth/session.js";

export const COMPLAINT_CATEGORIES = [
  "Electrical Problems",
  "Plumbing Problems",
  "Water Supply Problems",
  "Bathroom / Toilet Problems",
  "Room Maintenance",
  "Furniture Problems",
  "Cleaning / Housekeeping",
  "Internet / Wi-Fi Problems",
  "Food / Mess Problems",
  "Safety and Security",
  "Pest Control",
  "Other",
];

export const COMPLAINT_PRIORITIES = ["Low", "Medium", "High", "Urgent"];

export const COMPLAINT_STATUSES = [
  "Submitted",
  "Under Review",
  "In Progress",
  "Resolved",
  "Reopened",
  "Rejected",
];

const ALLOWED_IMAGE_MIMES = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

/**
 * Ensures complaint tables exist outside any active transaction (once per process).
 */
export async function ensureComplaintTables() {
  if (globalThis.__dmiComplaintTablesEnsured) return;
  if (!globalThis.__dmiComplaintTablesPromise) {
    globalThis.__dmiComplaintTablesPromise = (async () => {
      await query(`
        CREATE TABLE IF NOT EXISTS hostel_complaints (
          id VARCHAR(64) NOT NULL PRIMARY KEY,
          complaint_number VARCHAR(32) NOT NULL UNIQUE,
          student_id VARCHAR(64) NOT NULL,
          hostel_id VARCHAR(20) NOT NULL,
          category VARCHAR(80) NOT NULL,
          title VARCHAR(255) NOT NULL,
          description TEXT NOT NULL,
          priority ENUM('Low', 'Medium', 'High', 'Urgent') NOT NULL DEFAULT 'Medium',
          location VARCHAR(150) NOT NULL,
          room_number VARCHAR(20) NULL,
          status ENUM('Submitted', 'Under Review', 'In Progress', 'Resolved', 'Reopened', 'Rejected') NOT NULL DEFAULT 'Submitted',
          assigned_warden_id VARCHAR(64) NULL,
          warden_remarks TEXT NULL,
          resolution_description TEXT NULL,
          rejection_reason TEXT NULL,
          reopen_reason TEXT NULL,
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          resolved_at TIMESTAMP NULL DEFAULT NULL,
          INDEX idx_hc_student_created (student_id, created_at),
          INDEX idx_hc_hostel_status_created (hostel_id, status, created_at),
          INDEX idx_hc_warden_status (assigned_warden_id, status),
          INDEX idx_hc_category_priority (category, priority),
          CONSTRAINT fk_hc_student FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
          CONSTRAINT fk_hc_warden FOREIGN KEY (assigned_warden_id) REFERENCES users(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      await query(`
        CREATE TABLE IF NOT EXISTS hostel_complaint_attachments (
          id VARCHAR(64) NOT NULL PRIMARY KEY,
          complaint_id VARCHAR(64) NOT NULL,
          file_url TEXT NOT NULL,
          file_type VARCHAR(30) NOT NULL DEFAULT 'complaint_photo',
          mime_type VARCHAR(64) NULL,
          file_size INT NULL,
          uploaded_by VARCHAR(64) NOT NULL,
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          INDEX idx_hca_complaint (complaint_id, file_type),
          CONSTRAINT fk_hca_complaint FOREIGN KEY (complaint_id) REFERENCES hostel_complaints(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      await query(`
        CREATE TABLE IF NOT EXISTS hostel_complaint_history (
          id VARCHAR(64) NOT NULL PRIMARY KEY,
          complaint_id VARCHAR(64) NOT NULL,
          previous_status VARCHAR(32) NULL,
          new_status VARCHAR(32) NOT NULL,
          action VARCHAR(64) NOT NULL,
          remarks TEXT NULL,
          performed_by VARCHAR(64) NOT NULL,
          performed_by_name VARCHAR(100) NULL,
          performed_by_role VARCHAR(32) NOT NULL,
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          INDEX idx_hch_complaint_created (complaint_id, created_at),
          CONSTRAINT fk_hch_complaint FOREIGN KEY (complaint_id) REFERENCES hostel_complaints(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      await query(`
        CREATE TABLE IF NOT EXISTS complaint_number_sequences (
          calendar_year INT NOT NULL PRIMARY KEY,
          last_sequence INT NOT NULL DEFAULT -1,
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
      globalThis.__dmiComplaintTablesEnsured = true;
    })().catch((err) => {
      globalThis.__dmiComplaintTablesPromise = null;
      throw err;
    });
  }
  return globalThis.__dmiComplaintTablesPromise;
}

/**
 * Verify and return the authenticated server session (HMAC + MySQL user_sessions).
 */
export async function getVerifiedSession(request) {
  const verification = await verifyServerSession(request);
  return verification.ok ? verification.session : null;
}

/**
 * Authenticate Student strictly from verified dmi_session cookie and MySQL.
 */
export async function getAuthenticatedStudent(request) {
  const parsed = await getVerifiedSession(request);
  if (!parsed) {
    return {
      error: NextResponse.json(
        { ok: false, message: "Authentication required. Please sign in as Student." },
        { status: 401 }
      ),
    };
  }

  if (String(parsed.role || "").toLowerCase() !== "student") {
    return {
      error: NextResponse.json(
        { ok: false, message: "Forbidden: Student authorization required." },
        { status: 403 }
      ),
    };
  }

  const candidateId = String(parsed.studentId || parsed.id || "").trim();
  if (!candidateId) {
    return {
      error: NextResponse.json(
        { ok: false, message: "Invalid session. Please sign in again." },
        { status: 401 }
      ),
    };
  }

  const rows = await query(
    `SELECT s.*, u.email, u.account_status AS user_account_status
     FROM students s
     LEFT JOIN users u ON u.id = s.id
     WHERE s.id = ? OR s.student_id = ?
     LIMIT 1`,
    [candidateId, candidateId]
  );

  if (!rows || rows.length === 0) {
    return {
      error: NextResponse.json(
        { ok: false, message: "Student profile not found." },
        { status: 404 }
      ),
    };
  }

  return { student: rows[0], session: parsed };
}

/**
 * Validate and persist an uploaded complaint image (File/Blob or base64 data URL) to Cloudinary.
 */
export async function saveComplaintImage(input, prefix = "complaint", options = {}) {
  if (!input) return null;

  const maxMb = Number(options.maxMb || 5);
  const maxBytes = Math.max(1, maxMb) * 1024 * 1024;
  const allowWebp = !options.allowedFormats || String(options.allowedFormats).toUpperCase().includes("WEBP");

  let buffer;
  let mimeType;

  if (typeof input === "string") {
    const match = input.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,(.+)$/i);
    if (!match) {
      throw new Error(`Invalid image format. Only ${allowWebp ? "JPG, PNG, and WEBP" : "JPG and PNG"} images are allowed.`);
    }
    mimeType = match[1].toLowerCase();
    buffer = Buffer.from(match[2], "base64");
  } else if (typeof input === "object" && typeof input.arrayBuffer === "function") {
    mimeType = String(input.type || "").toLowerCase();
    if (!ALLOWED_IMAGE_MIMES[mimeType]) {
      throw new Error(`Invalid image type. Only ${allowWebp ? "JPG, PNG, and WEBP" : "JPG and PNG"} images are allowed.`);
    }
    const ab = await input.arrayBuffer();
    buffer = Buffer.from(ab);
  } else {
    throw new Error("Unsupported image upload payload.");
  }

  if (!ALLOWED_IMAGE_MIMES[mimeType] || (!allowWebp && mimeType === "image/webp")) {
    throw new Error(`Invalid image type. Only ${allowWebp ? "JPG, PNG, and WEBP" : "JPG and PNG"} images are allowed.`);
  }
  if (!buffer || buffer.length === 0) {
    throw new Error("Uploaded image file is empty.");
  }
  if (buffer.length > maxBytes) {
    throw new Error(`Image size exceeds the ${maxMb} MB limit.`);
  }

  const dimensions = getImageDimensions(buffer);
  if (!dimensions || !dimensions.width || !dimensions.height) {
    throw new Error("Invalid or corrupted image file content. Please upload a valid JPG, PNG, or WEBP image.");
  }

  const uploaded = await uploadComplaintImageToCloudinary(buffer, { prefix });

  return {
    fileUrl: uploaded.secureUrl,
    publicId: uploaded.publicId,
    mimeType,
    fileSize: uploaded.bytes || buffer.length,
  };
}

/**
 * Resolve the primary Warden assigned to the given hostel ('BOYS' | 'GIRLS').
 */
export async function assignWardenForHostel(hostelId) {
  const norm = String(hostelId || "").toUpperCase();
  let rows;
  if (norm === "BOYS" || norm === "GIRLS") {
    rows = await query(
      `SELECT id, name
       FROM users
       WHERE role = 'warden' AND (assigned_hostel = ? OR assigned_hostel = 'ALL')
       ORDER BY CASE WHEN assigned_hostel = ? THEN 0 ELSE 1 END, id ASC
       LIMIT 1`,
      [norm, norm]
    );
  } else {
    rows = await query(
      `SELECT id, name FROM users WHERE role = 'warden' ORDER BY id ASC LIMIT 1`
    );
  }
  return rows?.[0] || null;
}

/**
 * Format Complaint Number: C + YY + sequential number (min 2 digits, no upper truncation).
 * Examples: (2026, 0) -> C2600, (2026, 1) -> C2601, (2026, 99) -> C2699, (2026, 100) -> C26100.
 */
export function formatComplaintNumber(calendarYear, seq) {
  const yy = String(Number(calendarYear)).slice(-2).padStart(2, "0");
  const seqNum = Math.max(0, Math.floor(Number(seq) || 0));
  const seqStr = String(seqNum).padStart(2, "0");
  return `C${yy}${seqStr}`;
}

/**
 * Atomically generate the next unique complaint number inside an active MySQL transaction
 * using complaint_number_sequences (SELECT ... FOR UPDATE): C2600, C2601, ...
 */
export async function generateNextComplaintNumber(conn, calendarYear = null) {
  const targetYear =
    calendarYear != null
      ? Number(calendarYear)
      : Number(
          new Intl.DateTimeFormat("en-CA", {
            timeZone: "Asia/Kolkata",
            year: "numeric",
          }).format(new Date())
        );

  // Seed the year row outside the active transaction so concurrent FOR UPDATE locks never gap-lock
  await query(
    `INSERT IGNORE INTO complaint_number_sequences (calendar_year, last_sequence) VALUES (?, -1)`,
    [targetYear]
  );

  const [seqRows] = await conn.execute(
    `SELECT last_sequence FROM complaint_number_sequences WHERE calendar_year = ? FOR UPDATE`,
    [targetYear]
  );

  let nextSeq = Number(seqRows?.[0]?.last_sequence ?? -1) + 1;
  if (nextSeq < 0) nextSeq = 0;

  const yy = String(targetYear).slice(-2).padStart(2, "0");
  const prefix = `C${yy}`;
  const [existingRows] = await conn.execute(
    `SELECT complaint_number FROM hostel_complaints WHERE complaint_number LIKE ?`,
    [`${prefix}%`]
  );

  const usedSeqs = new Set();
  const pattern = new RegExp(`^C${yy}(\\d+)$`);
  for (const row of existingRows || []) {
    const match = String(row.complaint_number || "").match(pattern);
    if (match) {
      usedSeqs.add(Number(match[1]));
    }
  }
  while (usedSeqs.has(nextSeq)) {
    nextSeq += 1;
  }

  await conn.execute(
    `UPDATE complaint_number_sequences SET last_sequence = ? WHERE calendar_year = ?`,
    [nextSeq, targetYear]
  );

  return formatComplaintNumber(targetYear, nextSeq);
}

/**
 * Format a joined complaint DB row into a consistent API object.
 */
export function formatComplaintRow(r) {
  const hostelId = r.hostel_id || resolveStudentHostel(r);
  return {
    id: r.id,
    complaintNumber: r.complaint_number,
    complaint_number: r.complaint_number,
    studentId: r.student_id,
    student_id: r.student_id,
    studentName: r.student_name || null,
    regNo: r.reg_no || null,
    department: r.department || null,
    year: r.year || null,
    hostelId,
    hostelLabel: hostelId === "BOYS" ? "Boys Hostel" : hostelId === "GIRLS" ? "Girls Hostel" : "Unassigned",
    category: r.category,
    title: r.title,
    description: r.description,
    priority: r.priority,
    location: r.location,
    roomNumber: r.room_number || r.student_room_number || null,
    status: r.status,
    assignedWardenId: r.assigned_warden_id || null,
    assignedWardenName: r.assigned_warden_name || null,
    wardenRemarks: r.warden_remarks || null,
    resolutionDescription: r.resolution_description || null,
    rejectionReason: r.rejection_reason || null,
    reopenReason: r.reopen_reason || null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    resolvedAt: r.resolved_at || null,
  };
}
