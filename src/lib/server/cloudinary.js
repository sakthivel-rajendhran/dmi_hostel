import crypto from "node:crypto";
import { v2 as cloudinary } from "cloudinary";

function configureCloudinary() {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true,
  });
}

export const STUDENT_PROFILE_FOLDER = "hostel-management/student-profiles";
export const COMPLAINT_IMAGE_FOLDER = "hostel-management/complaints";

/**
 * Check if Cloudinary credentials are configured and non-placeholder.
 */
export function isCloudinaryConfigured() {
  const name = (process.env.CLOUDINARY_CLOUD_NAME || "").trim();
  const key = (process.env.CLOUDINARY_API_KEY || "").trim();
  const secret = (process.env.CLOUDINARY_API_SECRET || "").trim();

  return Boolean(
    name &&
      key &&
      secret &&
      !name.startsWith("your_") &&
      !key.startsWith("your_") &&
      !secret.startsWith("your_")
  );
}

/**
 * Build a predictable, student-scoped public_id prefix.
 */
export function getStudentPublicIdPrefix(studentId) {
  const safeId = String(studentId || "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "_");
  return `student-${safeId}`;
}

/**
 * Extract the Cloudinary public_id from a Cloudinary secure_url.
 * Returns null for non-Cloudinary URLs or URLs outside our folder.
 */
export function extractCloudinaryPublicId(url) {
  if (!url || typeof url !== "string") return null;
  if (!url.includes("res.cloudinary.com") || !url.includes("/upload/")) {
    return null;
  }

  try {
    const parsed = new URL(url);
    const uploadIdx = parsed.pathname.indexOf("/upload/");
    if (uploadIdx === -1) return null;

    let afterUpload = parsed.pathname.slice(uploadIdx + "/upload/".length);
    // Strip optional transformation segments and version segment (e.g. v1733390000/)
    const parts = afterUpload.split("/").filter(Boolean);
    const versionIdx = parts.findIndex((p) => /^v\d+$/.test(p));
    const assetParts = versionIdx !== -1 ? parts.slice(versionIdx + 1) : parts;
    if (assetParts.length === 0) return null;

    const joined = assetParts.join("/");
    // Remove file extension from last segment
    return joined.replace(/\.[^/.]+$/, "");
  } catch {
    return null;
  }
}

/**
 * Upload a validated student profile image buffer to Cloudinary.
 *
 * @param {Buffer} buffer
 * @param {{ studentId: string }} options
 * @returns {Promise<{ secureUrl: string, publicId: string, format: string, bytes: number, width: number, height: number }>}
 */
export function uploadStudentProfileToCloudinary(buffer, { studentId }) {
  return new Promise((resolve, reject) => {
    if (!isCloudinaryConfigured()) {
      return reject(
        new Error(
          "Cloudinary is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET."
        )
      );
    }

    configureCloudinary();

    const prefix = getStudentPublicIdPrefix(studentId);
    const publicId = `${prefix}-${Date.now()}`;

    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder: STUDENT_PROFILE_FOLDER,
        public_id: publicId,
        resource_type: "image",
        allowed_formats: ["jpg", "jpeg", "png", "webp"],
        transformation: [
          { width: 800, height: 800, crop: "limit" },
          { quality: "auto", fetch_format: "auto" },
        ],
      },
      (error, result) => {
        if (error || !result?.secure_url) {
          return reject(error || new Error("Cloudinary upload did not return a secure URL."));
        }
        resolve({
          secureUrl: result.secure_url,
          publicId: result.public_id,
          format: result.format || "webp",
          bytes: result.bytes || buffer.length,
          width: result.width || 0,
          height: result.height || 0,
        });
      }
    );

    uploadStream.end(buffer);
  });
}

/**
 * Upload a validated complaint image buffer to Cloudinary.
 *
 * @param {Buffer} buffer
 * @param {{ prefix?: string }} options
 * @returns {Promise<{ secureUrl: string, publicId: string, format: string, bytes: number, width: number, height: number }>}
 */
export function uploadComplaintImageToCloudinary(buffer, { prefix = "complaint" } = {}) {
  return new Promise((resolve, reject) => {
    if (!isCloudinaryConfigured()) {
      return reject(
        new Error(
          "Cloudinary is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET."
        )
      );
    }

    configureCloudinary();

    const safePrefix = String(prefix || "complaint").replace(/[^a-zA-Z0-9_-]/g, "_");
    const publicId = `${safePrefix}-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;

    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder: COMPLAINT_IMAGE_FOLDER,
        public_id: publicId,
        resource_type: "image",
        allowed_formats: ["jpg", "jpeg", "png", "webp"],
        transformation: [
          { width: 1200, height: 1200, crop: "limit" },
          { quality: "auto", fetch_format: "auto" },
        ],
      },
      (error, result) => {
        if (error || !result?.secure_url) {
          return reject(error || new Error("Cloudinary upload did not return a secure URL."));
        }
        resolve({
          secureUrl: result.secure_url,
          publicId: result.public_id,
          format: result.format || "webp",
          bytes: result.bytes || buffer.length,
          width: result.width || 0,
          height: result.height || 0,
        });
      }
    );

    uploadStream.end(buffer);
  });
}

/**
 * Delete a Cloudinary asset by public_id.
 */
export async function deleteCloudinaryAsset(publicId) {
  if (!publicId || !isCloudinaryConfigured()) return null;
  try {
    configureCloudinary();
    return await cloudinary.uploader.destroy(publicId, { resource_type: "image" });
  } catch (err) {
    console.error(`[CLOUDINARY] Failed to delete asset "${publicId}":`, err.message);
    return null;
  }
}
