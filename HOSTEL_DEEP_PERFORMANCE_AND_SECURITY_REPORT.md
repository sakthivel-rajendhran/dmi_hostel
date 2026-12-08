# Hostel Deep Performance Optimization & Security Hardening Report

**Date:** 2026-12-07  
**Branch:** `main` (uncommitted work preserved; zero commits/pushes/merges/deploys)  
**Environment:** Local Next.js 16.4.6 (`http://127.0.0.1:3099`, `next start`) → TiDB Cloud Serverless (`gateway01.ap-southeast-1.prod.aws.tidbcloud.com:4000`, `8.0.11-TiDB-v8.5.3-serverless`, `hostel_management`)

---

## 1. Actual Root Causes of Slow Loading

Profiling the full stack against TiDB Cloud Serverless identified **five primary bottlenecks**:
1. **High TiDB Cloud Per-Query Network RTT (`62.2 ms` warm `SELECT 1`, `496.2 ms` cold TLS connect):** Every sequential SQL round-trip adds ~65–138 ms even on 0–20 row tables.
2. **Repeated Runtime DDL (`CREATE TABLE IF NOT EXISTS`) on Request Paths:**
   - `ensureComplaintTables()` in `src/lib/server/complaintHelpers.js` executed 4 `CREATE TABLE IF NOT EXISTS` statements per module chunk, causing **2,099.4 ms** cold / **408.9 ms** warm p50 on `GET /api/complaints` with 0 rows.
   - `ensureSystemSettingsTable()` and `ensurePushSubscriptionsTable()` also lacked `globalThis`-scoped cross-chunk memoization.
3. **Sequential & Redundant Queries in Hot APIs:**
   - `GET /api/warden/stats` ran 6 queries across a `connectionLimit: 5` pool (`1,089.6 ms` warm p50), including two separate `outpasses JOIN students` aggregation scans.
   - `GET /api/outpass/list` ran `getActiveFallbackPolicy()` sequentially *after* the main outpass query, hitting `system_settings` on every request instead of using the invalidated policy cache.
4. **Full Table Scans on Sort Orders (`EXPLAIN` Verified):** `hostel_complaints` (`ORDER BY created_at DESC`), `outpasses` (`ORDER BY created_at DESC`), and `security_logs` (`ORDER BY timestamp DESC`) showed `TableFullScan` in TiDB `EXPLAIN`.
5. **Frontend Polling & Duplicate Refetches (`src/hooks/queries/usePasses.js`, `src/lib/services/passService.js`):**
   - `useStudentPasses` and `useMyActivePass` lacked `inFlightRef` and `1500 ms` focus cooldowns, polled every `10,000 ms` even when `document.visibilityState === "hidden"`, and fired concurrent duplicate `/api/outpass/list` requests from `StudentDashboardPage`.

---

## 2. Previous Optimization Review

- **Indexes:** Verified existing indexes in TiDB (`notifications`, `outpasses`, `students`, `users`, `security_logs`, `hostel_complaints`).
- **Policy Caching & Invalidation:** `getHostelPolicies()` + `invalidateHostelPoliciesCache()` existed in `src/lib/server/hostelPolicy.js`, but used module-local variables instead of `globalThis`, risking stale cache across Turbopack route chunks. Fixed via `globalThis.__dmiHostelPolicyCache`.
- **Unsafe Blind Retries in `src/lib/db/mysql.js`:** Previous `query()` retried **all** failed SQL operations on transient socket errors or `err?.fatal`, creating duplicate-write risk for `INSERT`/`UPDATE`/`DELETE`. Fixed so retries apply **only** to read-only `SELECT`/`SHOW`/`EXPLAIN`/`DESCRIBE` statements.

---

## 3. Database Query & Index Improvements

- **Added Justified Indexes (Verified `OK` in TiDB Cloud):**
  - `CREATE INDEX idx_hc_created_at ON hostel_complaints (created_at)`
  - `CREATE INDEX idx_outpasses_created_at ON outpasses (created_at)`
  - `CREATE INDEX idx_security_logs_ts ON security_logs (timestamp)`
  - `CREATE INDEX idx_sra_student_id ON student_registration_approvals (student_id, id)`
  - `CREATE INDEX idx_ad_student_id ON allocation_decisions (student_id, id)`
