# HOSTEL MANAGEMENT SECURITY AUDIT & VERIFICATION REPORT

**Project:** DMI College Hostel Management System  
**Stack:** Next.js 16.4.6 (App Router / Turbopack), React 19, Tailwind CSS v4, Bun, `mysql2/promise` (TiDB Cloud / MySQL 8), PWA, Web Push, Cloudinary  
**Verification Date:** 2026-12-10  

---

## A. Executive Summary
All server-side code, cryptographic, database, API authorization, rate-limiting, CSRF, and dependency security checks **PASS** locally:
- Asynchronous `scrypt` password hashing (`src/lib/auth/password.js`) with `20/20` MySQL `users` migrated and legacy fallbacks removed.
- Atomic MySQL transaction-backed rate limiting (`auth_rate_limits`) verified under `20` concurrent requests (`15` allowed, `5` blocked with `429`).
- Global CSRF Origin/Referer/Sec-Fetch-Site validation (`src/proxy.ts`).
- `bun audit`: **0 vulnerabilities** (`552` packages checked); `bun run build`: **PASS** (`73/73` pages, `ƒ Proxy (Middleware)`).

However, **browser UI automation (`DevToolsActivePort` unavailable)**, **real-device closed-PWA push delivery (no physical Android/iOS device attached)**, and **Vercel Production environment inspection (`vercel` CLI unavailable)** are **BLOCKED** in this environment. Therefore, per Section 9 acceptance criteria, the project status is:

> **Security remediation completed — browser UI, real-device push, and Vercel production verification BLOCKED (manual verification required before marking production-ready).**

---

## B. Browser and PWA Security Testing

| Check | Status | Evidence / Reason |
| --- | --- | --- |
| 5-Role Auth & Logout API Lifecycle (`student`, `warden`, `staff`, `hod`, `correspondent`) | **PASS** | Temporary `scrypt`-hashed test accounts verified via HTTP: all 5 returned `login: 200`, `session: 200`, `logout: 200`, post-logout `session: 401`, then cleaned up. |
| API Authorization, IDOR, Forged Cookie, SQLi, File Upload | **PASS** | Unauthenticated/forged cookies → `401`; cross-student/role escalations → `403`; SQLi inputs → `200` (parameterized); `text/html` upload → `400`. |
| CSRF Origin & `Sec-Fetch-Site` Rejection | **PASS** | `Origin: https://evil.example.com` and `Sec-Fetch-Site: cross-site` → `403`. |
| Concurrent Rate Limiting (`20` parallel `POST /api/auth/login`) | **PASS** | `15` allowed (`404`), `5` blocked (`429 RATE_LIMITED`). |
| PWA Endpoints (`/manifest.json`, `/sw.js`, `/offline`) | **PASS** | All returned `200`; `manifest.json` `start_url` = `/login?source=pwa`; `sw.js` contains `push` listener and bypasses `/api/`, `/_next/`, `session`, `auth`, `gateQr`. |
| Security HTTP Headers (`/`) | **PASS** | `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(self), microphone=(), geolocation=()`. |
| Live Browser UI, Cookie DevTools, Browser Close/Reopen, QR Camera Cleanup, Mobile Drawer/Dropdowns | **BLOCKED** | Chrome remote debugging `DevToolsActivePort` (`$LOCALAPPDATA\Google\Chrome\User Data\DevToolsActivePort`) is not active (`False`). |

---

## C. Real-Device Push Testing

| Check | Status | Evidence / Reason |
| --- | --- | --- |
| VAPID Key Pair & Subject (`NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`) | **PASS** | `configureWebPush()` returned `true`; public key length `87` chars; private key server-only. |
| Push Subscribe / Get / Unsubscribe API + MySQL `push_subscriptions` | **PASS** | Student test account: `POST /api/push/subscribe` → `200`, `GET /api/push/subscribe` → `200`, `POST /api/push/unsubscribe` → `200`, cleaned up afterward. |
| Android Chrome Installed-PWA & Closed-PWA Delivery | **BLOCKED** | No physical Android device attached in this CLI environment. |
| Desktop Chrome/Edge Push Delivery & Notification Click | **BLOCKED** | Chrome `DevToolsActivePort` unavailable. |
| iOS Installed-PWA Push Delivery | **BLOCKED** | No physical iOS device attached. |

---

## D. Production Environment Verification
- **Local `.env.local` Key Names Present (values not printed):** `NEXT_PUBLIC_APP_ENV`, `NEXT_PUBLIC_SITE_URL`, `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_SSL`, `GATE_SIGNING_SECRET`, `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`.
- **Missing in `.env.local`:** `SESSION_SECRET` (currently falls back to `GATE_SIGNING_SECRET` in `src/lib/auth/session.js`; dedicated `SESSION_SECRET` recommended for production).
- **Database Connectivity (`TiDB Cloud` / `mysql2/promise`):** **PASS** (all required tables verified: `users`, `students`, `user_sessions`, `auth_rate_limits`, `outpasses`, `hostel_complaints`, `notifications`, `push_subscriptions`, `push_delivery_outbox`, `system_settings`).
- **Cloudinary Configuration:** **PASS** (`isCloudinaryConfigured()` returned `true`; `CLOUDINARY_API_SECRET` server-only).
- **Vercel Production / Preview Env Vars & HTTPS Edge:** **BLOCKED** (`vercel` CLI not installed / not authenticated on this host).

---

