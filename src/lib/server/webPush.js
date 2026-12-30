import crypto from "crypto";
import { setVapidDetails, sendNotification } from "web-push";
import { query } from "@/lib/db/mysql.js";

let vapidConfigured = false;

export function getVapidPublicKey() {
  return (
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ||
    process.env.VAPID_PUBLIC_KEY ||
    ""
  ).trim();
}

export function getVapidPrivateKey() {
  return (process.env.VAPID_PRIVATE_KEY || "").trim();
}

export function getVapidSubject() {
  return (process.env.VAPID_SUBJECT || "mailto:admin@dmihostel.edu.in").trim();
}

export function configureWebPush() {
  if (vapidConfigured) return true;
  const publicKey = getVapidPublicKey();
  const privateKey = getVapidPrivateKey();
  const subject = getVapidSubject();

  if (!publicKey || !privateKey) {
    return false;
  }

  try {
    setVapidDetails(subject, publicKey, privateKey);
    vapidConfigured = true;
    return true;
  } catch (err) {
    console.warn("[webPush configureWebPush] Failed to configure VAPID details:", err?.message || err);
    return false;
  }
}

export function hashEndpoint(endpoint) {
  return crypto.createHash("sha256").update(String(endpoint)).digest("hex");
}

export function isValidPushEndpoint(endpoint) {
  try {
    const u = new URL(String(endpoint || "").trim());
    if (u.protocol !== "https:" || !u.hostname) return false;
    const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      host === "::1" ||
      /^fe80:/i.test(host) ||
      /^fc[0-9a-f]{2}:/i.test(host) ||
      /^fd[0-9a-f]{2}:/i.test(host) ||
      /^0\./.test(host) ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function ensurePushSubscriptionsTable() {
  if (globalThis.__dmiPushTableEnsured) return;
  if (!globalThis.__dmiPushTablePromise) {
    globalThis.__dmiPushTablePromise = (async () => {
      await query(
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
          last_used_at DATETIME NULL,
          last_notified_at DATETIME NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          UNIQUE KEY uq_push_endpoint_hash (endpoint_hash),
          INDEX idx_push_user_id (user_id),
          INDEX idx_push_student_id (student_id),
          INDEX idx_push_active_role (is_active, role)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
      );
      await query(`ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS last_used_at DATETIME NULL`).catch(() => {});

      await query(
        `CREATE TABLE IF NOT EXISTS push_delivery_outbox (
          id VARCHAR(64) NOT NULL PRIMARY KEY,
          event_key VARCHAR(160) NULL,
          target_user_id VARCHAR(64) NOT NULL,
          endpoint_hash CHAR(64) NOT NULL,
          payload_json TEXT NOT NULL,
          status ENUM('pending', 'sent', 'failed', 'dead') NOT NULL DEFAULT 'pending',
          attempts INT NOT NULL DEFAULT 0,
          next_retry_at DATETIME NULL,
          last_error VARCHAR(255) NULL,
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          UNIQUE KEY uq_pdo_event_endpoint (event_key, endpoint_hash),
          INDEX idx_pdo_status_retry (status, next_retry_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
      );

      globalThis.__dmiPushTableEnsured = true;
    })().catch((err) => {
      globalThis.__dmiPushTablePromise = null;
      throw err;
    });
  }
  return globalThis.__dmiPushTablePromise;
}

export async function savePushSubscription({
  userId,
  studentId = null,
  role = "student",
  subscription,
  userAgent = "",
}) {
  await ensurePushSubscriptionsTable();

  const endpoint = subscription?.endpoint ? String(subscription.endpoint).trim() : "";
  const p256dh = subscription?.keys?.p256dh ? String(subscription.keys.p256dh).trim() : "";
  const auth = subscription?.keys?.auth ? String(subscription.keys.auth).trim() : "";

  if (!isValidPushEndpoint(endpoint) || !p256dh || !auth) {
    throw new Error("Invalid Web Push subscription payload: HTTPS endpoint and keys (p256dh, auth) are required.");
  }

  const endpointHash = hashEndpoint(endpoint);
  const cleanUserAgent = String(userAgent || "").slice(0, 250);

  await query(
    `INSERT INTO push_subscriptions (
      user_id, student_id, role, endpoint, endpoint_hash, p256dh, auth, user_agent, is_active, last_used_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, NOW())
    ON DUPLICATE KEY UPDATE
      user_id = VALUES(user_id),
      student_id = VALUES(student_id),
      role = VALUES(role),
      endpoint = VALUES(endpoint),
      p256dh = VALUES(p256dh),
      auth = VALUES(auth),
      user_agent = VALUES(user_agent),
      is_active = 1,
      last_used_at = NOW(),
      updated_at = CURRENT_TIMESTAMP`,
    [
      String(userId),
      studentId ? String(studentId) : null,
      String(role || "student"),
      endpoint,
      endpointHash,
      p256dh,
      auth,
      cleanUserAgent,
    ]
  );

  return { endpointHash, subscribed: true };
}

export async function removePushSubscription({ userId = null, studentId = null, endpoint = "" }) {
  await ensurePushSubscriptionsTable();

  if (endpoint) {
    const endpointHash = hashEndpoint(endpoint);
    if (userId || studentId) {
      await query(
        `UPDATE push_subscriptions
         SET is_active = 0, updated_at = CURRENT_TIMESTAMP
         WHERE endpoint_hash = ? AND (user_id = ? OR student_id = ?)`,
        [endpointHash, String(userId || studentId), String(studentId || userId)]
      );
    } else {
      await query(
        `UPDATE push_subscriptions SET is_active = 0, updated_at = CURRENT_TIMESTAMP WHERE endpoint_hash = ?`,
        [endpointHash]
      );
    }
    return { removed: true };
  }

  if (userId || studentId) {
    await query(
      `UPDATE push_subscriptions
       SET is_active = 0, updated_at = CURRENT_TIMESTAMP
       WHERE user_id = ? OR student_id = ?`,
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

async function deliverToRows(rows, payload, targetUserId = "all") {
  if (!rows || rows.length === 0) {
    return { sent: 0, removed: 0, failed: 0 };
  }
  if (!configureWebPush()) {
    return { sent: 0, removed: 0, failed: rows.length, reason: "VAPID_NOT_CONFIGURED" };
  }

  const serializedPayload = JSON.stringify({
    title: String(payload.title || "DMI Hostel Update").slice(0, 120),
    body: String(payload.body || payload.message || "").slice(0, 220),
    icon: payload.icon || "/icons/icon-192x192.png",
    badge: payload.badge || "/icons/icon-192x192.png",
    url: payload.url || "/",
    tag: payload.tag || payload.type || "dmi-hostel-notification",
    passId: payload.passId || null,
    notificationId: payload.notificationId || null,
    type: payload.type || "info",
    timestamp: new Date().toISOString(),
  });

  let sent = 0;
  let removed = 0;
  let failed = 0;
  const sentHashes = [];
  const removedHashes = [];

  await Promise.allSettled(
    rows.map(async (row) => {
      try {
        await sendNotification(
          {
            endpoint: row.endpoint,
            keys: { p256dh: row.p256dh, auth: row.auth },
          },
          serializedPayload,
          {
            TTL: 86400,
            urgency: "high",
          }
        );
        sent += 1;
        sentHashes.push(row.endpoint_hash);
      } catch (err) {
        const statusCode = err?.statusCode || err?.status;
        if (statusCode === 404 || statusCode === 410) {
          removed += 1;
          removedHashes.push(row.endpoint_hash);
        } else {
          failed += 1;
          // Persist transient failure in MySQL outbox for bounded retry
          const outboxId = `PDO-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
          const eventKey = payload.eventKey ? String(payload.eventKey).slice(0, 150) : null;
          await query(
            `INSERT IGNORE INTO push_delivery_outbox
               (id, event_key, target_user_id, endpoint_hash, payload_json, status, attempts, next_retry_at, last_error)
             VALUES (?, ?, ?, ?, ?, 'pending', 1, DATE_ADD(NOW(), INTERVAL 2 MINUTE), ?)`,
            [
              outboxId,
              eventKey,
              String(targetUserId),
              row.endpoint_hash,
              serializedPayload,
              String(err?.message || statusCode || "PUSH_SEND_ERROR").slice(0, 240),
            ]
          ).catch(() => {});
        }
      }
    })
  );

  // Batch DB status updates into single round-trips in parallel
  const dbUpdates = [];
  if (sentHashes.length > 0) {
    const placeholders = sentHashes.map(() => "?").join(", ");
    dbUpdates.push(
      query(
        `UPDATE push_subscriptions SET last_notified_at = NOW(), last_used_at = NOW() WHERE endpoint_hash IN (${placeholders})`,
        sentHashes
      ).catch(() => {})
    );
  }
  if (removedHashes.length > 0) {
    const placeholders = removedHashes.map(() => "?").join(", ");
    dbUpdates.push(
      query(
        `UPDATE push_subscriptions SET is_active = 0, updated_at = CURRENT_TIMESTAMP WHERE endpoint_hash IN (${placeholders})`,
        removedHashes
      ).catch(() => {})
    );
  }
  if (dbUpdates.length > 0) {
    await Promise.allSettled(dbUpdates);
  }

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

    return await deliverToRows(rows, payload, target);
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
    return await deliverToRows(rows, payload, "all");
  } catch (err) {
    console.warn("[webPush sendPushToAllStudents] Non-fatal error:", err?.message || err);
    return { sent: 0, removed: 0, failed: 0 };
  }
}

