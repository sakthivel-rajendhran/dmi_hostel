import { NextResponse } from "next/server";
import { query } from "@/lib/db/mysql.js";
import { getImageDimensions } from "@/lib/utils/image-dimensions.js";
import {
  STUDENT_PROFILE_FOLDER,
  isCloudinaryConfigured,
  getStudentPublicIdPrefix,
  extractCloudinaryPublicId,
  uploadStudentProfileToCloudinary,
  deleteCloudinaryAsset,
} from "@/lib/server/cloudinary.js";

const MAX_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_MIMES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);

// Prevent concurrent uploads for the same student profile on the server
const activeUploads = new Set();

function getAuthenticatedStudentSession(request) {
  const sessionCookie = request.cookies.get("dmi_session")?.value;
  if (!sessionCookie) return null;
  try {
    const parsed = JSON.parse(sessionCookie);
    if (!parsed?.id) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function resolveAuthenticatedStudent(request) {
  const sessionUser = getAuthenticatedStudentSession(request);
  if (!sessionUser) {
    return {
      ok: false,
      status: 401,
      message: "Authentication required. Please log in as a student.",
    };
  }

  if (String(sessionUser.role || "").toLowerCase() !== "student") {
    return {
      ok: false,
      status: 403,
      message: "Only students can upload or update a student profile photo.",
    };
  }

  const candidateId = String(sessionUser.studentId || sessionUser.id).trim();
  const rows = await query(
    "SELECT id, student_id, photo_url FROM students WHERE id = ? OR student_id = ? LIMIT 1",
    [candidateId, candidateId]
  );

  if (!rows || rows.length === 0) {
    return {
      ok: false,
      status: 404,
      message: "Authenticated student record was not found.",
    };
  }

  return {
    ok: true,
    sessionUser,
    student: rows[0],
    canonicalStudentId: rows[0].student_id || rows[0].id,
  };
}

function isOwnedStudentCloudinaryAsset(publicId, canonicalStudentId) {
  if (!publicId || !canonicalStudentId) return false;
  const expectedPrefix = `${STUDENT_PROFILE_FOLDER}/${getStudentPublicIdPrefix(canonicalStudentId)}`;
  return publicId.startsWith(expectedPrefix);
}

export async function POST(request) {
  let lockKey = null;

  try {
    // 1. Authenticate strictly from server-side dmi_session cookie
    const auth = await resolveAuthenticatedStudent(request);
    if (!auth.ok) {
      return NextResponse.json(
        { ok: false, message: auth.message },
        { status: auth.status }
      );
    }

    const { student, canonicalStudentId } = auth;
    lockKey = canonicalStudentId;

    // Prevent simultaneous uploads for the same student profile
    if (activeUploads.has(lockKey)) {
      return NextResponse.json(
        { ok: false, message: "A profile photo upload is already in progress. Please wait." },
        { status: 409 }
      );
    }
    activeUploads.add(lockKey);

    // 2. Parse multipart form-data
    const contentType = request.headers.get("content-type") || "";
    if (!contentType.includes("multipart/form-data")) {
      return NextResponse.json(
        { ok: false, message: "Content-Type must be multipart/form-data." },
        { status: 400 }
      );
    }

    const formData = await request.formData();
    const file = formData.get("file") || formData.get("photo");
    const suppliedStudentId = formData.get("studentId");

    // Never trust client-supplied studentId to update another student's profile
    if (suppliedStudentId) {
      const cleanSupplied = String(suppliedStudentId).trim();
      if (cleanSupplied !== student.id && cleanSupplied !== student.student_id) {
        return NextResponse.json(
          { ok: false, message: "Forbidden: You can only upload your own profile photo." },
          { status: 403 }
        );
      }
    }

    if (!file || typeof file === "string") {
      return NextResponse.json(
        { ok: false, message: "No image file provided." },
        { status: 400 }
      );
    }

    // 3. Validate MIME type & file size (<= 5 MB)
    const mime = String(file.type || "").toLowerCase();
    if (!ALLOWED_MIMES.has(mime)) {
      return NextResponse.json(
        { ok: false, message: "Invalid file format. Only JPEG, JPG, PNG, and WEBP images are allowed." },
        { status: 400 }
      );
    }

    if (file.size > MAX_BYTES) {
      return NextResponse.json(
        { ok: false, message: "Image size must be 5 MB or less. Please select another image." },
        { status: 400 }
      );
    }

    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);

    if (buffer.length === 0 || buffer.length > MAX_BYTES) {
      return NextResponse.json(
        { ok: false, message: "Image size must be between 1 byte and 5 MB." },
        { status: 400 }
      );
    }

    // 4. Validate actual image content (magic bytes / header dimensions)
    const dimensions = getImageDimensions(buffer);
    if (!dimensions || !dimensions.width || !dimensions.height) {
      return NextResponse.json(
        { ok: false, message: "Invalid or corrupted image file content. Please upload a valid JPEG, PNG, or WEBP image." },
        { status: 400 }
      );
    }

    if (!isCloudinaryConfigured()) {
      return NextResponse.json(
        {
          ok: false,
          message: "Cloudinary storage is not configured on the server.",
        },
        { status: 500 }
      );
    }

    const oldPhotoUrl = student.photo_url || null;
    const oldPublicId = extractCloudinaryPublicId(oldPhotoUrl);

    // 5. Upload new image to Cloudinary
    let uploadResult;
    try {
      uploadResult = await uploadStudentProfileToCloudinary(buffer, {
        studentId: canonicalStudentId,
      });
    } catch (cloudErr) {
      console.error("[API student/photo] Cloudinary upload error:", cloudErr);
      return NextResponse.json(
        { ok: false, message: cloudErr?.message || "Failed to upload image to Cloudinary." },
        { status: 502 }
      );
    }

    // 6. Save Cloudinary secure_url in MySQL (rollback new Cloudinary asset if DB fails)
    try {
      const updateResult = await query(
        "UPDATE students SET photo_url = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [uploadResult.secureUrl, student.id]
      );

      if (!updateResult || updateResult.affectedRows === 0) {
        throw new Error("MySQL student profile update affected 0 rows.");
      }

      await query(
        "UPDATE users SET avatar_url = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? OR id = ?",
        [uploadResult.secureUrl, student.id, canonicalStudentId]
      );
    } catch (dbErr) {
      console.error("[API student/photo] MySQL update failed, rolling back new Cloudinary asset:", dbErr);
      await deleteCloudinaryAsset(uploadResult.publicId);
      return NextResponse.json(
        { ok: false, message: "Failed to save profile photo URL to database. Existing photo was preserved." },
        { status: 500 }
      );
    }

    // 7. Delete old Cloudinary asset ONLY after upload & MySQL update succeed, and only if owned by this student
    if (
      oldPublicId &&
      oldPublicId !== uploadResult.publicId &&
      isOwnedStudentCloudinaryAsset(oldPublicId, canonicalStudentId)
    ) {
      await deleteCloudinaryAsset(oldPublicId);
    }

    return NextResponse.json({
      ok: true,
      url: uploadResult.secureUrl,
      photoUrl: uploadResult.secureUrl,
      publicId: uploadResult.publicId,
      format: uploadResult.format,
      size: uploadResult.bytes,
      width: uploadResult.width,
      height: uploadResult.height,
      mime,
    });
  } catch (error) {
    console.error("Profile photo upload error:", error);
    return NextResponse.json(
      { ok: false, message: error.message || "Failed to upload photo." },
      { status: 500 }
    );
  } finally {
    if (lockKey) {
      activeUploads.delete(lockKey);
    }
  }
}

export async function DELETE(request) {
  try {
    const auth = await resolveAuthenticatedStudent(request);
    if (!auth.ok) {
      return NextResponse.json(
        { ok: false, message: auth.message },
        { status: auth.status }
      );
    }

    const { student, canonicalStudentId } = auth;
    const oldPublicId = extractCloudinaryPublicId(student.photo_url);

    await query(
      "UPDATE students SET photo_url = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [student.id]
    );
    await query(
      "UPDATE users SET avatar_url = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ? OR id = ?",
      [student.id, canonicalStudentId]
    );

    if (oldPublicId && isOwnedStudentCloudinaryAsset(oldPublicId, canonicalStudentId)) {
      await deleteCloudinaryAsset(oldPublicId);
    }

    return NextResponse.json({
      ok: true,
      message: "Profile photo removed successfully.",
    });
  } catch (error) {
    console.error("Profile photo delete error:", error);
    return NextResponse.json(
      { ok: false, message: error.message || "Failed to delete photo." },
      { status: 500 }
    );
  }
}
