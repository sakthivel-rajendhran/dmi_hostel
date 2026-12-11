import { after, NextResponse } from "next/server";
import { query, getPool } from "@/lib/db/mysql.js";
import { verifyPassword } from "@/lib/auth/password.js";
import { createUserSession, applySessionCookies } from "@/lib/auth/session.js";

const MAX_FAILED_LOGIN_ATTEMPTS = 15;

function getClientIp(request) {
  const vercelIp = request.headers.get("x-vercel-forwarded-for");
  if (vercelIp) return vercelIp.split(",")[0].trim();
  const realIp = request.headers.get("x-real-ip");
  if (realIp) return realIp.trim();
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return "unknown";
}

async function ensureAuthRateLimitsTable() {
  if (globalThis.__dmiAuthRateLimitsEnsured) return;
  if (!globalThis.__dmiAuthRateLimitsPromise) {
    globalThis.__dmiAuthRateLimitsPromise = query(`
      CREATE TABLE IF NOT EXISTS auth_rate_limits (
        rate_key VARCHAR(191) NOT NULL PRIMARY KEY,
        attempts INT NOT NULL DEFAULT 0,
        window_started_at DATETIME NOT NULL,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
      .then((r) => {
        globalThis.__dmiAuthRateLimitsEnsured = true;
        return r;
      })
      .catch((err) => {
        globalThis.__dmiAuthRateLimitsPromise = null;
        throw err;
      });
  }
  return globalThis.__dmiAuthRateLimitsPromise;
}

/**
 * Atomically checks and increments the login attempt counter inside a MySQL transaction
 * so concurrent brute-force requests cannot bypass the threshold via a TOCTOU race.
 */
async function acquireLoginAttemptSlot(key) {
  let conn = null;
  try {
    await ensureAuthRateLimitsTable();
    const safeKey = key.slice(0, 191);
    conn = await getPool().getConnection();
    await conn.beginTransaction();

    await conn.execute(
      `INSERT INTO auth_rate_limits (rate_key, attempts, window_started_at)
       VALUES (?, 1, NOW())
       ON DUPLICATE KEY UPDATE
         attempts = IF(window_started_at < DATE_SUB(NOW(), INTERVAL 5 MINUTE), 1, attempts + 1),
         window_started_at = IF(window_started_at < DATE_SUB(NOW(), INTERVAL 5 MINUTE), NOW(), window_started_at)`,
      [safeKey]
    );

    const [rows] = await conn.execute(
      `SELECT attempts FROM auth_rate_limits WHERE rate_key = ? LIMIT 1`,
      [safeKey]
    );
    await conn.commit();
    const attempts = Number(rows?.[0]?.attempts || 0);
    return { blocked: attempts > MAX_FAILED_LOGIN_ATTEMPTS };
  } catch {
    if (conn) await conn.rollback().catch(() => {});
    return { blocked: false };
  } finally {
    if (conn) conn.release();
  }
}

async function clearFailedLogin(key) {
  try {
    await ensureAuthRateLimitsTable();
    await query(`DELETE FROM auth_rate_limits WHERE rate_key = ?`, [key.slice(0, 191)]);
  } catch {
    // Non-fatal
  }
}

export async function POST(request) {
  try {
    const body = await request.json();
    const { identifier, password, rememberMe = true } = body || {};

    if (!identifier || !password) {
      return NextResponse.json(
        { ok: false, message: "Identifier and password are required." },
        { status: 400 }
      );
    }

    const cleanId = String(identifier).trim().toLowerCase();
    const cleanPass = String(password).trim();
    const rateKey = `${getClientIp(request)}:${cleanId}`;

    if ((await acquireLoginAttemptSlot(rateKey)).blocked) {
      return NextResponse.json(
        { ok: false, code: "RATE_LIMITED", message: "Too many failed login attempts. Please wait a few minutes and try again." },
        { status: 429 }
      );
    }

    // Query MySQL users table joining with students table
    const rows = await query(
      `SELECT
        u.id, u.email, u.password, u.role, u.name, u.phone, u.avatar_url,
        u.must_change_password, u.status, u.disable_reason,
        COALESCE(s.account_status, u.account_status, 'PENDING_WARDEN') AS account_status,
        s.student_id, s.reg_no, s.gender, s.department, s.programme, s.section,
        s.year, s.batch, s.floor, s.room_number, s.room_verified,
        s.guardian_name, s.guardian_phone, s.guardian_relation,
        s.father_name, s.father_phone, s.mother_name, s.mother_phone, s.dob,
        s.home_address, s.blood_group, s.photo_url, s.profile_completed,
        s.allocation_status,
        sp.department AS staff_department,
        sp.designation AS staff_designation,
        sp.assigned_years AS staff_assigned_years
      FROM users u
      LEFT JOIN students s ON s.id = u.id OR s.student_id = u.id
      LEFT JOIN staff_profiles sp ON sp.user_id = u.id
      WHERE LOWER(u.email) = ?
         OR LOWER(u.id) = ?
         OR (s.reg_no IS NOT NULL AND LOWER(s.reg_no) = ?)
         OR (s.student_id IS NOT NULL AND LOWER(s.student_id) = ?)
      LIMIT 1`,
      [cleanId, cleanId, cleanId, cleanId]
    );

    if (!rows || rows.length === 0) {
      return NextResponse.json(
        { ok: false, code: "NOT_FOUND", message: "Account not found in system." },
        { status: 404 }
      );
    }

    const user = rows[0];

    // Check account status directly from MySQL before any session creation
    if (user.role === "student") {
      const accStatus = (user.account_status || "").toUpperCase();

      if (accStatus === "PENDING_WARDEN" || accStatus === "PENDING") {
        return NextResponse.json(
          {
            ok: false,
            code: "PENDING_WARDEN",
            accountStatus: "PENDING_WARDEN",
            message: "Your registration is awaiting Warden approval. You cannot log in until your account is approved.",
          },
          { status: 403 }
        );
      }

      if (accStatus === "REJECTED") {
        return NextResponse.json(
          {
            ok: false,
            code: "REJECTED",
            accountStatus: "REJECTED",
            message: "Your registration has been rejected. Please contact the Hostel Administration.",
          },
          { status: 403 }
        );
      }

      if (accStatus === "INACTIVE" || user.status === "disabled" || user.status === "Disabled") {
        return NextResponse.json(
          {
            ok: false,
            code: "INACTIVE",
            accountStatus: "INACTIVE",
            message: "This account has been disabled. Please contact the Hostel Administration.",
          },
          { status: 403 }
        );
      }

      if (accStatus !== "APPROVED") {
        return NextResponse.json(
          {
            ok: false,
            code: "PENDING_WARDEN",
            accountStatus: "PENDING_WARDEN",
            message: "Your registration is awaiting Warden approval. You cannot log in until your account is approved.",
          },
          { status: 403 }
        );
      }
    } else {
      // Non-student accounts (warden, staff, hod, correspondent)
      if (user.status === "disabled" || user.status === "Disabled") {
        return NextResponse.json(
          {
            ok: false,
            code: "ACCOUNT_DISABLED",
            message: `This account has been disabled. Reason: ${user.disable_reason || "Administrative hold"}`,
          },
          { status: 403 }
        );
      }
    }

    // Strictly verify password against stored scrypt hash (no legacy plaintext/mock fallback)
    const isStoredValid = await verifyPassword(cleanPass, user.password);

    if (!isStoredValid) {
      return NextResponse.json(
        { ok: false, code: "INVALID_CREDENTIALS", message: "Invalid Email / Login ID or password." },
        { status: 401 }
      );
    }
    after(async () => {
      await clearFailedLogin(rateKey);
    });

    // Construct unified user session
    let parsedAssignedYears = null;
    if (user.staff_assigned_years) {
      try {
        parsedAssignedYears = typeof user.staff_assigned_years === "string"
          ? JSON.parse(user.staff_assigned_years)
          : user.staff_assigned_years;
      } catch {
        parsedAssignedYears = null;
      }
    }

    const userData = {
      id: user.id,
      studentId: user.student_id || user.id,
      name: user.name,
      gender: user.gender || null,
      email: user.email,
      role: user.role,
      phone: user.phone || "",
      department: user.department || user.staff_department || "CSE",
      designation: user.staff_designation || null,
      assignedYears: parsedAssignedYears,
      programme: user.programme || "B.Tech",
      section: user.section || "Section A",
      year: user.year || 1,
      batch: user.batch || "2023 – 2027",
      regNo: user.reg_no || "",
      floor: user.floor || null,
      roomNo: user.room_number || null,
      guardianName: user.guardian_name || "",
      guardianPhone: user.guardian_phone || "",
      guardianRelation: user.guardian_relation || "Father",
      fatherName: user.father_name || "",
      fatherPhone: user.father_phone || "",
      motherName: user.mother_name || "",
      motherPhone: user.mother_phone || "",
      address: user.home_address || "",
      bloodGroup: user.blood_group || "O+ve",
      dob: user.dob || "",
      photo: user.photo_url || user.avatar_url || null,
      photoUrl: user.photo_url || user.avatar_url || null,
      profileCompleted: Boolean(user.profile_completed),
      accountStatus: user.account_status || "APPROVED",
      allocationStatus: user.allocation_status || "waiting_for_warden",
      mustChangePassword: Boolean(user.must_change_password),
    };

    const cookiePayload = {
      id: user.id,
      studentId: user.student_id || user.id,
      role: user.role,
      name: user.name,
      department: user.department || user.staff_department || "CSE",
      assignedYears: parsedAssignedYears,
      accountStatus: user.account_status,
    };

    const sessionRecord = await createUserSession(request, cookiePayload);

    const session = {
      user: userData,
      role: user.role,
      mustChangePassword: Boolean(user.must_change_password),
      loginTime: new Date().toISOString(),
      expiresAt: sessionRecord.expiresAt,
    };

    const response = NextResponse.json({
      ok: true,
      data: session,
    });

    applySessionCookies(response, request, sessionRecord, rememberMe !== false);

    return response;
  } catch (err) {
    console.error("Login API error:", { code: err?.code, message: err?.message });
    const isConnErr = ["ECONNRESET", "ETIMEDOUT", "PROTOCOL_CONNECTION_LOST", "EPIPE", "ECONNREFUSED"].includes(err?.code);
    return NextResponse.json(
      {
        ok: false,
        code: isConnErr ? "DATABASE_UNAVAILABLE" : "DATABASE_ERROR",
        message: isConnErr
          ? "Database connection timed out. Please try again in a moment."
          : "Database connection failed during login.",
      },
      { status: isConnErr ? 503 : 500 }
    );
  }
}
