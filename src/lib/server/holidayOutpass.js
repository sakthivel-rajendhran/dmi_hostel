import crypto from "crypto";
import { query, withTransaction } from "@/lib/db/mysql.js";

export function getIstDateString(input = new Date()) {
  const d = input instanceof Date ? input : new Date(input);
  if (isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

export function isValidIsoDateString(val) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(val || "").trim());
}

export async function ensureHolidayOutpassTables() {
  if (globalThis.__dmiHolidayOutpassEnsured) return;
  if (!globalThis.__dmiHolidayOutpassPromise) {
    globalThis.__dmiHolidayOutpassPromise = (async () => {
      await query(`
        CREATE TABLE IF NOT EXISTS holiday_outpass_configs (
          id VARCHAR(64) NOT NULL PRIMARY KEY,
          holiday_name VARCHAR(150) NOT NULL,
          start_date DATE NOT NULL,
          end_date DATE NOT NULL,
          hostel_scope ENUM('BOYS', 'GIRLS', 'ALL') NOT NULL DEFAULT 'ALL',
          description TEXT NULL,
          is_active TINYINT(1) NOT NULL DEFAULT 1,
          activated_by VARCHAR(64) NOT NULL,
          activated_by_name VARCHAR(120) NULL,
          activated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          deactivated_by VARCHAR(64) NULL,
          deactivated_at DATETIME NULL DEFAULT NULL,
          INDEX idx_hoc_active_scope_dates (is_active, hostel_scope, start_date, end_date)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      await query(`
        CREATE TABLE IF NOT EXISTS holiday_outpass_logs (
          id VARCHAR(64) NOT NULL PRIMARY KEY,
          holiday_config_id VARCHAR(64) NOT NULL,
          holiday_name VARCHAR(150) NOT NULL,
          outpass_id VARCHAR(64) NOT NULL UNIQUE,
          pass_number VARCHAR(32) NULL,
          student_id VARCHAR(64) NOT NULL,
          student_name VARCHAR(120) NOT NULL,
          department VARCHAR(64) NULL,
          room_number VARCHAR(32) NULL,
          hostel_scope VARCHAR(20) NOT NULL,
          destination VARCHAR(255) NOT NULL,
          departure_time DATETIME NOT NULL,
          expected_return_time DATETIME NOT NULL,
          approval_type VARCHAR(40) NOT NULL DEFAULT 'HOLIDAY_AUTO_APPROVAL',
          acting_warden_id VARCHAR(64) NOT NULL,
          acting_warden_name VARCHAR(120) NULL,
          approved_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          INDEX idx_hol_holiday_approved (holiday_config_id, approved_at),
          INDEX idx_hol_hostel_dept (hostel_scope, department, approved_at),
          INDEX idx_hol_student (student_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      // Add audit columns to outpasses safely if missing
      await query(`ALTER TABLE outpasses ADD COLUMN IF NOT EXISTS approval_type VARCHAR(40) NULL`).catch(() => {});
      await query(`ALTER TABLE outpasses ADD COLUMN IF NOT EXISTS holiday_config_id VARCHAR(64) NULL`).catch(() => {});

      globalThis.__dmiHolidayOutpassEnsured = true;
    })().catch((err) => {
      globalThis.__dmiHolidayOutpassPromise = null;
      throw err;
    });
  }
  return globalThis.__dmiHolidayOutpassPromise;
}

/**
 * Checks whether Holiday Mode is currently ON (active) for the student's hostel scope.
 * Remains active until an authorized Warden turns it OFF.
 */
export async function findActiveHolidayConfigForPass({ hostelScope }) {
  await ensureHolidayOutpassTables();
  const normScope = hostelScope === "BOYS" || hostelScope === "GIRLS" ? hostelScope : null;
  if (!normScope) return null;

  const rows = await query(
    `SELECT id, holiday_name, DATE_FORMAT(start_date, '%Y-%m-%d') AS start_date,
            DATE_FORMAT(end_date, '%Y-%m-%d') AS end_date,
            hostel_scope, description, activated_by, activated_by_name, activated_at
     FROM holiday_outpass_configs
     WHERE is_active = 1
       AND (hostel_scope = ? OR hostel_scope = 'ALL')
     ORDER BY activated_at DESC
     LIMIT 1`,
    [normScope]
  );

  return rows?.[0] || null;
}

export async function activateHolidayMode({
  actor,
  holidayName = "Holiday Mode",
  startDate = "2000-01-01",
  endDate = "2099-12-31",
  hostelScope,
  description = "",
}) {
  await ensureHolidayOutpassTables();
  const cleanName = String(holidayName || "Holiday Mode").trim() || "Holiday Mode";
  const safeStart = isValidIsoDateString(startDate) ? startDate : "2000-01-01";
  const safeEnd = isValidIsoDateString(endDate) && endDate >= safeStart ? endDate : "2099-12-31";

  const configId = `HOL-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

  await withTransaction(async (conn) => {
    // Deactivate any currently active holiday config for the same scope
    if (hostelScope === "ALL") {
      await conn.execute(
        `UPDATE holiday_outpass_configs
         SET is_active = 0, deactivated_by = ?, deactivated_at = NOW()
         WHERE is_active = 1`,
        [actor.id]
      );
    } else {
      await conn.execute(
        `UPDATE holiday_outpass_configs
         SET is_active = 0, deactivated_by = ?, deactivated_at = NOW()
         WHERE is_active = 1 AND hostel_scope = ?`,
        [actor.id, hostelScope]
      );
    }

    await conn.execute(
      `INSERT INTO holiday_outpass_configs (
         id, holiday_name, start_date, end_date, hostel_scope, description,
         is_active, activated_by, activated_by_name
       ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      [
        configId,
        cleanName,
        safeStart,
        safeEnd,
        hostelScope,
        description ? String(description).trim() : null,
        actor.id,
        actor.name || actor.id,
      ]
    );
  });

  const rows = await query(
    `SELECT id, holiday_name, DATE_FORMAT(start_date, '%Y-%m-%d') AS start_date,
            DATE_FORMAT(end_date, '%Y-%m-%d') AS end_date,
            hostel_scope, description, is_active, activated_by, activated_by_name, activated_at
     FROM holiday_outpass_configs WHERE id = ? LIMIT 1`,
    [configId]
  );
  return rows?.[0] || null;
}

export async function deactivateHolidayMode({ actor, scope, configId = null }) {
  await ensureHolidayOutpassTables();
  const where = ["is_active = 1"];
  const params = [actor.id];

  if (configId) {
    where.push("id = ?");
    params.push(String(configId));
  }
  if (scope === "BOYS" || scope === "GIRLS") {
    where.push("hostel_scope = ?");
    params.push(scope);
  }

  const res = await query(
    `UPDATE holiday_outpass_configs
     SET is_active = 0, deactivated_by = ?, deactivated_at = NOW()
     WHERE ${where.join(" AND ")}`,
    params
  );

  return { affectedRows: res?.affectedRows || 0 };
}

export async function getActiveHolidayConfigForScope(scope = "ALL") {
  await ensureHolidayOutpassTables();
  const scopeClause = scope === "BOYS" || scope === "GIRLS" ? "AND hostel_scope IN (?, 'ALL')" : "";
  const scopeParams = scope === "BOYS" || scope === "GIRLS" ? [scope] : [];
  const rows = await query(
    `SELECT id, holiday_name, DATE_FORMAT(start_date, '%Y-%m-%d') AS start_date,
            DATE_FORMAT(end_date, '%Y-%m-%d') AS end_date,
            hostel_scope, is_active, activated_by_name, activated_at
     FROM holiday_outpass_configs
     WHERE is_active = 1 ${scopeClause}
     ORDER BY activated_at DESC
     LIMIT 1`,
    scopeParams
  );
  return rows?.[0] || null;
}

export async function getHolidayOutpassDashboard({ scope, filters = {} }) {
  await ensureHolidayOutpassTables();

  const scopeClause = scope === "BOYS" || scope === "GIRLS" ? "AND hostel_scope IN (?, 'ALL')" : "";
  const scopeParams = scope === "BOYS" || scope === "GIRLS" ? [scope] : [];

  const configs = await query(
    `SELECT id, holiday_name, DATE_FORMAT(start_date, '%Y-%m-%d') AS start_date,
            DATE_FORMAT(end_date, '%Y-%m-%d') AS end_date,
            hostel_scope, description, is_active,
            activated_by, activated_by_name, activated_at,
            deactivated_by, deactivated_at
     FROM holiday_outpass_configs
     WHERE 1=1 ${scopeClause}
     ORDER BY is_active DESC, activated_at DESC
     LIMIT 50`,
    scopeParams
  );

  const activeConfig = (configs || []).find((c) => Number(c.is_active) === 1) || null;

  // Build audit log query with filters
  const logWhere = [];
  const logParams = [];

  if (scope === "BOYS" || scope === "GIRLS") {
    logWhere.push("l.hostel_scope = ?");
    logParams.push(scope);
  }

  if (filters.holidayId && filters.holidayId !== "all") {
    logWhere.push("l.holiday_config_id = ?");
    logParams.push(filters.holidayId);
  }

  if (filters.date) {
    logWhere.push("DATE(l.departure_time) = ?");
    logParams.push(filters.date);
  }

  if (filters.department && filters.department !== "all") {
    logWhere.push("l.department = ?");
    logParams.push(filters.department);
  }

  if (filters.student) {
    const like = `%${String(filters.student).trim().toLowerCase()}%`;
    logWhere.push("(LOWER(l.student_id) LIKE ? OR LOWER(l.student_name) LIKE ? OR LOWER(COALESCE(l.pass_number, '')) LIKE ?)");
    logParams.push(like, like, like);
  }

  if (filters.status && filters.status !== "all") {
    logWhere.push("LOWER(COALESCE(o.status, 'approved')) = ?");
    logParams.push(String(filters.status).toLowerCase());
  }

  const logWhereSql = logWhere.length ? `WHERE ${logWhere.join(" AND ")}` : "";

  const [logs, summaryRows] = await Promise.all([
    query(
      `SELECT l.id, l.holiday_config_id, l.holiday_name, l.outpass_id, l.pass_number,
              l.student_id, l.student_name, l.department, l.room_number, l.hostel_scope,
              l.destination, l.departure_time, l.expected_return_time,
              l.approval_type, l.acting_warden_id, l.acting_warden_name, l.approved_at,
              COALESCE(o.status, 'approved') AS pass_status
       FROM holiday_outpass_logs l
       LEFT JOIN outpasses o ON o.id = l.outpass_id
       ${logWhereSql}
       ORDER BY l.approved_at DESC
       LIMIT 200`,
      logParams
    ),
    activeConfig
      ? query(
          `SELECT
             COUNT(*) AS totalEligibleRequests,
             COALESCE(SUM(CASE WHEN o.approval_type = 'HOLIDAY_AUTO_APPROVAL' THEN 1 ELSE 0 END), 0) AS autoApprovedRequests,
             COALESCE(SUM(CASE WHEN COALESCE(o.approval_type, '') != 'HOLIDAY_AUTO_APPROVAL' AND o.status IN ('pending', 'recommended', 'rejected') THEN 1 ELSE 0 END), 0) AS pendingOrFailedRequests
           FROM outpasses o
           LEFT JOIN students s ON s.id = o.student_id OR s.student_id = o.student_id
           WHERE o.type = 'Home Pass'
             AND DATE(CONVERT_TZ(o.departure_time, '+00:00', '+05:30')) >= ?
             AND DATE(CONVERT_TZ(o.departure_time, '+00:00', '+05:30')) <= ?
             ${
               scope === "BOYS"
                 ? "AND (UPPER(COALESCE(s.hostel_type, '')) IN ('BOYS', 'BOYS_HOSTEL') OR (s.hostel_type IS NULL AND LOWER(COALESCE(s.gender, '')) IN ('male', 'm', 'boy', 'boys')))"
                 : scope === "GIRLS"
                 ? "AND (UPPER(COALESCE(s.hostel_type, '')) IN ('GIRLS', 'GIRLS_HOSTEL') OR (s.hostel_type IS NULL AND LOWER(COALESCE(s.gender, '')) IN ('female', 'f', 'girl', 'girls')))"
                 : ""
             }`,
          [activeConfig.start_date, activeConfig.end_date]
        )
      : Promise.resolve([{ totalEligibleRequests: 0, autoApprovedRequests: 0, pendingOrFailedRequests: 0 }]),
  ]);

  const s = summaryRows?.[0] || {};
  return {
    activeConfig,
    configs: configs || [],
    summary: {
      totalEligibleRequests: Number(s.totalEligibleRequests || 0),
      autoApprovedRequests: Number(s.autoApprovedRequests || 0),
      pendingOrFailedRequests: Number(s.pendingOrFailedRequests || 0),
    },
    logs: logs || [],
  };
}
