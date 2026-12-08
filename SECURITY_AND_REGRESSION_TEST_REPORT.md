# Security & Regression Test Report

**Date:** 2026-12-08  
**Branch:** `main` (uncommitted work preserved; zero commits/pushes/merges/deploys)

---

## 1. Security Controls Verified
- **Seven-Day HttpOnly Session (`src/lib/auth/session.js`):**
  - `dmi_session` and HMAC-SHA256 `dmi_session_sig` cookies set with `HttpOnly: true`, `SameSite: "lax"`, `Secure` on HTTPS, and `Max-Age: 604800` (7 days), backed by `user_sessions` in MySQL with bounded sliding renewal, `/api/auth/logout` revocation, and password-change session revocation.
- **Push Subscription Security (`src/app/api/push/subscribe/route.js`, `unsubscribe/route.js`):**
  - Verified via `verifyServerSession(request)` (HMAC + MySQL session check); user identity resolved strictly from server session; HTTPS-only endpoint validation prevents SSRF/non-HTTPS push endpoints; private VAPID key never exposed.
- **Warden-Only Approval Controls (`src/app/api/warden/approval-controls/route.js`, `holiday-outpass/route.js`):**
  - Only authenticated Wardens can modify Holiday Mode Status, Staff Approval Status, and HOD Approval Status; `PUT` on `/api/staff/settings/approval-status` and `/api/hod/settings/approval-status` returns `403`.
  - Boys/Girls Warden hostel isolation enforced server-side.
- **Directory, Profile, Notification & Gate Log Hardening:**
  - Enforced `401`/`403`/self-scoping across `/api/students`, `/api/warden/student-allocations`, `/api/security-logs`, `/api/gate/history`, `/api/notifications`, `/api/student/profile`, and `/api/staff/profile`; removed hardcoded fallback DB password from `src/lib/db/mysql.js`.

---

## 2. Executed Test Suites & Build Verification
| Suite / Check | Status | Result |
|---|---|---|
| Production Build (`bun run build` after final edit) | **PASS** | `Compiled successfully in 1919ms`, TypeScript `0` errors, `72/72` pages built. |
| ESLint (`bunx eslint` on all modified Web Push & Settings files) | **PASS** | `0` errors. |
| Web Push Security & Multi-Device Suite (`test_push_and_security.mjs`) | **PASS (`6 / 6`)** | `401` unauth, `400` non-HTTPS endpoint, no private VAPID leak, multi-device upsert & per-device unsubscribe. |
| Warden-Only 3-Toggle & Backend Enforcement Suite (`test_warden_only_controls.mjs`) | **PASS (`9 / 9`)** | `401`/`403` RBAC, Staff/HOD `OFF` blocks `/approve` & `/reject` (`403`), Holiday `ON → OFF` persisted in MySQL. |
| 7-Day Session & Holiday Lifecycle Suite (`verify_holiday_session_perf.mjs`) | **PASS (`10 / 10`)** | Cold first login `200`, `HttpOnly` + `Max-Age=604800`, tampered sig `401`, logout revocation `401`, Holiday RBAC & lifecycle. |
| Interactive Browser / Mobile Device / Physical Push Delivery | **BLOCKED** | Not executed in this headless CLI session. |