- **Eliminated Duplicate Query in `src/app/api/warden/stats/route.js`:** Merged `outpassAggRows` and `campusOutRows` into one `outpasses o JOIN students s` aggregation query.
- **Fixed `500` Error in `src/app/api/gate/history/route.js`:** Removed nonexistent `sl.qr_token_reference` column reference and sanitized integer `LIMIT` interpolation for `mysql2` prepared statements.

---

## 4. Connection Pool Findings (`src/lib/db/mysql.js`)

- Tuned `connectionLimit` from `5` (`3` on Vercel) to `8` (`5` on Vercel) and `maxIdle` to `4` (`3` on Vercel) to eliminate pool starvation on parallel dashboard queries (`warden/stats`), while keeping `idleTimeout: 30000` and `connectTimeout: 20000`.
- Restricted automatic 1-time transient retry strictly to read-only SQL (`isReadOnlySql(sql)`).
- Added `withTransaction(fn)` helper with guaranteed `conn.release()` in `finally`.

---

## 5. API & Caching Improvements

- `src/lib/server/fallbackPolicy.js`: Memoized `ensureSystemSettingsTable` on `globalThis` and routed `getActiveFallbackPolicy(null)` through the invalidated `getHostelPolicies()` cache.
- `src/lib/server/complaintHelpers.js` & `src/lib/server/webPush.js`: Memoized DDL table initialization on `globalThis` so `CREATE TABLE IF NOT EXISTS` runs at most once per server process.
- `src/app/api/outpass/list/route.js`: Parallelized `query(...)` and `getActiveFallbackPolicy()` via `Promise.all` and added a `LIMIT 300` safety cap when pagination is omitted.
- `src/app/api/security-logs/route.js`: Added `LIMIT 300` safety cap.

---

## 6. Frontend Improvements

- `src/lib/services/passService.js`: Added module-level `inFlightListPassRequests` deduplication map in `listPasses()` so concurrent hooks (`useStudentPasses` + `useMyActivePass`) share one HTTP request.
- `src/hooks/queries/usePasses.js`: Added `inFlightRef`, `1500 ms` focus cooldown, `clearTimeout(initTimer)` cleanup, visibility-aware polling (`document.visibilityState === "visible"`), and increased poll interval from `10 s` to `30 s`.
- `src/hooks/queries/useWardenStats.js`: Added `staleTime: 15000`, `refetchOnWindowFocus: false`, `refetchInterval: 30000`, and `refetchIntervalInBackground: false`.

---

## 7. Security Vulnerabilities Found & Fixed

| Vulnerability | Fix Applied |
|---|---|
| Hardcoded fallback DB password (`"Sakthi@2004"`) in `src/lib/db/mysql.js` | Removed hardcoded fallback password; defaults to `""` when env vars are unset. |
| Unauthenticated `GET /api/students` & missing Warden hostel scope | Added `401` session check, `403` student block, and Boys/Girls hostel isolation. |
| Unauthenticated `GET /api/warden/student-allocations` | Enforced `401`/`403` Warden/Admin/Correspondent session check before querying students. |
| Unauthenticated `GET /api/security-logs` & `GET /api/gate/history` | Added `401`/`403` session checks, student self-scoping, and Boys/Girls Warden isolation. |
| Unauthenticated `GET`/`POST /api/notifications` & student IDOR | Added `401` session check, forced student scoping to authenticated ID, and `403` for student `POST`. |
| Unauthenticated `GET`/`PUT /api/student/profile` & `GET`/`PUT /api/staff/profile` | Added `401`/`403` session checks and forced ownership scoping for students/staff/HOD. |

---

## 8. Before-and-After Benchmarks (`http://127.0.0.1:3099` → TiDB Cloud, 5 runs/endpoint)

