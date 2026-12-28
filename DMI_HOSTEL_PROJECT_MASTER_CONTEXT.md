# DMI College Hostel Management System — Master Technical Context

> **Generated:** 2026-12-23 (Read-Only Audit)  
> **Repository:** `dmi_hostel` (`main` branch at `5533b56`, `dev` & `feat/workflow` present)  
> **Database:** MySQL 8 / TiDB Cloud (`hostel_management`, 36 tables)

---

## 1. Project Overview

The **DMI College Hostel Management System** is a full-stack Progressive Web Application (PWA) built for DMI College of Engineering to digitize hostel administration, student onboarding, room allocation, Local/Home Outpass workflows, Gate QR entry/exit surveillance, hostel complaints, and real-time Web Push notifications across five user roles: **Student**, **Warden** (Boys & Girls), **Staff**, **HOD**, and **Correspondent**.

---

## 2. Technology Stack

| Layer | Technology | Version / Details | Where Used |
| :--- | :--- | :--- | :--- |
| **Framework** | Next.js (App Router + Turbopack) | `16.4.6` | `src/app/`, `src/proxy.ts` |
| **UI Library** | React / React DOM | `19.3.0` | All frontend pages & components |
| **Styling** | Tailwind CSS | `4.3.3` | `src/app/globals.css`, UI components |
| **Runtime & Package Manager** | Bun | `1.4.4` | Scripts, server, DB utilities |
| **State / Server Cache** | `@tanstack/react-query` | `5.108.0` | `src/hooks/queries/*.js`, `AppProviders.jsx` |
| **Forms & Validation** | `react-hook-form`, `zod` | `7.92.0`, `4.6.7` | Student Apply, Profile, Auth forms |
| **Database** | MySQL 8 / TiDB Cloud (`mysql2/promise`) | `3.24.6` | `src/lib/db/mysql.js` |
| **Push Notifications** | `web-push` (VAPID) + Service Worker | `4.0.0` | `src/lib/server/webPush.js`, `public/sw.js` |
| **Media Storage** | Cloudinary | `2.11.0` | `src/lib/server/cloudinary.js`, `/api/student/photo` |
| **QR & Scanner** | `qrcode`, `qrcode.react`, `html5-qrcode` | `1.5.4`, `4.2.0`, `2.3.8` | Gate QR & Student Scanner |
| **Excel Exports** | `write-excel-file` | `4.1.10` | `src/app/api/warden/gate-passes/export/route.js` |
| **Charts & Motion** | `recharts`, `framer-motion`, `sonner`, `lucide-react` | `3.11.0`, `14.14.0`, `2.0.8` | Dashboards, dropdowns, toasts |
| **Hosting** | Vercel (Next.js + Cron) | `vercel.json` | `/api/cron/process-push-outbox` |

---

## 3. Folder Structure

```text
dmi_hostel/
├── public/
│   ├── icons/                     # PWA icons (192x192, 512x512, maskable, apple-touch)
│   ├── images/                    # DMI logo & developer photos
│   ├── manifest.json              # PWA manifest (scope: "/", standalone)
│   └── sw.js                      # Service Worker (cache, push, notificationclick)
├── src/
│   ├── instrumentation.js         # Node startup: MySQL warmup + 2-min outbox interval
│   ├── proxy.ts                   # Global CSRF Origin/Referer/Sec-Fetch-Site guard (/api/*)
│   ├── config/                    # nav.js, permissions.js, roles.js, status.js, workflow.js
│   ├── hooks/
│   │   ├── queries/               # React Query hooks (passes, notifications, stats, etc.)
│   │   └── use-auth.js, usePwa.js, usePolicy.js, usePermissions.js, ...
│   ├── components/
│   │   ├── auth/                  # AuthCard, AuthGuard
│   │   ├── common/                # GreetingCard, PwaInstallCard, DeveloperCard, ...
│   │   ├── department/            # Shared Staff & HOD UI components
│   │   ├── layout/                # DashboardShell, StudentShell, KioskShell, PortalFooter
│   │   ├── notifications/         # NotificationCenter
│   │   ├── oversight/             # Correspondent oversight components
│   │   ├── student/               # PushNotificationCard, ProfileCompletenessBanner
│   │   └── ui/                    # Button, Card, Switch, NotificationBell, DropdownMenu, ...
│   ├── lib/
│   │   ├── auth/                  # password.js (scrypt), session.js, wardenSession.js
│   │   ├── db/                    # mysql.js (singleton pool + transient retry)
│   │   ├── server/                # webPush.js, gateTokenEngine.js, outpassHelpers.js, ...
│   │   ├── services/              # authService.js, passService.js, pushService.js, ...
│   │   └── utils/                 # profileCompletion.js, excelExport.js, format.js, ...
│   └── app/
│       ├── (dashboard)/           # warden/, staff/, hod/, correspondent/
│       ├── (student)/student/     # dashboard, profile, apply, passes, scan, complaints, notifications, letters
│       ├── (kiosk)/gate/          # Live Gate QR display
│       └── api/                   # 51 Next.js Route Handlers
└── vercel.json                    # Vercel Cron: /api/cron/process-push-outbox (0 0 * * *)
```

