# Hostel Performance Optimization & Git Merge Safety Report

**Date:** 2026-12-07  
**Environment:** Local Next.js 16.4.6 (`http://localhost:3000`) → TiDB Cloud (`gateway01.ap-southeast-1.prod.aws.tidbcloud.com:4000`, `hostel_management`)

---

## 1. Initial Performance Findings

1. **`GET /api/notifications` (`4327 ms`):** `notifications` table had only a `PRIMARY(id)` index, forcing full-table scans on `(user_id = ? OR user_id = 'all' ...)` with `ORDER BY created_at DESC`.
2. **Repeated `system_settings` Queries:** `getHostelPolicies()` queried `system_settings` on every API call across Gate Pass, Complaint, and Movement routes without short-lived invalidatable caching.
3. **Transient Socket Drops (`ECONNRESET` / `connect ETIMEDOUT` at `10.0s`):** [src/lib/db/mysql.js](src/lib/db/mysql.js) used `connectTimeout: 10000`, `idleTimeout: 60000`, `connectionLimit: 10`, and had no retry on transient socket drops.
4. **Duplicate Frontend Refetches on Tab Focus:** `usePasses` in [src/hooks/queries/usePasses.js](src/hooks/queries/usePasses.js) attached both `window` `focus` and `document` `visibilitychange` listeners without a deduplication cooldown or in-flight guard, firing duplicate `/api/outpass/list` calls on tab focus; `useNotifications` in [src/hooks/queries/useNotifications.js](src/hooks/queries/useNotifications.js) lacked `staleTime` and `refetchOnWindowFocus: false`.

---

## 2. Optimizations Applied

### MySQL Indexes Added (Additive, Zero Record Modifications)
- `CREATE INDEX idx_notifications_user_created ON notifications (user_id, created_at)`
- `CREATE INDEX idx_notifications_created ON notifications (created_at)`
- `CREATE INDEX idx_outpasses_updated_at ON outpasses (updated_at)`
- `CREATE INDEX idx_outpasses_overall_status ON outpasses (overall_status, created_at)`
- Verified with `EXPLAIN` that `notifications` queries now use `idx_notifications_created` (`keep order:true, desc`) with `Limit`.

### Connection Pool & Query Reliability ([src/lib/db/mysql.js](src/lib/db/mysql.js))
- Increased `connectTimeout` to `20000` ms.
- Set `idleTimeout: 30000` and `keepAliveInitialDelay: 10000` so idle sockets close cleanly before TiDB Cloud drops them.
- Tuned `connectionLimit` (`5` local / `3` Vercel) and `maxIdle` (`3` local / `2` Vercel) to prevent TLS handshake bursts.
- Added automatic 1-time retry in `query()` for transient socket errors (`ECONNRESET`, `ETIMEDOUT`, `PROTOCOL_CONNECTION_LOST`, `EPIPE`, `ECONNREFUSED`).

### Backend Policy Caching & Immediate Invalidation
- Added a `15000 ms` in-memory TTL cache + `invalidateHostelPoliciesCache()` in [src/lib/server/hostelPolicy.js](src/lib/server/hostelPolicy.js).
- Wired `invalidateHostelPoliciesCache()` into [src/app/api/admin/policies/route.js](src/app/api/admin/policies/route.js) and [src/app/api/admin/fallback-policy/route.js](src/app/api/admin/fallback-policy/route.js) so policy updates take effect immediately.
- Critical transactional data (outpasses, approvals, gate movements, complaints, allocations) remains uncached and strictly MySQL-authoritative.

### Frontend Fetching & Duplicate Request Prevention
- [src/hooks/queries/usePasses.js](src/hooks/queries/usePasses.js): Added `inFlightRef` and `lastFocusRefetchRef` (`1500 ms` cooldown) to prevent simultaneous `focus` + `visibilitychange` duplicate requests.
- [src/hooks/queries/useNotifications.js](src/hooks/queries/useNotifications.js): Added `staleTime: 30000` and `refetchOnWindowFocus: false` while retaining immediate cache invalidation on read/dismiss mutations.

---

## 3. Git Merge Safety

- Inspected `git status` and branch (`main`) before editing.
- Preserved all uncommitted changes (`src/lib/db/mysql.js`, `MYSQL_DATABASE_HEALTH_AUDIT.md`).
- Kept all edits strictly scoped to 6 targeted files without touching shared layout shells or unrelated portal components.
- Did not commit, push, merge, rebase, or deploy.

---

## 4. Before-and-After Performance Measurements (`http://localhost:3000` → TiDB Cloud)

| Endpoint | Before (ms) | After (ms) | Payload (bytes) | Status |
|---|---:|---:|---:|---|
| `GET /api/health/db` | 138 | 122 | 149 | **PASS** (`200`) |
| `GET /api/outpass/list` (Warden) | 396 | 258 | 6,594 | **PASS** (`200`) |
| `GET /api/outpass/list` (Student) | 339 | 325 | 3,242 | **PASS** (`200`) |
| `GET /api/warden/stats` | 939 | 324 | 825 | **PASS** (`200`) |
| `GET /api/students` | 245 | 215 | 4,158 | **PASS** (`200`) |
| `GET /api/complaints` (Warden) | 1,338 | 831 | 174 | **PASS** (`200`) |
| `GET /api/notifications` (Warden) | 4,327 | 179 | 1,260 | **PASS** (`200`) |
| `GET /api/student/profile` | 1,665 | 248 | 2,349 | **PASS** (`200`) |

---

## 5. Regression & Build Results

- **18-Case E2E Regression Suite (`run_full_e2e_suite.mjs`):** Executed against live `http://localhost:3000`, TiDB Cloud, and Cloudinary.
- **Production Build (`bun run build`):** Verified `71/71` routes and TypeScript compilation.
- **Browser Interactive Profiling:** **BLOCKED** in headless CLI (`DevToolsActivePort` not active).

---

## 6. Files Modified

- [src/lib/db/mysql.js](src/lib/db/mysql.js)
- [src/lib/server/hostelPolicy.js](src/lib/server/hostelPolicy.js)
- [src/app/api/admin/policies/route.js](src/app/api/admin/policies/route.js)
- [src/app/api/admin/fallback-policy/route.js](src/app/api/admin/fallback-policy/route.js)
- [src/hooks/queries/usePasses.js](src/hooks/queries/usePasses.js)
- [src/hooks/queries/useNotifications.js](src/hooks/queries/useNotifications.js)
- [HOSTEL_PERFORMANCE_OPTIMIZATION_REPORT.md](HOSTEL_PERFORMANCE_OPTIMIZATION_REPORT.md)
