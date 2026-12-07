import crypto from "crypto";
import fs from "fs";
import path from "path";
import { setVapidDetails, sendNotification } from "web-push";
import { query } from "@/lib/db/mysql.js";

let tableEnsuredPromise = null;
let cachedEnvVars = null;

function readEnvFallback() {
  if (cachedEnvVars) return cachedEnvVars;
  const loaded = {};
  try {
    const envPath = path.join(process.cwd(), ".env.local");
    if (fs.existsSync(envPath)) {
      const content = fs.readFileSync(envPath, "utf8");
      for (const line of content.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const eqIdx = trimmed.indexOf("=");
        if (eqIdx > 0) {
          const k = trimmed.slice(0, eqIdx).trim();
          const v = trimmed.slice(eqIdx + 1).trim();
          loaded[k] = v;
        }
      }
    }
  } catch {
    // ignore filesystem fallback errors
  }
  cachedEnvVars = loaded;
  return loaded;
}

export function getVapidPublicKey() {
  return process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || readEnvFallback().NEXT_PUBLIC_VAPID_PUBLIC_KEY || "";
}

function getVapidConfig() {
  const fallback = readEnvFallback();
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || fallback.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "";
  const privateKey = process.env.VAPID_PRIVATE_KEY || fallback.VAPID_PRIVATE_KEY || "";
  const subject = process.env.VAPID_SUBJECT || fallback.VAPID_SUBJECT || "mailto:admin@dmice.ac.in";
  return { publicKey, privateKey, subject };
}

function configureWebPush() {
  const { publicKey, privateKey, subject } = getVapidConfig();
  if (!publicKey || !privateKey) {
    return false;
  }
  setVapidDetails(subject, publicKey, privateKey);
  return true;
}

export function hashEndpoint(endpoint) {
  return crypto.createHash("sha256").update(String(endpoint)).digest("hex");
}

