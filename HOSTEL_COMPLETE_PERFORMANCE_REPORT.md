# Hostel Complete Performance Report

**Date:** 2026-12-08  
**Environment:** Local Next.js 16.4.6 (`next start` on `http://127.0.0.1:3099`) → TiDB Cloud Serverless (`gateway01.ap-southeast-1.prod.aws.tidbcloud.com:4000`, `hostel_management`)

---

## 1. Optimizations Applied
1. **Consolidated `GET /api/warden/stats`:** Reduced 4 concurrent pool queries to 2 queries (1 combined scalar-subquery summary + 1 `recentPasses` query), eliminating TiDB Cloud connection burst `ECONNRESET` errors.
2. **Lightweight `summaryOnly=1` Mode for `/api/warden/holiday-outpass`:** Added `getActiveHolidayConfigForScope(scope)` used by `/warden/settings`, avoiding the 200-row audit log join and summary aggregation on Settings page load.
3. **Role-Scoped `security_logs` Join in `GET /api/outpass/list`:** Skipped the `security_logs GROUP BY pass_id` derived join for `student`, `staff`, and `hod` roles that do not consume `last_gate_id`.
4. **Hardened Pool & Transaction Recovery (`src/lib/db/mysql.js`, `src/instrumentation.js`):** Startup `warmupPool()`, `idleTimeout: 15000`, `keepAliveInitialDelay: 5000`, 2 bounded retries strictly for read-only SQL, and stale-socket recovery on `beginTransaction()` inside `withTransaction()`.

---

## 2. Before-and-After Measurements (`http://127.0.0.1:3099` → TiDB Cloud, 5 runs/endpoint)

| Endpoint | Before p50 (ms) | After p50 (ms) | Before Cold (ms) | After Cold (ms) | Payload (B) |
|---|---:|---:|---:|---:|---:|
| `GET /api/outpass/list` (Student) | 100.7 | **96.6** | 10,563.2 | **1,057.6** | 3,242 |
| `GET /api/outpass/list` (Staff) | 105.4 | **92.0** | 223.0 | **164.4** | 3,242 |
| `GET /api/outpass/list` (HOD) | 103.3 | 106.6 | 177.1 | 211.2 | 3,242 |
| `GET /api/warden/stats` | 759.3 (`500` max 14,892) | **219.3** (`200 OK`) | 610.3 | **372.2** | 825 |
| `GET /api/warden/holiday-outpass` (`summaryOnly=1`) | 221.0 | **138.9** | 972.3 | **244.7** | **68** (was 2,981) |
| `GET /api/students` (Warden) | 200.3 | **170.1** | 247.7 | 282.6 | 4,158 |
| `GET /api/warden/approval-controls` | 71.1 | **68.0** | 270.4 | **189.4** | 85 |
| `GET /api/push/subscribe` | 66.4 | 70.0 | 335.8 | 148.4 | 284 |

---

## 3. Remaining Bottlenecks & Deployment Requirements
- **Local-to-Singapore TiDB Cloud RTT:** Remote TLS/TCP round-trips from local Windows to `ap-southeast-1` TiDB Serverless introduce baseline ~65–95 ms per SQL round-trip and occasional transient `ECONNRESET` spikes (`13.4s` on cold `/api/complaints`, `9.8s` spike on `/api/student/profile`). Deploying Vercel Functions in `sin1` (Singapore) co-located with TiDB `ap-southeast-1` is recommended.
- **Browser / Mobile Network Simulation:** **BLOCKED** in this headless CLI session (measured API/DB server timings only).
