import crypto from "crypto";
import { query } from "@/lib/db/mysql.js";
import { resolveStudentHostel } from "@/lib/auth/wardenSession.js";

/**
 * Compute UTC [start, end) boundaries for the Asia/Kolkata (IST) calendar day of a given Date.
 * @param {Date} date
 * @returns {{ startUtc: Date, endUtc: Date, istDateStr: string }}
 */
export function getIstDayUtcRange(date) {
  const istDateStr = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
  }).format(date);
  const startUtc = new Date(`${istDateStr}T00:00:00.000+05:30`);
  const endUtc = new Date(startUtc.getTime() + 24 * 60 * 60 * 1000);
  return { startUtc, endUtc, istDateStr };
}

/**
 * Deterministic notification ID so retries/refreshes never create duplicates or PK collisions.
 */
function buildDeterministicNotifId(eventKey, recipientId) {
  const raw = `${eventKey}:${recipientId}`;
  const hash = crypto.createHash("sha256").update(raw).digest("hex").slice(0, 24);
  return `NTF-${hash}`;
}

/**
 * Insert a notification idempotently into MySQL.
 */
export async function insertNotificationIdempotent({
  userId,
  title,
  message,
  type = "info",
  passId = null,
  eventKey,
}) {
  if (!userId) return;
  const id = buildDeterministicNotifId(eventKey || `${type}:${passId || Date.now()}`, userId);
  await query(
    `INSERT INTO notifications (id, user_id, title, message, type, is_read, pass_id, created_at)
     VALUES (?, ?, ?, ?, ?, 0, ?, NOW())
     ON DUPLICATE KEY UPDATE id = id`,
    [id, String(userId), title, message, type, passId]
  ).catch((err) => {
    console.warn("[Notification insert warning]:", err?.code, err?.message);
  });
}

/**
 * Resolve Warden user IDs authorized for the given student's hostel ('BOYS' | 'GIRLS').
 */
export async function getWardenRecipientsForStudent(studentRow) {
  const hostelType = resolveStudentHostel(studentRow);
  if (hostelType === "BOYS" || hostelType === "GIRLS") {
    // Prefer dedicated hostel warden(s) so Girls/Boys notifications never overlap
    const dedicatedRows = await query(
      `SELECT id FROM users WHERE role = 'warden' AND UPPER(assigned_hostel) = ? AND status != 'Disabled'`,
      [hostelType]
    );
    if (dedicatedRows && dedicatedRows.length > 0) {
      return dedicatedRows.map((r) => r.id);
    }
    const fallbackRows = await query(
      `SELECT id FROM users WHERE role = 'warden' AND UPPER(assigned_hostel) = 'ALL' AND status != 'Disabled'`
    );
    return (fallbackRows || []).map((r) => r.id);
  }
  const rows = await query(`SELECT id FROM users WHERE role = 'warden' AND status != 'Disabled'`);
  return (rows || []).map((r) => r.id);
}

/**
 * Insert an immutable audit entry into outpass_approval_history.
 */
export async function recordApprovalHistory({
  outpassId,
  actorUserId,
  actorName,
  actorRole,
  action,
  previousStatus,
  newStatus,
  remarks = null,
}) {
  const histId = `HIST-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
  await query(
    `INSERT INTO outpass_approval_history
       (id, outpass_id, actor_user_id, actor_name, actor_role, action, previous_status, new_status, remarks, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
    [
      histId,
      outpassId,
      String(actorUserId || "SYSTEM"),
      String(actorName || "System"),
      String(actorRole || "system"),
      String(action),
      previousStatus ? String(previousStatus) : "NEW",
      newStatus ? String(newStatus) : "UNKNOWN",
      remarks ? String(remarks) : null,
    ]
  ).catch((err) => {
    console.warn("[Approval history insert warning]:", err?.code, err?.message);
  });
}

let ensureSequenceTablePromise = null;

/**
 * Ensures the outpass_number_sequences table exists outside any active transaction.
 */
export async function ensureOutpassNumberSequenceTable() {
  if (!ensureSequenceTablePromise) {
    ensureSequenceTablePromise = query(`
      CREATE TABLE IF NOT EXISTS outpass_number_sequences (
        calendar_year INT NOT NULL PRIMARY KEY,
        last_sequence INT NOT NULL DEFAULT -1,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `).catch((err) => {
      ensureSequenceTablePromise = null;
      throw err;
    });
  }
  return ensureSequenceTablePromise;
}

/**
 * Formats an approved Outpass Number: P + YY + global sequence (min 2 digits, no upper truncation).
 * Examples: (2026, 0) -> P2600, (2026, 9999) -> P269999, (2026, 10000) -> P2610000, (2027, 0) -> P2700.
 */
export function formatOutpassNumber(calendarYear, seq) {
  const yy = String(Number(calendarYear)).slice(-2).padStart(2, "0");
  const seqNum = Math.max(0, Math.floor(Number(seq) || 0));
  const seqStr = String(seqNum).padStart(2, "0");
  return `P${yy}${seqStr}`;
}

/**
 * Atomically allocates the next global Outpass Number for the given calendar year
 * inside an active MySQL transaction using SELECT ... FOR UPDATE.
 */
export async function allocateNextOutpassNumber(conn, calendarYear = null) {
  const targetYear =
    calendarYear != null
      ? Number(calendarYear)
      : Number(
          new Intl.DateTimeFormat("en-CA", {
            timeZone: "Asia/Kolkata",
            year: "numeric",
          }).format(new Date())
        );

  await conn.execute(
    `INSERT IGNORE INTO outpass_number_sequences (calendar_year, last_sequence) VALUES (?, -1)`,
    [targetYear]
  );

  const [seqRows] = await conn.execute(
    `SELECT last_sequence FROM outpass_number_sequences WHERE calendar_year = ? FOR UPDATE`,
    [targetYear]
  );

  let nextSeq = Number(seqRows?.[0]?.last_sequence ?? -1) + 1;
  if (nextSeq < 0) nextSeq = 0;

  const yy = String(targetYear).slice(-2).padStart(2, "0");
  const prefix = `P${yy}`;
  const [existingRows] = await conn.execute(
    `SELECT pass_number FROM outpasses WHERE pass_number LIKE ?`,
    [`${prefix}%`]
  );

  const usedSeqs = new Set();
  const pattern = new RegExp(`^P${yy}(\\d+)$`);
  for (const row of existingRows || []) {
    const match = String(row.pass_number || "").match(pattern);
    if (match) {
      usedSeqs.add(Number(match[1]));
    }
  }
  while (usedSeqs.has(nextSeq)) {
    nextSeq += 1;
  }

  await conn.execute(
    `UPDATE outpass_number_sequences SET last_sequence = ? WHERE calendar_year = ?`,
    [nextSeq, targetYear]
  );

  return formatOutpassNumber(targetYear, nextSeq);
}