## E. Security Review
- **Password Hashing:** Upgraded `src/lib/auth/password.js` from synchronous `crypto.scryptSync` to asynchronous `crypto.scrypt` (`promisify(crypto.scrypt)`) so concurrent logins do not block the event loop. Compatible with all existing `scrypt:<salt>:<hex>` hashes.
- **Rate Limiting:** Fixed TOCTOU concurrency race in `src/app/api/auth/login/route.js` using an atomic MySQL transaction (`acquireLoginAttemptSlot` with `INSERT ... ON DUPLICATE KEY UPDATE` + `SELECT` in transaction) and hardened `getClientIp()` to prefer `x-vercel-forwarded-for`. Verified `5/20` concurrent requests blocked (`429`).
- **CSRF Protection:** `src/proxy.ts` enforces `Sec-Fetch-Site`, `Origin`, and `Referer` validation on all state-changing `/api/*` routes.
- **Excel Exports:** `write-excel-file@4.1.10` + `src/lib/utils/excelExport.js` replaced `xlsx@0.18.5`; `objectsToCsv` verified with RFC-4180 quoting (`"Test, ""User"""`). Browser file-download UI remains **NOT VERIFIED** without Chrome.
- **Dependency Audit (`bun audit`):** **PASS** — `No vulnerabilities found (checked 552 packages)`.

---

## F. Build & Regression Results
- **ESLint:** **PASS** (`0` errors on modified auth/export/security files)
- **TypeScript & `bun run build`:** **PASS** (`exit code 0`, `73/73` static pages, `ƒ Proxy (Middleware)`)
- **`bun audit`:** **PASS** (`0` vulnerabilities across `552` packages)

---

## G. All Fixes Performed (Latest Pass)
1. `src/lib/auth/password.js` — Converted `hashPassword` and `verifyPassword` to async `crypto.scrypt`.
2. `src/app/api/auth/login/route.js` — Updated to `await verifyPassword(...)`, hardened `getClientIp()` (`x-vercel-forwarded-for`), and replaced non-atomic rate-limit check with atomic MySQL transaction `acquireLoginAttemptSlot()`.
3. `src/app/api/auth/change-password/route.js`, `reset-password/route.js`, `register/route.js` — Updated to `await hashPassword` / `await verifyPassword`.

---

## H. Blocked Tasks & Exact Reasons
1. **Browser & PWA UI Security Tests:** **BLOCKED** — Chrome `DevToolsActivePort` not running on host.
2. **Real-Device Closed-PWA Push Delivery (Android / Desktop / iOS):** **BLOCKED** — No physical Android/iOS device or active Chrome session available.
3. **Vercel Production Environment Inspection:** **BLOCKED** — `vercel` CLI not installed/authenticated on host.

---

## I. Manual Actions Required from Project Owner
1. **Vercel Dashboard:** Verify `SESSION_SECRET`, `GATE_SIGNING_SECRET`, `DATABASE_URL`/`DB_*` (`DB_SSL=true`), `CLOUDINARY_*`, `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, and `CRON_SECRET` are set in Production & Preview environments.
2. **Desktop Browser Checklist:** Log in as all 5 roles on `https://<prod-or-staging-domain>`, inspect `Application → Cookies` (`HttpOnly`, `Secure`, `SameSite=Lax`, `Max-Age=604800`), close and reopen browser to verify session persistence, test Excel downloads on Warden/Correspondent pages, and test QR camera stream stop on close/navigation.
3. **Android Real-Device Checklist:** Install PWA from Chrome → enable notifications → close PWA completely → trigger an outpass approval/announcement → confirm notification arrives on lock screen and tap opens the target page.

---

## J. Final Acceptance Criteria Checklist
- [x] **PASS** — All five roles pass authentication API tests (`scrypt` + `user_sessions`).
- [x] **PASS (API) / BLOCKED (Browser)** — Session persistence, 7-day cap, and revocation work in API/DB; browser close/reopen UI **BLOCKED**.
- [x] **PASS** — Logout immediately revokes sessions (`401` post-logout).
- [x] **PASS** — Unauthorized API access rejected (`401` / `403`).
- [x] **PASS** — CSRF protection works (`403` cross-origin) without blocking same-origin API tests.
- [x] **PASS** — Rate limiting works under `20` concurrent requests (`15` allowed, `5` `429`).
- [ ] **BLOCKED** — PWA UI, offline UI, and camera cleanup in live Chrome.
- [ ] **BLOCKED** — Android installed-PWA & closed-PWA real-device push delivery.
- [ ] **BLOCKED** — Desktop push notification UI delivery.
- [ ] **BLOCKED** — Vercel Production environment variables inspection (`vercel` CLI unavailable).
- [x] **PASS** — Database connectivity & tables verified (TiDB Cloud).
- [x] **PASS** — Cloudinary server-side configuration & upload validation verified.
- [x] **PASS (Code) / BLOCKED (Vercel Edge)** — HTTPS/Secure cookie logic verified in `src/lib/auth/session.js`.
- [ ] **NOT VERIFIED (Browser Download)** — `objectsToCsv` & build pass; browser `.xlsx` download click not run without Chrome.
- [x] **PASS** — `bun audit` (`0` vulnerabilities).
- [x] **PASS** — Production build (`bun run build`, `73/73` pages).
- [x] **PASS** — No critical unresolved local code/dependency security issues remain.

**Final Decision:** **NOT YET MARKED PRODUCTION-READY** — Local code, database, API, and dependency security checks **PASS**, while live Browser UI, Real-Device Closed-PWA Push, and Vercel Production Env verification remain **BLOCKED** pending manual execution.
