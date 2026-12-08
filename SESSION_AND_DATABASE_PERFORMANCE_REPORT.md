# Seven-Day Session & MySQL First-Connection Performance Report

**Date:** 2026-12-07  
**Branch:** `main` (uncommitted work preserved; zero commits/pushes/merges/deploys)  
**Environment:** Local Next.js 16.4.6 (`http://127.0.0.1:3099`, `next start`) → TiDB Cloud Serverless (`gateway01.ap-southeast-1.prod.aws.tidbcloud.com:4000`, `hostel_management`)

---

## 1. MySQL First-Connection Failure Root Cause & Fix

- **Root Cause:**
  1. On server cold start, `globalThis.__dmiMysqlPool` had `0` open TCP/TLS connections to TiDB Cloud (`~496 ms` cold TLS connect, occasional `connect ETIMEDOUT` observed on cold handshake).
  2. No startup pool warmup ran in `src/instrumentation.js`, so the very first `POST /api/auth/login` paid the full cold TLS connect and failed if a transient socket/connect error occurred after 1 retry.
- **Fix Applied (`src/lib/db/mysql.js`, `src/instrumentation.js`, `src/app/api/auth/login/route.js`):**
  - Added `warmupPool()` called in `src/instrumentation.js` `register()` on Node.js startup.
  - Updated `query()` in `src/lib/db/mysql.js` to allow up to `2` bounded retries with short backoff (`150 ms`, `300 ms`) **strictly for read-only SQL** (`SELECT`, `SHOW`, `EXPLAIN`, `DESCRIBE`) on transient errors (`ECONNRESET`, `ETIMEDOUT`, `PROTOCOL_CONNECTION_LOST`, `EPIPE`, `ECONNREFUSED`, `ER_NET_READ_INTERRUPTED`, `ER_NET_WRITE_INTERRUPTED`). Non-idempotent mutations (`INSERT`/`UPDATE`/`DELETE`) are **never** retried automatically.
  - Updated `POST /api/auth/login` to return `503 DATABASE_UNAVAILABLE` on transient connection failures rather than generic `500`, without ever returning a fake login.

---

## 2. Seven-Day Authentication Session Architecture

- **Database Table (`src/lib/auth/session.js`):**
  - Added `user_sessions` (`id`, `user_id`, `role`, `token_hash`, `created_at`, `last_seen_at`, `expires_at`, `absolute_expires_at`, `revoked_at`, `user_agent`).
- **Cookie & Token Security:**
  - `dmi_session` and companion HMAC-SHA256 `dmi_session_sig` cookies are now set with `httpOnly: true`, `sameSite: "lax"`, `secure` in HTTPS production, and `maxAge: 604800` (7 days).
  - Removed token emission from login JSON response and removed `localStorage` session/token persistence in `src/lib/services/authService.js`.
  - `GET /api/auth/session` verifies HMAC signature, 7-day absolute expiration, non-revoked MySQL `user_sessions` row, and active user/student status, with bounded sliding renewal (`LEAST(DATE_ADD(NOW(), INTERVAL 7 DAY), absolute_expires_at)`, at most once/hour).
  - `POST /api/auth/logout` revokes the session in MySQL (`revoked_at = NOW()`) and clears both HttpOnly cookies.
  - `POST /api/auth/change-password` calls `revokeAllUserSessions(user.id)` to revoke all prior sessions on password change.
  - `src/hooks/use-auth.js` automatically restores sessions from `GET /api/auth/session` on browser refresh or reopen within the 7-day window.

---

## 3. Live Verification & Benchmark Measurements (`http://127.0.0.1:3099` → TiDB Cloud)

### Verification Checks (`10 / 10` PASSED)
| Check | Status | Observed Result |
|---|---|---|
| Cold First Login (`CSE0204`) | **PASS** | `200`, `921.0 ms`, `hasToken: false` |
| 7-Day HttpOnly + SameSite Cookie Flags | **PASS** | `dmi_session` & `dmi_session_sig` with `HttpOnly`, `Max-Age=604800` |
| `GET /api/auth/session` Validation | **PASS** | `200`, `expiresAt` = +7 days |
| Tampered Signature Rejection | **PASS** | `401` |
| `POST /api/auth/logout` Revocation | **PASS** | `200` on logout, `401` when reusing old cookie |
| Warden Login (`WARDEN-001`) | **PASS** | `200` |

### Endpoint Latency (5 runs each on rebuilt `next start`)
| Endpoint | Status | Cold (ms) | Warm p50 (ms) | Max (ms) | Payload (B) |
|---|---|---:|---:|---:|---:|
| `GET /api/auth/session` | 200 | 243.1 | 456.5 | 848.3 | 983 |
| `GET /api/student/profile` | 200 | 880.6 | 181.7 | 880.6 | 2,349 |
| `GET /api/outpass/list` (Student) | 200 | 1,224.6 | 311.7 | 1,224.6 | 3,242 |
| `GET /api/complaints` (Student) | 200 | 2,825.2 | 799.1 | 2,825.2 | 174 |
| `GET /api/notifications` (Student) | 200 | 432.4 | 98.2 | 432.4 | 2,318 |
| `GET /api/warden/stats` | 200 | 1,151.0 | 1,057.3 | 1,199.2 | 825 |
| `GET /api/warden/holiday-outpass` | 200 | 500.6 | 735.6 | 772.9 | 566 |
| `GET /api/warden/student-allocations` | 200 | 355.9 | 505.7 | 892.1 | 3,854 |

### Remaining Issues / Blocked Checks
- **TiDB Cloud Geographic RTT:** Local dev/build machine → Singapore TiDB Cloud Serverless incurs ~62–100 ms/query RTT depending on transient network conditions.
- **Browser UI / Mobile / Vercel Production Multi-Instance Testing:** **BLOCKED** in this headless CLI session (only local `next start` → TiDB Cloud was executed).