---

## 4. Architecture Diagram

```mermaid
flowchart LR
  U["Browser / Android PWA"] -->|"HTTPS + dmi_session Cookie"| P["src/proxy.ts (CSRF Guard)"]
  P --> API["Next.js App Router API (/api/*)"]
  API --> AUTH["session.js (HMAC-SHA256 + user_sessions)"]
  API --> DB[("MySQL 8 / TiDB Cloud")]
  API --> CLD["Cloudinary (Profile Photos)"]
  API -->|"after() / Inline"| WP["webPush.js (VAPID, TTL 86400)"]
  WP -->|"HTTP 201"| FCM["FCM / Browser Push Service"]
  WP -->|"Transient Error"| OB["push_delivery_outbox"]
  CRON["Vercel Cron / instrumentation.js"] -->|"CRON_SECRET"| OB
  FCM -->|"Background Push Event"| SW["public/sw.js (showNotification)"]
```

---

## 5. User Roles and Permissions

| Role | Portal Prefix | Scope / Isolation | Key Responsibilities |
| :--- | :--- | :--- | :--- |
| **Student** | `/student/*` | Own `student_id` only | Profile (`80%` threshold), Local/Home Outpass apply, QR gate scan, Complaints, Letters, Notifications |
| **Warden** | `/warden/*` | `assigned_hostel` (`BOYS`, `GIRLS`, or `ALL`) + account-level notification isolation | Student registration approval, Room allocation, Local/Home Outpass clearance, Holiday Mode, Staff/HOD toggles, Complaints, Gate QR & Movement Excel export |
| **Staff** | `/staff/*` | Assigned `department` + `assigned_years` (`staff_profiles`) | Review & recommend/not-recommend Home Outpasses, view dept students |
| **HOD** | `/hod/*` | Assigned `department` + `assigned_years` (`staff_profiles`) | Final department Approve/Reject on Home Outpasses, dept analytics |
| **Correspondent** | `/correspondent/*` | Campus-wide read-only oversight | Overview, department insights, late returns, letters, security logs *(Note: no active `correspondent` row currently in `users`; `CORRESPONDENT-001` exists only in `backup_deleted_accounts`)* |

*(Removed role: `principal` — exists in `users.role` enum and `backup_deleted_accounts` only; no portal routes exist.)*

---

## 6. Complete Student Portal

- **Registration & Approval (`/register`, `/api/auth/register`):** Students register with `account_status = 'PENDING_WARDEN'` until approved by the matching Warden.
- **Profile (`/student/profile`, `/api/student/profile`):** Server-verified ownership via `verifyServerSession`. Uses `calculateProfileCompletion()` (`src/lib/utils/profileCompletion.js`, `80%` threshold required for Outpass; parent details optional; photo not required).
- **Profile Photo (`/api/student/photo`):** Uploads JPG/PNG/WEBP (`<= 5 MB`) to Cloudinary and persists URL to `students.photo_url` + `users.avatar_url`.
- **Apply Outpass (`/student/apply`, `/api/outpass/apply`):** Supports Local Pass (daily limit enforced via IST day range) and Home Pass (unlimited). Displays actual initial status (`Approved`, `Submitted · Pending Staff & HOD Approval`, or `Submitted · Pending Warden Approval`) and auto-scrolls to top on submission.
- **My Passes & Timeline (`/student/passes`, `/student/passes/[id]`, `/api/outpass/list`, `/api/outpass/[id]`):** Live MySQL status, parallelized pass + `pass_timeline` fetch.
- **Gate Scanner (`/student/scan`, `/api/outpass/scanner-eligibility`, `/api/gate/scan-intent`, `/api/gate/movement`):** Scans the Permanent Gate QR (`DMIGATE2`) to record OUT/ENTRY movement.
- **Complaints (`/student/complaints`, `/api/complaints`):** Submit and track hostel complaints with attachments.
- **Notifications & Push (`/student/notifications`, `PushNotificationCard.jsx`):** Shows in-app notifications (`notification_reads` tracks per-student read state for `'all'` broadcasts). `PushNotificationCard` has **no ON/OFF toggle**; shows status (`Notifications Active` / `Permission Needed` / `Blocked in Settings`) and a one-time `Allow Notifications` button + automatic stale-subscription rotation.

