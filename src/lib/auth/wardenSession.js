import { NextResponse } from "next/server";
import { query } from "@/lib/db/mysql.js";
import { verifyServerSession } from "@/lib/auth/session.js";

/**
 * Normalize hostel assignment string into 'BOYS' | 'GIRLS' | 'ALL'.
 * @param {string} raw
 * @returns {'BOYS'|'GIRLS'|'ALL'}
 */
export function normalizeHostelScope(raw) {
  const val = String(raw || "").trim().toUpperCase();
  if (val === "BOYS" || val === "BOYS_HOSTEL" || val === "BOY") return "BOYS";
  if (val === "GIRLS" || val === "GIRLS_HOSTEL" || val === "GIRL") return "GIRLS";
  return "ALL";
}

/**
 * Resolve student hostel assignment from hostel_type or gender.
 * @param {object} studentRow
 * @returns {'BOYS'|'GIRLS'|'UNASSIGNED'}
 */
export function resolveStudentHostel(studentRow) {
  const explicit = String(studentRow?.hostel_type || "").trim().toUpperCase();
  if (explicit === "BOYS" || explicit === "BOYS_HOSTEL") return "BOYS";
  if (explicit === "GIRLS" || explicit === "GIRLS_HOSTEL") return "GIRLS";

  const gender = String(studentRow?.gender || "").trim().toLowerCase();
  if (gender === "female" || gender === "f" || gender === "girl" || gender === "girls") {
    return "GIRLS";
  }
  if (gender === "male" || gender === "m" || gender === "boy" || gender === "boys") {
    return "BOYS";
  }
  return "UNASSIGNED";
}

/**
 * Format hostel code for display.
 * @param {string} hostelType
 * @returns {string}
 */
export function formatHostelLabel(hostelType) {
  const norm = String(hostelType || "").trim().toUpperCase();
  if (norm === "BOYS" || norm === "BOYS_HOSTEL") return "Boys Hostel";
  if (norm === "GIRLS" || norm === "GIRLS_HOSTEL") return "Girls Hostel";
  return "Unassigned";
}

/**
 * Check if a Warden with `wardenScope` can manage a student in `studentHostel`.
 * @param {'BOYS'|'GIRLS'|'ALL'} wardenScope
 * @param {'BOYS'|'GIRLS'|'UNASSIGNED'} studentHostel
 * @returns {boolean}
 */
export function canWardenManageHostel(wardenScope, studentHostel) {
  if (wardenScope === "ALL") return true;
  if (wardenScope === "BOYS") return studentHostel === "BOYS";
  if (wardenScope === "GIRLS") return studentHostel === "GIRLS";
  return false;
}

/**
 * Authenticate Warden strictly from the server-side dmi_session cookie and MySQL.
 * Never trusts browser-supplied wardenId or hostel assignment.
 *
 * @param {Request} request
 * @returns {Promise<{ warden?: object, session?: object, wardenScope?: 'BOYS'|'GIRLS'|'ALL', error?: NextResponse }>}
 */
export async function getAuthenticatedWarden(request) {
  const verification = await verifyServerSession(request);
  if (!verification.ok) {
    return {
      error: NextResponse.json(
        { ok: false, code: verification.code, message: verification.message || "Authentication required. Please sign in as Warden." },
        { status: verification.status || 401 }
      ),
    };
  }

  const parsed = verification.session;
  const userId = parsed?.id ? String(parsed.id).trim() : "";
  if (!userId) {
    return {
      error: NextResponse.json(
        { ok: false, message: "Invalid session. Please sign in again." },
        { status: 401 }
      ),
    };
  }

  if (String(parsed.role || "").toLowerCase() !== "warden") {
    return {
      error: NextResponse.json(
        { ok: false, message: "Forbidden: Warden authorization required." },
        { status: 403 }
      ),
    };
  }

  const warden = verification.user
    ? {
        id: verification.user.id,
        name: verification.user.name,
        email: verification.user.email,
        role: verification.user.role,
        assigned_hostel: verification.user.assigned_hostel,
      }
    : (
        await query(
          `SELECT id, name, email, role, assigned_hostel
           FROM users
           WHERE id = ? AND role = 'warden'
           LIMIT 1`,
          [userId]
        )
      )?.[0];

  if (!warden) {
    return {
      error: NextResponse.json(
        { ok: false, message: "Warden account not found." },
        { status: 404 }
      ),
    };
  }

  const wardenScope = normalizeHostelScope(warden.assigned_hostel);
  return { warden, session: parsed, wardenScope };
}
