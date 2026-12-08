import crypto from "crypto";
import { query } from "@/lib/db/mysql.js";
import { ensureSystemSettingsTable } from "@/lib/server/fallbackPolicy.js";

export const STAFF_APPROVAL_SETTING_KEY = "staff_approval_enabled";
export const HOD_APPROVAL_SETTING_KEY = "hod_approval_enabled";

const CACHE_TTL_MS = 15000;

export function invalidateApprovalControlsCache() {
  globalThis.__dmiApprovalControlsCache = null;
  globalThis.__dmiApprovalControlsCacheAt = 0;
}

function parseBoolSetting(raw, defaultValue = true) {
  if (raw === undefined || raw === null) return defaultValue;
  const s = String(raw).trim().toLowerCase();
  if (s === "false" || s === "0" || s === "off") return false;
  if (s === "true" || s === "1" || s === "on") return true;
  return defaultValue;
}

export async function getAllApprovalControls({ forceRefresh = false } = {}) {
  if (
    !forceRefresh &&
    globalThis.__dmiApprovalControlsCache &&
    Date.now() - (globalThis.__dmiApprovalControlsCacheAt || 0) < CACHE_TTL_MS
  ) {
    return globalThis.__dmiApprovalControlsCache;
  }

  await ensureSystemSettingsTable();
  const rows = await query(
    `SELECT setting_key, setting_value
     FROM system_settings
     WHERE setting_key IN (?, ?)`,
    [STAFF_APPROVAL_SETTING_KEY, HOD_APPROVAL_SETTING_KEY]
  );

  const map = new Map((rows || []).map((r) => [r.setting_key, r.setting_value]));
  const result = {
    [STAFF_APPROVAL_SETTING_KEY]: parseBoolSetting(map.get(STAFF_APPROVAL_SETTING_KEY), true),
    [HOD_APPROVAL_SETTING_KEY]: parseBoolSetting(map.get(HOD_APPROVAL_SETTING_KEY), true),
  };

  globalThis.__dmiApprovalControlsCache = result;
  globalThis.__dmiApprovalControlsCacheAt = Date.now();
  return result;
}

export async function getApprovalControlStatus(key, conn = null) {
  if (conn) {
    const [rows] = await conn.execute(
      `SELECT setting_value FROM system_settings WHERE setting_key = ? LIMIT 1`,
      [key]
    );
    return parseBoolSetting(rows?.[0]?.setting_value, true);
  }
  const controls = await getAllApprovalControls();
  return Boolean(controls[key] ?? true);
}

export async function setApprovalControlStatus({ key, enabled, actor }) {
  await ensureSystemSettingsTable();
  const nextBool = Boolean(enabled);
  const nextValue = nextBool ? "true" : "false";

  const prevRows = await query(
    `SELECT setting_value FROM system_settings WHERE setting_key = ? LIMIT 1`,
    [key]
  ).catch(() => []);
  const prevValue = prevRows?.[0]?.setting_value ?? "true";

  await query(
    `INSERT INTO system_settings (setting_key, setting_value, updated_by)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE
       setting_value = VALUES(setting_value),
       updated_by = VALUES(updated_by),
       updated_at = CURRENT_TIMESTAMP`,
    [key, nextValue, actor.id]
  );

  const auditId = `AUD-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
  await query(
    `INSERT INTO audit_logs (id, user_id, user_name, user_role, action, entity_type, entity_id, details)
     VALUES (?, ?, ?, ?, 'UPDATE_APPROVAL_CONTROL', 'approval_control', ?, ?)`,
    [
      auditId,
      actor.id,
      actor.name || actor.id,
      actor.role,
      key,
      JSON.stringify({ previousValue: prevValue, newValue: nextValue }),
    ]
  ).catch(() => {});

  invalidateApprovalControlsCache();
  return {
    enabled: nextBool,
    updatedBy: actor.name || actor.id,
    updatedAt: new Date().toISOString(),
  };
}