export async function processPushOutboxBatch(limit = 25) {
  if (globalThis.__dmiOutboxRunning) {
    return { processed: 0, sent: 0, dead: 0, skipped: "already_running" };
  }
  const backoffUntil = Number(globalThis.__dmiOutboxBackoffUntil || 0);
  if (backoffUntil > Date.now()) {
    return { processed: 0, sent: 0, dead: 0, skipped: "dns_backoff" };
  }

  globalThis.__dmiOutboxRunning = true;
  try {
    await ensurePushSubscriptionsTable();
    if (!configureWebPush()) return { processed: 0, sent: 0, dead: 0 };

    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));
    const pendingRows = await query(
      `SELECT o.id, o.endpoint_hash, o.payload_json, o.attempts,
              ps.endpoint, ps.p256dh, ps.auth, ps.is_active
       FROM push_delivery_outbox o
       INNER JOIN push_subscriptions ps ON ps.endpoint_hash = o.endpoint_hash
       WHERE o.status = 'pending' AND (o.next_retry_at IS NULL OR o.next_retry_at <= NOW())
       ORDER BY o.created_at ASC
       LIMIT ${safeLimit}`
    );

    // Clear DNS/transient backoff on a successful DB read
    globalThis.__dmiOutboxBackoffUntil = 0;

    let sent = 0;
    let dead = 0;
    for (const item of pendingRows || []) {
      if (!item.is_active) {
        await query(`UPDATE push_delivery_outbox SET status = 'dead' WHERE id = ?`, [item.id]).catch(() => {});
        dead += 1;
        continue;
      }
      try {
        await sendNotification(
          { endpoint: item.endpoint, keys: { p256dh: item.p256dh, auth: item.auth } },
          item.payload_json,
          { TTL: 86400, urgency: "high" }
        );
        sent += 1;
        await query(`UPDATE push_delivery_outbox SET status = 'sent' WHERE id = ?`, [item.id]).catch(() => {});
      } catch (err) {
        const code = err?.statusCode || err?.status;
        const nextAttempts = Number(item.attempts || 0) + 1;
        if (code === 404 || code === 410 || nextAttempts >= 5) {
          dead += 1;
          await query(`UPDATE push_delivery_outbox SET status = 'dead', last_error = ? WHERE id = ?`, [
            String(err?.message || code || "DEAD").slice(0, 240),
            item.id,
          ]).catch(() => {});
          if (code === 404 || code === 410) {
            await query(`UPDATE push_subscriptions SET is_active = 0 WHERE endpoint_hash = ?`, [item.endpoint_hash]).catch(() => {});
          }
        } else {
          const backoffMin = Math.min(60, Math.pow(2, nextAttempts));
          await query(
            `UPDATE push_delivery_outbox
             SET attempts = ?, next_retry_at = DATE_ADD(NOW(), INTERVAL ? MINUTE), last_error = ?
             WHERE id = ?`,
            [nextAttempts, backoffMin, String(err?.message || code || "RETRY").slice(0, 240), item.id]
          ).catch(() => {});
        }
      }
    }
    return { processed: pendingRows?.length || 0, sent, dead };
  } catch (err) {
    const code = String(err?.code || "").toUpperCase();
    const msg = String(err?.message || err);
    const isTransientDnsOrNet =
      code === "ENOTFOUND" ||
      code === "EAI_AGAIN" ||
      code === "ECONNRESET" ||
      code === "ETIMEDOUT" ||
      code === "ECONNREFUSED" ||
      /ENOTFOUND|EAI_AGAIN|ECONNRESET|ETIMEDOUT/i.test(msg);

    if (isTransientDnsOrNet) {
      // Back off for 5 minutes when DB DNS/network is temporarily unreachable
      globalThis.__dmiOutboxBackoffUntil = Date.now() + 5 * 60 * 1000;
      console.warn("[webPush processPushOutboxBatch] Transient DB/DNS unreachable; backing off 5m:", code || msg);
    } else {
      console.warn("[webPush processPushOutboxBatch] Error:", msg);
    }
    return { processed: 0, sent: 0, dead: 0 };
  } finally {
    globalThis.__dmiOutboxRunning = false;
  }
}