export async function ensurePushSubscriptionsTable() {
  if (!tableEnsuredPromise) {
    tableEnsuredPromise = query(
      `CREATE TABLE IF NOT EXISTS push_subscriptions (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id VARCHAR(64) NOT NULL,
        student_id VARCHAR(64) NULL,
        role VARCHAR(32) NOT NULL DEFAULT 'student',
        endpoint TEXT NOT NULL,
        endpoint_hash CHAR(64) NOT NULL,
        p256dh VARCHAR(255) NOT NULL,
        auth VARCHAR(255) NOT NULL,
        user_agent VARCHAR(255) NULL,
        is_active TINYINT(1) NOT NULL DEFAULT 1,
        last_notified_at DATETIME NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_push_endpoint_hash (endpoint_hash),
        INDEX idx_push_user_id (user_id),
        INDEX idx_push_student_id (student_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
    ).catch((err) => {
      tableEnsuredPromise = null;
      throw err;
    });
  }
  return tableEnsuredPromise;
}

export async function savePushSubscription({ userId, studentId = null, role = "student", subscription, userAgent = "" }) {
  await ensurePushSubscriptionsTable();

  const endpoint = subscription?.endpoint ? String(subscription.endpoint).trim() : "";
  const p256dh = subscription?.keys?.p256dh ? String(subscription.keys.p256dh).trim() : "";
  const auth = subscription?.keys?.auth ? String(subscription.keys.auth).trim() : "";

  if (!endpoint || !p256dh || !auth) {
    throw new Error("Invalid Web Push subscription payload: endpoint and keys (p256dh, auth) are required.");
  }

  const endpointHash = hashEndpoint(endpoint);
  const cleanUserAgent = String(userAgent || "").slice(0, 250);

  await query(
    `INSERT INTO push_subscriptions (
      user_id, student_id, role, endpoint, endpoint_hash, p256dh, auth, user_agent, is_active
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
    ON DUPLICATE KEY UPDATE
      user_id = VALUES(user_id),
      student_id = VALUES(student_id),
      role = VALUES(role),
      endpoint = VALUES(endpoint),
      p256dh = VALUES(p256dh),
      auth = VALUES(auth),
      user_agent = VALUES(user_agent),
      is_active = 1,
      updated_at = CURRENT_TIMESTAMP`,
    [String(userId), studentId ? String(studentId) : null, String(role || "student"), endpoint, endpointHash, p256dh, auth, cleanUserAgent]
  );

  return { endpointHash, subscribed: true };
}

export async function removePushSubscription({ userId = null, studentId = null, endpoint = "" }) {
  await ensurePushSubscriptionsTable();

  if (endpoint) {
    const endpointHash = hashEndpoint(endpoint);
    if (userId || studentId) {
      await query(
        `DELETE FROM push_subscriptions
         WHERE endpoint_hash = ? AND (user_id = ? OR student_id = ?)`,
        [endpointHash, String(userId || studentId), String(studentId || userId)]
      );
    } else {
      await query("DELETE FROM push_subscriptions WHERE endpoint_hash = ?", [endpointHash]);
    }
    return { removed: true };
  }

  if (userId || studentId) {
    await query(
      `DELETE FROM push_subscriptions WHERE user_id = ? OR student_id = ?`,
      [String(userId || studentId), String(studentId || userId)]
    );
  }
  return { removed: true };
}

export async function getPushSubscriptionStatus({ userId = null, studentId = null, endpoint = "" }) {
  await ensurePushSubscriptionsTable();

  const keyId = String(userId || studentId || "");
  if (!keyId) {
    return { subscribed: false, deviceCount: 0, hasCurrentDevice: false, publicKey: getVapidPublicKey() };
  }

  const rows = await query(
    `SELECT endpoint_hash
     FROM push_subscriptions
     WHERE is_active = 1 AND (user_id = ? OR student_id = ?)`,
    [keyId, String(studentId || keyId)]
  );

  const deviceCount = Array.isArray(rows) ? rows.length : 0;
  let hasCurrentDevice = false;
  if (endpoint && deviceCount > 0) {
    const targetHash = hashEndpoint(endpoint);
    hasCurrentDevice = rows.some((r) => r.endpoint_hash === targetHash);
  }

  return {
    subscribed: deviceCount > 0,
    deviceCount,
    hasCurrentDevice,
    publicKey: getVapidPublicKey(),
  };
}

async function deliverToRows(rows, payload) {
  if (!rows || rows.length === 0) {
    return { sent: 0, removed: 0, failed: 0 };
  }
  if (!configureWebPush()) {
    return { sent: 0, removed: 0, failed: rows.length, reason: "VAPID_NOT_CONFIGURED" };
  }

  const serializedPayload = JSON.stringify({
    title: payload.title || "DMI Hostel Update",
    body: payload.body || payload.message || "",
    icon: payload.icon || "/icons/icon-192x192.png",
    badge: payload.badge || "/icons/icon-192x192.png",
    url: payload.url || "/student/notifications",
    tag: payload.tag || payload.type || "dmi-hostel-notification",
    passId: payload.passId || null,
    type: payload.type || "info",
    timestamp: new Date().toISOString(),
  });

  let sent = 0;
  let removed = 0;
  let failed = 0;

  await Promise.allSettled(
    rows.map(async (row) => {
      try {
        await sendNotification(
          {
            endpoint: row.endpoint,
            keys: { p256dh: row.p256dh, auth: row.auth },
          },
          serializedPayload
        );
        sent += 1;
        await query(
          "UPDATE push_subscriptions SET last_notified_at = NOW() WHERE endpoint_hash = ?",
          [row.endpoint_hash]
        ).catch(() => {});
      } catch (err) {
        const statusCode = err?.statusCode || err?.status;
        if (statusCode === 404 || statusCode === 410) {
          removed += 1;
          await query("DELETE FROM push_subscriptions WHERE endpoint_hash = ?", [row.endpoint_hash]).catch(() => {});
        } else {
          failed += 1;
        }
      }
    })
  );

  return { sent, removed, failed };
}

export async function sendPushToUser(userOrStudentId, payload) {
  try {
    if (!userOrStudentId) return { sent: 0, removed: 0, failed: 0 };
    await ensurePushSubscriptionsTable();

    const target = String(userOrStudentId);
    const rows = await query(
      `SELECT DISTINCT ps.endpoint, ps.endpoint_hash, ps.p256dh, ps.auth
       FROM push_subscriptions ps
       WHERE ps.is_active = 1
         AND (
           ps.user_id = ?
           OR ps.student_id = ?
           OR ps.user_id IN (SELECT id FROM students WHERE student_id = ? OR id = ?)
           OR ps.student_id IN (SELECT student_id FROM students WHERE id = ? OR student_id = ?)
         )`,
      [target, target, target, target, target, target]
    );

    return await deliverToRows(rows, payload);
  } catch (err) {
    console.warn("[webPush sendPushToUser] Non-fatal error:", err?.message || err);
    return { sent: 0, removed: 0, failed: 0 };
  }
}

export async function sendPushToAllStudents(payload) {
  try {
    await ensurePushSubscriptionsTable();
    const rows = await query(
      `SELECT DISTINCT endpoint, endpoint_hash, p256dh, auth
       FROM push_subscriptions
       WHERE is_active = 1 AND role = 'student'`
    );
    return await deliverToRows(rows, payload);
  } catch (err) {
    console.warn("[webPush sendPushToAllStudents] Non-fatal error:", err?.message || err);
    return { sent: 0, removed: 0, failed: 0 };
  }
}