---

## 7. Complete Warden Portal

- **Dashboard (`/warden/dashboard`, `/api/warden/stats`):** Restored original 4 colour-coded summary cards (`Total Student`, `In Campus`, `Home Out`, `Pending Request`), Pending Outpass Clearance Queue, and live activity.
- **Boys & Girls Warden Accounts:** `WARDEN-001` (`assigned_hostel: 'ALL'`) and `WARDEN-GIRLS-001` (`assigned_hostel: 'GIRLS'`). `getWardenRecipientsForStudent()` routes Girls Hostel events exclusively to `WARDEN-GIRLS-001` and Boys Hostel events to `WARDEN-001`.
- **Notification Isolation (`/api/notifications`, `/api/notifications/[id]`):** Strictly scoped to authenticated `[authUserId, sessionId]` (never trusts client `?userId=` or `?studentId=`).
- **Student Allocation & Management (`/warden/student-allocation`, `/warden/students`, `/warden/vacated-students`):** Bulk/single accept, reject, room/floor assignment, and vacate workflows.
- **Settings (`/warden/settings`):** Warden Profile name edit, Sign Out, `PushNotificationCard`, `PwaInstallCard`, and 3 optimistic-UI toggles:
  - **Holiday Mode Status** (`/api/warden/holiday-outpass`)
  - **Staff Approval Status** (`/api/warden/approval-controls`)
  - **HOD Approval Status** (`/api/warden/approval-controls`)
- **Gate QR Poster Management (`/warden/gate-qr`, `/api/warden/gate-qr/pdf`):** Displays permanent `DMIGATE2` QR, Live Gate Display link, Print Poster (A4 landscape), and PDF export (no token rotation on refresh/download).
- **Gate Passes & Excel Export (`/warden/gate-passes`, `/api/warden/gate-passes/export`):** Generates `.xlsx` via `write-excel-file`.
- **Announcements (`/warden/announcements`):** Broadcast circulars to students.
- **Complaints (`/warden/complaints`) & Security Log (`/warden/security-log`).**

---

## 8. Staff Portal & HOD Portal

- **Shared Components (`src/components/department/`):** `DepartmentDashboard`, `DepartmentRequests`, `DepartmentStudents`, `DepartmentProfile`.
- **Department Coverage (`staff_profiles`):** `FY` (All Depts Year 1), `CSE`, `IT`, `AI&DS`, `AI&ML`, `CIVIL`, `MECH`, `EEE` (`EEE_STAFF`, `EEE_HOD`), and `ECE` (`ECE_STAFF`, `ECE_HOD`).
- **Workflow:** Staff submits `Recommend` / `Not Recommended` on Home Outpasses (when `Staff Approval Status` is ON). HOD submits final `Approve` / `Reject` (when `HOD Approval Status` is ON). Decisions write to `outpasses`, `outpass_approval_history`, and `pass_timeline`.

---

## 9. Outpass Management Lifecycle

```mermaid
stateDiagram-v2
  [*] --> pending: Student submits (Apply)
  pending --> approved: Holiday Mode Active (Home) / Warden Approve (Local or Fallback)
  pending --> recommended: Staff Recommends (Home)
  recommended --> approved: HOD Approves (Home)
  recommended --> rejected: HOD Rejects (Home)
  pending --> rejected: Staff/HOD/Warden Rejects
  approved --> out: Gate EXIT scan (DMIGATE2)
  out --> returned: Gate ENTRY scan (DMIGATE2)
  out --> overdue: Past expected_return_time
```

