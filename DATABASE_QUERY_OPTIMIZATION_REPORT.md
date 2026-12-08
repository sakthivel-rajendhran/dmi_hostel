# Database Query Optimization Report

**Date:** 2026-12-08  
**Database:** `hostel_management` (TiDB Cloud Serverless `8.0.11-TiDB-v8.5.3-serverless`)

---

## 1. Slow Queries Identified & Optimized
1. **`GET /api/warden/stats` (`759.3 ms` p50 → `219.3 ms` p50):**
   - Previously ran 4 parallel queries over a small serverless pool, triggering TiDB socket drops (`ECONNRESET`). Consolidated student aggregates, complaint count, and outpass aggregates into 1 SQL query + 1 `recentPasses` (`LIMIT 6`) query.
2. **`GET /api/warden/holiday-outpass?summaryOnly=1` (`221.0 ms` → `138.9 ms`, `2,981 B` → `68 B`):**
   - Added `getActiveHolidayConfigForScope()` in `src/lib/server/holidayOutpass.js` to avoid scanning `holiday_outpass_logs` and `outpasses` when loading Warden Settings.
3. **`GET /api/outpass/list`:**
   - Skipped the `security_logs GROUP BY pass_id` derived join for `student`, `staff`, and `hod` roles (`includeGateJoin` limited to `warden`/`admin`/`correspondent`), and retained a `LIMIT 300` safety cap when pagination is omitted.
4. **Runtime DDL Elimination:**
   - Memoized `ensurePushSubscriptionsTable()`, `ensureSystemSettingsTable()`, `ensureComplaintTables()`, `ensureUserSessionsTable()`, and `ensureHolidayOutpassTables()` on `globalThis` so `CREATE TABLE IF NOT EXISTS` never re-runs across Turbopack route chunks.

---

## 2. Indexes Added & Verified in TiDB Cloud
- `idx_hc_created_at` on `hostel_complaints (created_at)` — eliminates `TableFullScan` on `ORDER BY created_at DESC LIMIT 10`.
- `idx_outpasses_created_at` on `outpasses (created_at)` — supports `ORDER BY created_at DESC`.
- `idx_security_logs_ts` on `security_logs (timestamp)` — eliminates `TableFullScan` on `ORDER BY timestamp DESC LIMIT 50`.
- `idx_sra_student_id` on `student_registration_approvals (student_id, id)` & `idx_ad_student_id` on `allocation_decisions (student_id, id)` — optimizes `MAX(id) GROUP BY student_id` joins in `/api/warden/student-allocations`.
- `idx_push_active_role` on `push_subscriptions (is_active, role)` & `idx_pdo_status_retry` on `push_delivery_outbox (status, next_retry_at)` — optimizes active push recipient queries and retry batching.

---

## 3. Connection Pool & Retry Safety (`src/lib/db/mysql.js`)
- `connectionLimit`: `8` local / `5` Vercel; `maxIdle`: `4` local / `3` Vercel; `idleTimeout: 15000`; `keepAliveInitialDelay: 5000`.
- Read-only `SELECT`/`SHOW`/`EXPLAIN`/`DESCRIBE` queries retry up to `2` times with `150ms`/`300ms` backoff on transient socket errors; mutations (`INSERT`/`UPDATE`/`DELETE`) are **never** blindly retried.
- `withTransaction()` discards dead pooled sockets on `beginTransaction()` failure before any SQL executes, preventing stale-socket `ECONNRESET` failures.
