import crypto from "crypto";
import { query } from "@/lib/db/mysql.js";

export const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60; // 7 days
export const SESSION_MAX_AGE_MS = SESSION_MAX_AGE_SECONDS * 1000;
const SLIDING_RENEWAL_THRESHOLD_MS = 60 * 60 * 1000; // Renew at most once per hour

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
        expires_at DATETIME NOT NULL,
        absolute_expires_at DATETIME NOT NULL,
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
  const exp = Date.now() + SESSION_MAX_AGE_MS;
  const expiresAtDate = new Date(exp);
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
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [sid, String(cookiePayload.id), String(cookiePayload.role), tokenHash, expiresAtDate, expiresAtDate, userAgent]
  );

  return {
    sid,
    exp,
    sig,
    expiresAt: expiresAtDate.toISOString(),
    payload: { ...cookiePayload, sid, exp },
  };
}

export function applySessionCookies(response, request, sessionRecord) {
  const secure = isHttpsRequest(request);
  const expiresDate = new Date(
    sessionRecord?.exp ? Number(sessionRecord.exp) : Date.now() + SESSION_MAX_AGE_MS
  );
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
  await ensureUserSessionsTable();
  await query(
    `UPDATE user_sessions SET revoked_at = NOW() WHERE id = ? AND revoked_at IS NULL`,
    [String(sid)]
  ).catch(() => {});
}

export async function revokeAllUserSessions(userId) {
  if (!userId) return;
  await ensureUserSessionsTable();
  await query(
    `UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = ? AND revoked_at IS NULL`,
    [String(userId)]
  ).catch(() => {});
}

export async function verifyServerSession(request) {
  const parsed = parseSessionCookie(request);
  if (!parsed?.id || !parsed?.role) {
    return { ok: false, status: 401, code: "UNAUTHENTICATED", message: "Authentication required." };
  }

  // Enforce expiration if exp is present
  if (parsed.exp && Number(parsed.exp) <= Date.now()) {
    return { ok: false, status: 401, code: "SESSION_EXPIRED", message: "Your session has expired. Please sign in again." };
  }

  // Require signed session id + HMAC signature + active MySQL user_sessions record
  const sig = request.cookies.get("dmi_session_sig")?.value;
  if (!parsed.sid || !parsed.exp || !sig) {
    return { ok: false, status: 401, code: "INVALID_SESSION", message: "Invalid or unsigned session. Please sign in again." };
  }

  if (!verifySessionSignature({ sid: parsed.sid, id: parsed.id, role: parsed.role, exp: parsed.exp, sig })) {
    return { ok: false, status: 401, code: "INVALID_SESSION", message: "Invalid session signature." };
  }

  await ensureUserSessionsTable();
  const sessionRows = await query(
    `SELECT id, user_id, role, last_seen_at, expires_at, absolute_expires_at, revoked_at
     FROM user_sessions
     WHERE id = ? AND user_id = ?
     LIMIT 1`,
    [String(parsed.sid), String(parsed.id)]
  );

  if (!sessionRows || sessionRows.length === 0) {
    return { ok: false, status: 401, code: "SESSION_NOT_FOUND", message: "Session not found." };
  }

  const sRow = sessionRows[0];
  const now = Date.now();
  if (
    sRow.revoked_at ||
    new Date(sRow.expires_at).getTime() <= now ||
    new Date(sRow.absolute_expires_at).getTime() <= now
  ) {
    return { ok: false, status: 401, code: "SESSION_EXPIRED", message: "Session has expired or been revoked." };
  }

  // Bounded sliding renewal (never extends beyond absolute_expires_at = 7 days from login)
  const lastSeenMs = new Date(sRow.last_seen_at || 0).getTime();
  if (now - lastSeenMs > SLIDING_RENEWAL_THRESHOLD_MS) {
    query(
      `UPDATE user_sessions
       SET last_seen_at = NOW(),
           expires_at = LEAST(DATE_ADD(NOW(), INTERVAL 7 DAY), absolute_expires_at)
       WHERE id = ? AND revoked_at IS NULL`,
      [String(parsed.sid)]
    ).catch(() => {});
  }

  return { ok: true, session: parsed };
}