- **Local Outpass:** Daily limit per IST calendar day (`409 LOCAL_DAILY_LIMIT` if exceeded). Approved by Warden.
- **Home Outpass:** Unlimited applications. Routes to Staff → HOD; Warden fallback applies when both Staff and HOD statuses are `PENDING`. Holiday Mode auto-approves eligible Home Outpasses (`holiday_outpass_configs`).
- **Idempotency & Sequence:** Uses `idempotency_key` (plus 5-second duplicate payload check) and atomic `outpass_number_sequences` (`OP-YYYY-NNNN`).

---

## 10. Gate Management & Student Movement

1. **Permanent Gate QR (`DMIGATE2`):** Campus-posted QR token signed with HMAC-SHA256 (`GATE_SIGNING_SECRET`, fail-closed if `< 16` chars), persisted in `gate_tokens`, displayed on `/gate` and `/warden/gate-qr`. Legacy `DMIGATE1` bypass has been removed.
2. **Student Outpass QR (`pass.qr_token`):** Per-pass token generated upon approval.
3. **Student Movement (`/api/gate/scan-intent`, `/api/gate/movement`, `/api/gate/verify-scan`):** Records `EXIT` and `ENTRY` in `security_logs` and `gate_movement_summaries`, prevents duplicate scans, flags late returns (`is_late`, `late_minutes`), and rate-limits failed scans via `auth_rate_limits` (`5` failures / `60s`).

---

## 11. Notification & Web Push Architecture

- **In-App Notifications:** Stored in `notifications`; broadcast (`user_id = 'all'`) read states stored per user in `notification_reads`. Dropdown (`NotificationBell.jsx`) displays latest 2 items with `View All Notifications` → `NotificationCenter.jsx`.
- **Web Push (`webPush.js` + `public/sw.js`):**
  - Sends via `web-push` with VAPID auth, `TTL: 86400`, `urgency: "high"`, and batched `endpoint_hash IN (...)` DB status updates.
  - `404`/`410` responses mark only that subscription `is_active = 0`; transient errors queue into `push_delivery_outbox`.
  - Logout (`authService.logout()`) revokes `user_sessions` only and **preserves** `push_subscriptions`.
  - `PushNotificationCard.jsx` auto-rotates stale browser subscriptions (`forceRefresh`) when permission is `granted` and offers one-time `Allow Notifications` when `default`.
- **Cron Worker:** `vercel.json` schedules `/api/cron/process-push-outbox` (`0 0 * * *`), protected by timing-safe `CRON_SECRET`; `src/instrumentation.js` runs `processPushOutboxBatch(25)` every 2 minutes on Node servers with 5-minute DNS error backoff.
- **Verified on Real Android 16 (`V2334` / Chrome `159.0.8154.58`):** App Open (**PASS**), Completely Closed PWA (**PASS**), Screen Locked (**PASS**), Logged Out (**PASS**).

---

## 12. Database Architecture (36 Tables in `hostel_management`)

```mermaid
erDiagram
  users ||--o| students : "id / student_id"
  users ||--o| staff_profiles : "user_id"
  users ||--o{ user_sessions : "user_id"
  users ||--o{ push_subscriptions : "user_id"
  students ||--o{ outpasses : "student_id"
  outpasses ||--o{ outpass_approval_history : "outpass_id"
  outpasses ||--o{ pass_timeline : "pass_id"
  outpasses ||--o{ security_logs : "pass_id"
  outpasses ||--o| gate_movement_summaries : "pass_id"
  students ||--o{ hostel_complaints : "student_id"
  notifications ||--o{ notification_reads : "notification_id"
```

- **Connection Pool (`src/lib/db/mysql.js`):** Singleton `globalThis.__dmiMysqlPool` (`connectionLimit: 5` on Vercel / `8` local, `idleTimeout: 15000`, TLSv1.2 enabled for TiDB Cloud) with automatic retry on transient read-only errors (`HANDSHAKE_SSL_ERROR`, `ECONNRESET`, `ETIMEDOUT`).
- **Redundant / Legacy Tables Observed:** Both `complaints` (legacy) and `hostel_complaints` (active) exist; `outpass_deletion_requests`, `outpass_export_audits`, and `retention_logs` remain in MySQL from the removed Outpass Data Management feature.

