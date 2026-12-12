import { query } from "@/lib/db/mysql.js";

/**
 * Ensures notifications schema supports sender tracking, target audience filtering,
 * and per-user independent read tracking for broadcast announcements.
 * Cached per server instance to avoid repeated DDL round-trips.
 */
export async function ensureNotificationSchema() {
  if (globalThis.__dmiNotifSchemaEnsured) return;
  if (!globalThis.__dmiNotifSchemaPromise) {
    globalThis.__dmiNotifSchemaPromise = (async () => {
      await query(`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS sender_id VARCHAR(64) NULL`).catch(() => {});
      await query(`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS sender_name VARCHAR(120) NULL`).catch(() => {});
      await query(`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS sender_role VARCHAR(32) NULL`).catch(() => {});
      await query(`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS target_audience VARCHAR(64) NULL`).catch(() => {});
      await query(
        `CREATE INDEX IF NOT EXISTS idx_notifications_sender_type ON notifications (sender_id, type, created_at)`
      ).catch(() => {});

      await query(`
        CREATE TABLE IF NOT EXISTS notification_reads (
          notification_id VARCHAR(64) NOT NULL,
          user_id VARCHAR(64) NOT NULL,
          read_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (notification_id, user_id),
          INDEX idx_nr_user (user_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
      `);

      globalThis.__dmiNotifSchemaEnsured = true;
    })().catch((err) => {
      globalThis.__dmiNotifSchemaPromise = null;
      throw err;
    });
  }
  return globalThis.__dmiNotifSchemaPromise;
}
