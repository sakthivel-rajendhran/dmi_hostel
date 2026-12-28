import { NextResponse } from "next/server";
import { query } from "@/lib/db/mysql.js";
import {
  verifyServerSession,
  isHttpsRequest,
  SESSION_MAX_AGE_SECONDS,
} from "@/lib/auth/session.js";

const NAME_MIN_LENGTH = 2;
const NAME_MAX_LENGTH = 80;

/**
 * Resolve and verify the authenticated Warden solely from the server-side session cookie
 * and MySQL users table. Never trusts browser-supplied user IDs.
 */
async function getAuthenticatedWarden(request) {
  const verification = await verifyServerSession(request);
  if (!verification.ok) {
    return {
      error: NextResponse.json(
        { ok: false, message: verification.message || "Authentication required. Please sign in again." },
        { status: verification.status || 401 }
      ),
    };
  }

  const parsedSession = verification.session;
  const sessionUserId = parsedSession?.id ? String(parsedSession.id).trim() : "";
  if (!sessionUserId) {
    return {
      error: NextResponse.json(
        { ok: false, message: "Invalid session. Please sign in again." },
        { status: 401 }
      ),
    };
  }

  if (String(parsedSession.role || "").toLowerCase() !== "warden") {
    return {
      error: NextResponse.json(
        { ok: false, message: "Access denied. Warden role required." },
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
      }
    : (
        await query(
          `SELECT id, name, email, role
           FROM users
           WHERE id = ? AND role = 'warden'
           LIMIT 1`,
          [sessionUserId]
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

  return { session: parsedSession, warden };
}

function validateWardenName(rawName) {
  if (typeof rawName !== "string") {
    return { valid: false, message: "Name is required." };
  }

  const cleanName = rawName.trim().replace(/\s+/g, " ");
  if (!cleanName) {
    return { valid: false, message: "Name cannot be empty." };
  }
  if (cleanName.length < NAME_MIN_LENGTH) {
    return {
      valid: false,
      message: `Name must be at least ${NAME_MIN_LENGTH} characters long.`,
    };
  }
  if (cleanName.length > NAME_MAX_LENGTH) {
    return {
      valid: false,
      message: `Name must not exceed ${NAME_MAX_LENGTH} characters.`,
    };
  }
  if (/[\x00-\x1F\x7F]/.test(cleanName) || !/[a-zA-Z\p{L}]/u.test(cleanName)) {
    return {
      valid: false,
      message: "Please enter a valid name containing letters.",
    };
  }

  return { valid: true, cleanName };
}

/**
 * GET /api/warden/profile
 * Returns the authenticated Warden's profile name from MySQL.
 */
export async function GET(request) {
  try {
    const auth = await getAuthenticatedWarden(request);
    if (auth.error) return auth.error;

    return NextResponse.json({
      ok: true,
      data: {
        id: auth.warden.id,
        name: auth.warden.name,
        email: auth.warden.email || null,
        role: auth.warden.role,
      },
    });
  } catch (err) {
    console.error("GET /api/warden/profile error:", {
      code: err?.code,
      message: err?.message,
    });
    return NextResponse.json(
      { ok: false, message: "Failed to load Warden profile." },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/warden/profile
 * Updates ONLY the authenticated Warden's own name in MySQL.
 */
export async function PUT(request) {
  try {
    const auth = await getAuthenticatedWarden(request);
    if (auth.error) return auth.error;

    const body = await request.json().catch(() => null);
    const validation = validateWardenName(body?.name);
    if (!validation.valid) {
      return NextResponse.json(
        { ok: false, message: validation.message },
        { status: 400 }
      );
    }

    const { cleanName } = validation;

    const updateResult = await query(
      `UPDATE users
       SET name = ?
       WHERE id = ? AND role = 'warden'`,
      [cleanName, auth.warden.id]
    );

    if (!updateResult || updateResult.affectedRows === 0) {
      return NextResponse.json(
        { ok: false, message: "Warden account could not be updated." },
        { status: 404 }
      );
    }

    const updatedRows = await query(
      `SELECT id, name, email, role
       FROM users
       WHERE id = ? AND role = 'warden'
       LIMIT 1`,
      [auth.warden.id]
    );

    const updated = updatedRows?.[0] || {
      id: auth.warden.id,
      name: cleanName,
      email: auth.warden.email,
      role: auth.warden.role,
    };

    const response = NextResponse.json({
      ok: true,
      message: "Profile name updated successfully.",
      data: {
        id: updated.id,
        name: updated.name,
        email: updated.email || null,
        role: updated.role,
      },
    });

    // Keep server-readable session cookie name synchronized on refresh while preserving secure/HttpOnly/persistent flags
    response.cookies.set(
      "dmi_session",
      JSON.stringify({
        ...auth.session,
        name: updated.name,
      }),
      {
        path: "/",
        httpOnly: true,
        sameSite: "lax",
        secure: isHttpsRequest(request),
        maxAge: SESSION_MAX_AGE_SECONDS,
        expires: new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000),
      }
    );

    return response;
  } catch (err) {
    console.error("PUT /api/warden/profile error:", {
      code: err?.code,
      message: err?.message,
    });
    return NextResponse.json(
      { ok: false, message: "Failed to update Warden profile." },
      { status: 500 }
    );
  }
}