---

## 13. API Route Inventory (51 Route Handlers)

- **Auth (7):** `/api/auth/login`, `/api/auth/logout`, `/api/auth/register`, `/api/auth/session`, `/api/auth/check-reg`, `/api/auth/change-password`, `/api/auth/forgot-password`, `/api/auth/reset-password` *(8 routes)*.
- **Student (4):** `/api/student/profile` (`GET`/`PUT`), `/api/student/photo` (`POST`), `/api/student/profile/photo`, `/api/students`.
- **Outpass (6):** `/api/outpass/apply`, `/api/outpass/list`, `/api/outpass/scanner-eligibility`, `/api/outpass/[id]` (`GET`/`PATCH`/`DELETE`), `/api/outpass/[id]/approve`, `/api/outpass/[id]/reject`.
- **Warden & Admin (16):** `/api/warden/stats`, `/api/warden/profile`, `/api/warden/approval-controls`, `/api/warden/holiday-outpass`, `/api/warden/gate-passes/export`, `/api/warden/gate-qr/pdf`, `/api/warden/student-allocations` (+ `[id]`, `accept`, `reject`, `vacate`, `bulk-accept`, `bulk-reject`), `/api/warden/vacated-students` (+ `[id]`), `/api/admin/policies`, `/api/admin/fallback-policy`.
- **Staff & HOD (3):** `/api/staff/profile`, `/api/staff/settings/approval-status`, `/api/hod/settings/approval-status`.
- **Gate & Security (6):** `/api/gate/qr`, `/api/gate/scan-intent`, `/api/gate/movement`, `/api/gate/verify-scan`, `/api/gate/history`, `/api/security-logs`.
- **Complaints (2):** `/api/complaints`, `/api/complaints/[id]`.
- **Notifications & Push (4):** `/api/notifications`, `/api/notifications/[id]`, `/api/push/subscribe`, `/api/push/unsubscribe`.
- **Cron & Health (3):** `/api/cron/process-push-outbox`, `/api/cron/cleanup-outpasses`, `/api/health/db`.

---

## 14. Security Analysis

- **PASS / Strong Controls:**
  - `scrypt` password hashing (`src/lib/auth/password.js`).
  - `HttpOnly`, `SameSite`, HMAC-SHA256 signed 7-day sessions backed by `user_sessions` (`src/lib/auth/session.js`).
  - Global CSRF Origin/Referer/Sec-Fetch-Site validation in `src/proxy.ts`.
  - Parameterized SQL queries across all inspected routes.
  - Persistent MySQL rate limiting (`auth_rate_limits`) for login & gate scan failures.
  - `DMIGATE2` HMAC-SHA256 gate token verification (fail-closed `GATE_SIGNING_SECRET`).
  - `CRON_SECRET` timing-safe protection on `/api/cron/process-push-outbox`.
- **Findings:**
  - **MEDIUM:** `DB_SSL_REJECT_UNAUTHORIZED` defaults to permissive unless explicitly `"true"` in `mysql.js` (line 45).
  - **LOW / INFO:** `SESSION_SECRET` falls back to `GATE_SIGNING_SECRET` or a hardcoded string if `SESSION_SECRET` is unset (`session.js:8-13`). `auth/login` rate-limit and full penetration suite not re-run in this read-only audit.

---

## 15. Performance Analysis

- **Measured TiDB Cloud Baseline:** Initial TLS connection `698–997 ms` (cold) / `2833 ms` via cold `/api/health/db`; warm sequential query `155–170 ms`.
- **Optimizations Already Applied:**
  - Removed `ensureNotificationSchema()` from `GET /api/notifications` hot path (`1238 ms` → `96 ms` unauthenticated cold check).
  - Parallelized independent queries in `POST /api/outpass/apply` and `GET /api/outpass/[id]` (`Promise.all`).
  - Non-blocking `profile_completed` sync via `after()` in `GET /api/student/profile`.
  - Removed artificial `simulateLatency(400, 600)` from `passService.applyPass()`.
  - Batched `push_subscriptions` status updates in `webPush.js` (`1769 ms` → `1284 ms` multi-device broadcast).
  - Deduplicated + 5s cached `pushService.getStatus()`.
