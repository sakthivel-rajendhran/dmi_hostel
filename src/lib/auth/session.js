import crypto from "crypto";
import { query } from "@/lib/db/mysql.js";

export const SESSION_MAX_AGE_SECONDS = 400 * 24 * 60 * 60; // 400 days (browser max persistent cookie lifetime; refreshed on session checks)
export const SESSION_MAX_AGE_MS = SESSION_MAX_AGE_SECONDS * 1000;
const PERSISTENT_EXP_MARKER = "persistent";
const SLIDING_RENEWAL_THRESHOLD_MS = 60 * 60 * 1000; // Update last_seen_at at most once per hour

function getSessionSecret() {
  return (
    process.env.SESSION_SECRET ||
    process.env.GATE_SIGNING_SECRET ||
    "dmi-hostel-session-hmac-secret"
  );
}

export function isHttpsRequest(request) {
  const proto = request?.headers?.get?.("x-forwarded-proto") || "";
  if (proto.toLowerCase().includes("https")) return true;
  if (typeof request?.url === "string" && request.url.startsWith("https://")) return true;
  return process.env.NODE_ENV === "production" && !String(request?.url || "").includes("127.0.0.1") && !String(request?.url || "").includes("localhost");
}

export async function ensureUserSessionsTable() {
  if (globalThis.__dmiUserSessionsEnsured) return;
  if (!globalThis.__dmiUserSessionsPromise) {
    globalThis.__dmiUserSessionsPromise = query(`
      CREATE TABLE IF NOT EXISTS user_sessions (
        id VARCHAR(64) NOT NULL PRIMARY KEY,
        user_id VARCHAR(64) NOT NULL,
        role VARCHAR(32) NOT NULL,
        token_hash CHAR(64) NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        last_seen_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        expires_at DATETIME NULL DEFAULT NULL,
        absolute_expires_at DATETIME NULL DEFAULT NULL,
        revoked_at DATETIME NULL DEFAULT NULL,
        user_agent VARCHAR(255) NULL,
        INDEX idx_us_user_active (user_id, revoked_at, expires_at),
        INDEX idx_us_expires (expires_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
      .then((res) => {
        globalThis.__dmiUserSessionsEnsured = true;
        return res;
      })
      .catch((err) => {
        globalThis.__dmiUserSessionsPromise = null;
        throw err;
      });
  }
  return globalThis.__dmiUserSessionsPromise;
}

export function signSessionToken({ sid, id, role, exp }) {
  const payload = `${sid}.${id}.${String(role || "").toLowerCase()}.${exp}`;
  return crypto
    .createHmac("sha256", getSessionSecret())
    .update(payload)
    .digest("hex");
}

export function verifySessionSignature({ sid, id, role, exp, sig }) {
  if (!sid || !id || !role || !exp || !sig) return false;
  const expected = signSessionToken({ sid, id, role, exp });
  try {
    const a = Buffer.from(String(sig), "hex");
    const b = Buffer.from(expected, "hex");
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function parseSessionCookie(request) {
  const raw = request.cookies.get("dmi_session")?.value;
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    try {
      return JSON.parse(decodeURIComponent(raw));
    } catch {
      return null;
    }
  }
}

export async function createUserSession(request, cookiePayload) {
  await ensureUserSessionsTable();
  const sid = `SES-${crypto.randomBytes(24).toString("hex")}`;
  const exp = PERSISTENT_EXP_MARKER;
  const sig = signSessionToken({
    sid,
    id: cookiePayload.id,
    role: cookiePayload.role,
    exp,
  });
  const tokenHash = crypto.createHash("sha256").update(sig).digest("hex");
  const userAgent = String(request?.headers?.get?.("user-agent") || "").slice(0, 250);

  await query(
    `INSERT INTO user_sessions (id, user_id, role, token_hash, expires_at, absolute_expires_at, user_agent)
     VALUES (?, ?, ?, ?, NULL, NULL, ?)`,
    [sid, String(cookiePayload.id), String(cookiePayload.role), tokenHash, userAgent]
  );

  return {
    sid,
    exp,
    sig,
    expiresAt: null,
    payload: { ...cookiePayload, sid, exp },
  };
}

export function applySessionCookies(response, request, sessionRecord) {
  const secure = isHttpsRequest(request);
  const expiresDate = new Date(Date.now() + SESSION_MAX_AGE_MS);
  const baseOptions = {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure,
    maxAge: SESSION_MAX_AGE_SECONDS,
    expires: expiresDate,
  };

  response.cookies.set("dmi_session", JSON.stringify(sessionRecord.payload), baseOptions);
  response.cookies.set("dmi_session_sig", sessionRecord.sig, baseOptions);
}

export function clearSessionCookies(response, request) {
  const secure = isHttpsRequest(request);
  const clearOpts = {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure,
    maxAge: 0,
  };
  response.cookies.set("dmi_session", "", clearOpts);
  response.cookies.set("dmi_session_sig", "", clearOpts);
}

export async function revokeSessionById(sid) {
  if (!sid) return;
  const cache = globalThis.__dmiSessionVerifyCache;
  if (cache) {
    for (const key of cache.keys()) {
      if (key.startsWith(`${sid}:`)) cache.delete(key);
    }
  }
  await ensureUserSessionsTable();
  await query(
    `UPDATE user_sessions SET revoked_at = NOW() WHERE id = ? AND revoked_at IS NULL`,
    [String(sid)]
  ).catch(() => {});
}

export async function revokeAllUserSessions(userId) {
  if (!userId) return;
  const cache = globalThis.__dmiSessionVerifyCache;
  if (cache) {
    const suffix = `:${userId}`;
    for (const key of cache.keys()) {
      if (key.endsWith(suffix)) cache.delete(key);
    }
  }
  await ensureUserSessionsTable();
  await query(
    `UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = ? AND revoked_at IS NULL`,
    [String(userId)]
  ).catch(() => {});
}

const SESSION_VERIFY_CACHE_TTL_MS = 15 * 1000;

export async function verifyServerSession(request, { bypassCache = false } = {}) {
  const parsed = parseSessionCookie(request);
  if (!parsed?.id || !parsed?.role) {
    return { ok: false, status: 401, code: "UNAUTHENTICATED", message: "Authentication required." };
  }

  // Require signed session id + HMAC signature + active MySQL user_sessions record
  const sig = request.cookies.get("dmi_session_sig")?.value;
  if (!parsed.sid || !parsed.exp || !sig) {
    return { ok: false, status: 401, code: "INVALID_SESSION", message: "Invalid or unsigned session. Please sign in again." };
  }

  if (!verifySessionSignature({ sid: parsed.sid, id: parsed.id, role: parsed.role, exp: parsed.exp, sig })) {
    return { ok: false, status: 401, code: "INVALID_SESSION", message: "Invalid session signature." };
  }

  const cacheKey = `${parsed.sid}:${parsed.id}`;
  if (!bypassCache) {
    const cache = globalThis.__dmiSessionVerifyCache;
    const cached = cache?.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return {
        ok: true,
        session: parsed,
        user: cached.user,
      };
    }
  }

  await ensureUserSessionsTable();
  const sessionRows = await query(
    `SELECT us.id, us.user_id, us.role, us.last_seen_at, us.revoked_at,
            u.name, u.email, u.assigned_hostel,
            u.status AS user_status, u.account_status AS user_account_status,
            s.account_status AS student_account_status
     FROM user_sessions us
     INNER JOIN users u ON u.id = us.user_id
     LEFT JOIN students s ON s.id = u.id
     WHERE us.id = ? AND us.user_id = ?
     LIMIT 1`,
    [String(parsed.sid), String(parsed.id)]
  );

  if (!sessionRows || sessionRows.length === 0) {
    return { ok: false, status: 401, code: "SESSION_NOT_FOUND", message: "Session not found." };
  }

  const sRow = sessionRows[0];
  if (sRow.revoked_at) {
    globalThis.__dmiSessionVerifyCache?.delete(cacheKey);
    return { ok: false, status: 401, code: "SESSION_EXPIRED", message: "Session has been revoked." };
  }

  const userStatus = String(sRow.user_status || "active").trim().toLowerCase();
  if (userStatus === "disabled" || userStatus === "suspended" || userStatus === "inactive") {
    globalThis.__dmiSessionVerifyCache?.delete(cacheKey);
    return { ok: false, status: 401, code: "ACCOUNT_UNAUTHORIZED", message: "Account is no longer active." };
  }

  if (String(sRow.role || "").trim().toLowerCase() === "student") {
    const accStatus = String(sRow.student_account_status || sRow.user_account_status || "").trim().toUpperCase();
    if (accStatus !== "APPROVED") {
      globalThis.__dmiSessionVerifyCache?.delete(cacheKey);
      return { ok: false, status: 401, code: "ACCOUNT_UNAUTHORIZED", message: "Account is not approved." };
    }
  }

  // Update last_seen_at periodically (no fixed session expiration)
  const now = Date.now();
  const lastSeenMs = new Date(sRow.last_seen_at || 0).getTime();
  if (now - lastSeenMs > SLIDING_RENEWAL_THRESHOLD_MS) {
    query(
      `UPDATE user_sessions
       SET last_seen_at = NOW(),
           expires_at = NULL,
           absolute_expires_at = NULL
       WHERE id = ? AND revoked_at IS NULL`,
      [String(parsed.sid)]
    ).catch(() => {});
  }

  const verifiedUser = {
    id: sRow.user_id,
    name: sRow.name,
    email: sRow.email,
    role: sRow.role,
    assigned_hostel: sRow.assigned_hostel,
  };

  if (!globalThis.__dmiSessionVerifyCache) {
    globalThis.__dmiSessionVerifyCache = new Map();
  }
  if (globalThis.__dmiSessionVerifyCache.size > 500) {
    globalThis.__dmiSessionVerifyCache.clear();
  }
  globalThis.__dmiSessionVerifyCache.set(cacheKey, {
    user: verifiedUser,
    expiresAt: now + SESSION_VERIFY_CACHE_TTL_MS,
  });

  return {
    ok: true,
    session: parsed,
    user: verifiedUser,
  };
}
