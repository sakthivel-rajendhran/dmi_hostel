import { query } from "@/lib/db/mysql.js";

/**
 * Authoritatively expire any approved/issued outpasses whose permitted exit window
 * has closed without an EXIT movement being recorded.
 * - Home Outpass: expires at expected_return_time (expected_return_time <= NOW())
 * - Local Outpass: valid only on its approved Asia/Kolkata calendar date until expected_return_time
 */
export async function expireUnusedOutpasses(conn = null) {
  if (!conn) {
    const nowMs = Date.now();
    if (globalThis.__dmiLastExpireRunMs && nowMs - globalThis.__dmiLastExpireRunMs < 30000) {
      return 0;
    }
    globalThis.__dmiLastExpireRunMs = nowMs;
  }
  const nowDate = new Date();
  const istToday = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(nowDate);
  const localOffsetMin = -nowDate.getTimezoneOffset();
  const istShiftMin = 330 - localOffsetMin;

  const sql = `
    UPDATE outpasses
    SET status = 'expired',
        overall_status = 'expired',
        updated_at = NOW()
    WHERE status IN ('approved', 'gate_pass_issued')
      AND actual_exit_time IS NULL
      AND (
        (
          (LOWER(COALESCE(type, outpass_type, '')) LIKE '%home%' OR UPPER(COALESCE(workflow_type, '')) = 'HOME')
          AND expected_return_time IS NOT NULL
          AND expected_return_time <= ?
        )
        OR
        (
          NOT (LOWER(COALESCE(type, outpass_type, '')) LIKE '%home%' OR UPPER(COALESCE(workflow_type, '')) = 'HOME')
          AND (
            (expected_return_time IS NOT NULL AND expected_return_time <= ?)
            OR (
              departure_time IS NOT NULL
              AND departure_time < ?
              AND DATE(DATE_ADD(departure_time, INTERVAL ? MINUTE)) <> ?
            )
          )
        )
      )
  `;
  const params = [nowDate, nowDate, nowDate, istShiftMin, istToday];
  try {
    if (conn) {
      const [res] = await conn.execute(sql, params);
      return Number(res?.affectedRows || 0);
    }
    const res = await query(sql, params);
    return Number(res?.affectedRows || 0);
  } catch {
    return 0;
  }
}