- **Remaining Bottlenecks:** Remote TiDB Cloud RTT (`~170 ms/query`), duplicate `/api/notifications?` vs `/api/notifications?studentId=...` React Query keys.

---

## 16. UI, Responsive Design, Testing & Deployment

- **Design System:** White-and-blue (`#3446a5` primary, `#f6f0df` accent on designated headers/footers) with `slate-*` tokens, `Card`, `PageHeader`, `Button`, `Switch` (`48px × 28px` fixed across mobile/desktop), and `DropdownMenu` (`wide` prop on `NotificationBell` displaying latest 2 notifications).
- **Environment Variables Required (Names Only):** `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_SSL`, `GATE_SIGNING_SECRET`, `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `NEXT_PUBLIC_APP_ENV`, `NEXT_PUBLIC_SITE_URL`, and `CRON_SECRET` (for Vercel Cron).
- **Build Verification:** `bun run build` passed across all 78 routes (last run on `main`).

---

## 17. Feature Status Table

| Feature / Module | Status | Notes |
| :--- | :--- | :--- |
| Authentication & 7-Day Sessions | **IMPLEMENTED** | `scrypt` + `user_sessions`; `CORRESPONDENT-001` missing from `users` |
| Student Profile & Cloudinary Photo | **IMPLEMENTED** | `await readSession` fixed; `80%` threshold active |
| Local & Home Outpass Apply/List | **IMPLEMENTED** | Status feedback & error handling fixed; live authenticated E2E pending |
| Warden Dashboard & Approvals | **IMPLEMENTED** | Original card colours restored; optimistic settings toggles |
| Boys/Girls Warden Isolation | **IMPLEMENTED** | Strict account-level notification & hostel routing (`WARDEN-001`, `WARDEN-GIRLS-001`) |
| Staff & HOD Portals (incl. EEE/ECE) | **IMPLEMENTED** | Accounts created; cross-dept browser E2E not yet run |
| Correspondent Oversight Portal | **PARTIALLY IMPLEMENTED** | UI & APIs exist; no active `correspondent` account in `users` |
| Gate QR (`DMIGATE2`) & Movement | **IMPLEMENTED** | Permanent QR + PDF export + HMAC-SHA256 |
| Web Push & Closed-PWA Android | **IMPLEMENTED** | **PASS** verified on physical Android 16 (`V2334`); desktop OS banner **FAIL** (Windows/Chrome setting) |
| Broadcast Read State (`notification_reads`) | **IMPLEMENTED** | Fixed in `notifications` routes (local uncommitted changes in working tree? Check `git status`) |

---

## 18. Known Bugs, Unfinished Work & Recommended Priorities

1. **Restore/Create Active Correspondent Account:** `CORRESPONDENT-001` exists only in `backup_deleted_accounts`; restore into `users` + `staff_profiles` with `hashPassword()`.
2. **Verify `CRON_SECRET` in Vercel Production:** Required for `/api/cron/process-push-outbox` scheduled retries.
3. **Verify Broadcast `notification_reads` Fix Live & Push:** Test marking `'all'` notifications read in the Student Portal and commit/push the latest `notifications` routes.
4. **Student Push Onboarding Coverage:** Students `CSE0204`, `IT0403`, and `MECH0402` currently have `0` active subscriptions; prompt them to visit `/student/notifications` once.
5. **Unify `/api/notifications` React Query Keys:** Ensure `NotificationBell` and `NotificationCenter` share the same query key to eliminate duplicate notification fetches.

---

## 19. Glossary

- **`DMIGATE2`:** HMAC-SHA256 signed permanent campus gate QR token format.
- **Holiday Mode:** Warden setting (`holiday_outpass_configs`) that auto-approves eligible Home Outpasses.
- **Warden Fallback:** Policy allowing Warden approval of a Home Outpass when both Staff and HOD statuses remain `PENDING`.
- **`notification_reads`:** Per-user read-receipt join table for global (`user_id = 'all'`) broadcast notifications.
- **`push_delivery_outbox`:** MySQL retry queue for transient Web Push delivery failures.