| Endpoint | Before p50 (ms) | After p50 (ms) | Before Cold (ms) | After Cold (ms) | Payload (B) | Status |
|---|---:|---:|---:|---:|---:|---|
| `GET /api/health/db` | 104.2 | 82.0 | 115.1 | 67.6 | 149 | **PASS** (`200`) |
| `GET /api/student/profile` | — (`400` w/o param) | 83.9 | — | 211.8 | 2,349 | **PASS** (`200`) |
| `GET /api/outpass/list` (Student) | 187.4 | 137.9 | 799.4 | 1,398.2 | 3,242 | **PASS** (`200`) |
| `GET /api/complaints` (Student) | 408.9 | 279.5 | 2,099.4 | 1,163.6 | 174 | **PASS** (`200`) |
| `GET /api/gate/history` (Student) | — (`500` error) | 81.7 | 165.6 | 155.4 | 1,446 | **PASS** (`200`) |
| `GET /api/warden/stats` | 1,089.6 | **275.3** | 723.7 | **258.6** | 825 | **PASS** (`200`) |
| `GET /api/warden/student-allocations` | 545.6 | **217.5** | 176.0 | 207.6 | 3,854 | **PASS** (`200`) |
| `GET /api/complaints` (Warden) | 246.6 | 214.0 | 1,441.7 | **262.1** | 174 | **PASS** (`200`) |
| `GET /api/notifications` (Warden) | 84.5 | 77.4 | 181.4 | 128.4 | 6,124 | **PASS** (`200`) |
| `GET /api/admin/policies` (Warden) | 134.3 | **71.9** | 185.9 | 152.9 | 972 | **PASS** (`200`) |
| `GET /api/outpass/list` (Staff) | 240.8 | **87.0** | 563.1 | 170.7 | 3,242 | **PASS** (`200`) |
| `GET /api/outpass/list` (HOD) | 212.0 | **90.8** | 348.4 | 156.1 | 3,242 | **PASS** (`200`) |

---

## 9. Regression, Security & Build Results

| Verification | Status | Details |
|---|---|---|
| ESLint (`bunx eslint` on all 17 modified files) | **PASS** | `0` errors (`6` pre-existing unused-var warnings). |
| Production Build (`bun run build`) | **PASS** | `Compiled successfully in 11.7s`, TypeScript `0` errors, `71/71` pages built. |
| API Security & Regression Suite (`34` checks) | **PARTIAL (`33/34`)** | `14/14` unauthenticated `401` checks PASS; `6/7` student `403` role-isolation checks PASS (`GET /api/admin/policies` returned `401` instead of `403`, still blocked); `1/1` Student IDOR check PASS; `12/12` authenticated `200` + zero `password`/`password_hash` leak checks PASS. |
| Live Browser / Mobile / Slow-Network Profiling | **BLOCKED** | Interactive Chrome DevTools / Android mobile browser profiling was not executed in this headless CLI session. |
| Production Vercel Multi-Instance Verification | **BLOCKED** | Only local `next start` → TiDB Cloud was tested; Vercel serverless cold starts and cross-instance cache behavior were not tested. |

---

## 10. Remaining Bottlenecks & Configuration Requirements

1. **TiDB Cloud Geographic RTT (~62–85 ms/query):** Every cold request or multi-query endpoint pays ~65 ms per sequential SQL round-trip from local/remote runtimes to `ap-southeast-1` TiDB Serverless. Deploying Vercel Functions in `sin1` (Singapore) alongside TiDB `ap-southeast-1` minimizes this RTT.
2. **In-Memory Policy Cache Scope:** `globalThis.__dmiHostelPolicyCache` (`15 s` TTL) is per-process; across multiple Vercel serverless instances, policy updates propagate within at most `15 s`.
3. **Environment Variables:** Because the hardcoded fallback DB password was removed from `src/lib/db/mysql.js`, `DB_PASSWORD` (or `DATABASE_URL`/`MYSQL_URL`) must always be configured in `.env.local` and Vercel Project Environment Variables.
