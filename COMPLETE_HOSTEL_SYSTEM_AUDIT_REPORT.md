# COMPLETE HOSTEL SYSTEM AUDIT REPORT

**Project:** DMI College Hostel Management System  
**Stack:** Next.js 16.4.6 (App Router / Turbopack), React 19, Tailwind CSS v4, Bun, `mysql2/promise` (TiDB Cloud / MySQL 8)  
**Audit Date:** 2026-12-10  

---

## 1. Project Architecture
- **Frontend:** Next.js App Router organized by role route groups:
  - `(student)` (`src/app/(student)/student/*`) wrapped in `AuthGuard` + `StudentShell`
  - `(dashboard)` (`src/app/(dashboard)/{warden,staff,hod,correspondent}/*`) wrapped in `AuthGuard` + `DashboardShell`
  - `(kiosk)` (`src/app/(kiosk)/gate/page.jsx`)
  - Shared/public routes (`/`, `/login`, `/register`, `/forgot-password`, `/change-password`, `/offline`, `/unauthorized`, `/developer-credentials`)
- **Backend:** Next.js Route Handlers under `src/app/api/**` backed by `src/lib/db/mysql.js` connection pool (`connectionLimit: 5` on Vercel / `8` local, `maxIdle: 3`/`4`, `idleTimeout: 15000`, TLS 1.2, read-only retry on transient socket errors, zero retry on mutations).
- **Auth & Sessions:** `src/lib/auth/session.js` issues 7-day `HttpOnly` cookies (`dmi_session` + HMAC-SHA256 `dmi_session_sig`) backed by the `user_sessions` MySQL table (`revoked_at`, `expires_at`, `absolute_expires_at`, bounded sliding renewal).

---

## 2. Feature Inventory
- **Authentication & Sessions:** Login, 7-day persistent session restoration, explicit logout, first-login password change, forgot/reset password, registration (`PENDING_WARDEN` -> Warden approval).
- **Student Portal:** Dashboard, profile editing + 80% completion gate, Cloudinary profile photo upload, Local/Home outpass application, Gate QR scanning, Pass history/PDF, Complaints + Cloudinary attachments, Notifications + Web Push, Developer Credentials link on Profile.
- **Warden Portal:** Dashboard stats, Students directory, Student allocation (single/bulk accept/reject/vacate), Vacated students, Outpass approvals & fallback, Gate QR posters, Gate passes, Complaints management, Security log, Announcements, Settings (`Holiday Mode Status`, `Staff Approval Status`, `HOD Approval Status`, `Warden Profile` name edit, `PushNotificationCard`, `Sign Out`).
- **Staff & HOD Portals:** Dashboard, Department students, Home Outpass requests (`Recommend`/`Not Recommended` for Staff, `Approve`/`Reject` for HOD), Profile, Push notifications.
- **Correspondent Portal:** Overview, Department insights, Late returns, Security log, Letters.
- **PWA & Push:** `public/sw.js` (network-first navigation, `/offline` fallback, background `push` & `notificationclick`), `push_subscriptions` + `push_delivery_outbox` in MySQL.
- **Exclusions Verified:** No Hostel Attendance pages, APIs, or MySQL tables exist.

---

## 3. API Endpoint Inventory
46 Route Handlers discovered under `src/app/api/**` plus 2 upload handlers under `src/app/uploads/**`:
- **Auth (7):** `/api/auth/login`, `/api/auth/logout`, `/api/auth/session`, `/api/auth/register`, `/api/auth/check-reg`, `/api/auth/change-password`, `/api/auth/forgot-password`, `/api/auth/reset-password`
- **Student (4):** `/api/student/profile`, `/api/student/photo`, `/api/student/profile/photo`, `/api/students`
- **Outpass (6):** `/api/outpass/apply`, `/api/outpass/list`, `/api/outpass/[id]`, `/api/outpass/[id]/approve`, `/api/outpass/[id]/reject`, `/api/outpass/scanner-eligibility`
- **Warden (12):** `/api/warden/stats`, `/api/warden/profile`, `/api/warden/approval-controls`, `/api/warden/holiday-outpass`, `/api/warden/student-allocations`, `/api/warden/student-allocations/bulk-accept`, `/api/warden/student-allocations/bulk-reject`, `/api/warden/student-allocations/[id]`, `/api/warden/student-allocations/[id]/accept`, `/api/warden/student-allocations/[id]/reject`, `/api/warden/student-allocations/[id]/vacate`, `/api/warden/vacated-students`, `/api/warden/vacated-students/[id]`
- **Staff/HOD (3):** `/api/staff/profile`, `/api/staff/settings/approval-status`, `/api/hod/settings/approval-status`
- **Complaints (2):** `/api/complaints`, `/api/complaints/[id]`
- **Gate & Security (6):** `/api/gate/qr`, `/api/gate/scan-intent`, `/api/gate/verify-scan`, `/api/gate/movement`, `/api/gate/history`, `/api/security-logs`
- **Notifications & Push (4):** `/api/notifications`, `/api/notifications/[id]`, `/api/push/subscribe`, `/api/push/unsubscribe`
- **Admin, Cron & Health (4):** `/api/admin/policies`, `/api/admin/fallback-policy`, `/api/cron/cleanup-outpasses`, `/api/health/db`

---

## 4. Database Table & Relationship Audit (MySQL `hostel_management`)
Inspected live tables via `SHOW TABLES`, `SHOW COLUMNS`, and `SHOW INDEX`:
- Core tables: `users` (20 rows), `students` (5 rows), `staff_profiles` (15 rows), `user_sessions` (32 rows), `outpasses` (3 rows), `outpass_approval_history` (5 rows), `outpass_number_sequences` (1 row), `pass_timeline` (9 rows), `security_logs` (4 rows), `gate_movement_summaries` (2 rows), `gate_tokens` (21 rows), `hostel_complaints` (0 rows), `hostel_complaint_attachments` (0 rows), `hostel_complaint_history` (0 rows), `complaint_number_sequences` (1 row), `holiday_outpass_configs` (13 rows), `holiday_outpass_logs` (1 row), `notifications` (14 rows), `push_subscriptions` (7 rows), `push_delivery_outbox` (0 rows), `allocation_decisions` (5 rows), `student_registration_approvals` (5 rows), `student_photos` (5 rows), `system_settings` (3 rows), `audit_logs` (16 rows), `retention_logs` (126 rows), `password_resets` (3 rows), `student_id_sequences` (4 rows), `backup_deleted_accounts` (5 rows), `letters` (0 rows), `complaints` (0 rows, legacy unused).
- Read-only integrity checks executed:
  - Duplicate `student_id` in `students`: **0**
  - Duplicate `pass_number` in `outpasses`: **0**
  - Orphaned `outpasses` without matching `students`: **0**

---

## 5. Role-Based Workflow Audit
- **Student, Warden, Staff, HOD, Correspondent:** All 5 roles retain their dedicated layouts, `AuthGuard` protections, and `getHomeRoute(role)` redirects.
- **Boys/Girls Warden Isolation:** Enforced server-side in `/api/warden/stats`, `/api/students`, `/api/outpass/list`, `/api/outpass/[id]`, `/api/warden/student-allocations`, `/api/warden/vacated-students`, `/api/security-logs`, and `/api/complaints` using `users.assigned_hostel` + `normalizeHostelScope`.
- **Department Scoping (Staff/HOD):** Enforced server-side via `FY_STAFF`/`FY_HOD` and `*_STAFF`/`*_HOD` department prefixes.

---

## 6. Confirmed Bugs & Root Causes
1. **HTTP 500 on Paginated `/api/students` and `/api/outpass/list`:**
   - **Root Cause:** `LIMIT ? OFFSET ?` bound via `mysql2/promise` `pool.execute(...)` triggered `ER_WRONG_ARGUMENTS: Incorrect arguments to LIMIT` on TiDB Cloud / MySQL 8. Same latent pattern existed in `/api/warden/vacated-students` and `/api/warden/student-allocations`.
2. **Unsigned / Forged `dmi_session` Cookie Bypass in `verifyServerSession`:**
   - **Root Cause:** `src/lib/auth/session.js` only checked `dmi_session_sig` and `user_sessions` `if (parsed.sid)` was present; omitting `sid` bypassed HMAC signature and revocation checks.
3. **Unauthenticated Access & IDOR Vectors on Outpass & Gate APIs:**
   - **Root Cause:** `GET /api/outpass/[id]` had no auth check; `PATCH`/`DELETE /api/outpass/[id]`, `POST /api/outpass/apply`, `POST /api/gate/verify-scan`, and `PUT /api/student/profile` either parsed unverified `dmi_session` JSON or fell back to `body.studentId` / `body.role` / `x-user-role`.
4. **Duplicate DB Query in Outpass Approval:**
   - **Root Cause:** `POST /api/outpass/[id]/approve` queried `getApprovalControlStatus(STAFF_APPROVAL_SETTING_KEY)` twice sequentially.

---

## 7. Files Changed & APIs Fixed
- `src/lib/auth/session.js` — Required `parsed.sid`, `parsed.exp`, and `dmi_session_sig` HMAC + `user_sessions` check on every `verifyServerSession` call (closing forged unsigned cookie bypass).
- `src/app/api/students/route.js` — Switched to `verifyServerSession`; replaced `LIMIT ? OFFSET ?` with validated integer interpolation.
- `src/app/api/outpass/list/route.js` — Switched to `verifyServerSession`; replaced `LIMIT ? OFFSET ?` with validated integer interpolation; replaced `DISTINCT student_photos` derived table join with `EXISTS(...)`.
- `src/app/api/warden/vacated-students/route.js` & `src/app/api/warden/student-allocations/route.js` — Replaced `LIMIT ? OFFSET ?` with validated integer interpolation.
- `src/app/api/outpass/[id]/route.js` — Added `verifyServerSession` + ownership/role/hostel/department checks on `GET`, `PATCH`, and `DELETE`; removed `body.role`/`body.studentId` fallback.
- `src/app/api/outpass/apply/route.js` — Enforced `verifyServerSession` (`401` if unauthenticated) and student ownership.
- `src/app/api/gate/verify-scan/route.js` — Enforced `verifyServerSession` (`401` if unauthenticated) and removed unauthenticated `body.studentId` fallback.
- `src/app/api/outpass/[id]/approve/route.js` & `src/app/api/outpass/[id]/reject/route.js` — Switched to `verifyServerSession`; removed duplicate `STAFF_APPROVAL_SETTING_KEY` query in `approve`.
- `src/app/api/student/profile/route.js`, `src/app/api/notifications/route.js`, `src/app/api/gate/history/route.js`, `src/app/api/security-logs/route.js`, `src/app/api/admin/policies/route.js`, `src/app/api/admin/fallback-policy/route.js` — Upgraded cookie verification to `verifyServerSession` and removed client `x-user-role`/`body.callerRole` trust in `PUT /api/student/profile`.

---

## 8. Database Queries Optimized & Indexes
- **Queries Optimized:**
  - `GET /api/outpass/list`: Replaced `LEFT JOIN (SELECT DISTINCT student_id, 1 FROM student_photos) ... ON OR` with `EXISTS(SELECT 1 FROM student_photos sp_idx WHERE ...)`.
  - `POST /api/outpass/[id]/approve`: Removed redundant second `system_settings` lookup for Staff approval status.
- **Indexes:** Existing composite indexes (`idx_us_user_active`, `idx_outpasses_status_created`, `idx_outpasses_dept_year`, `idx_students_occupancy_dept_year`, `idx_hc_hostel_status_created`, `idx_notifications_user_created`, `idx_security_logs_student_ts`) were verified via `SHOW INDEX`. No new indexes were added.

---

## 9. Security Issues Identified & Fixed
- **Forged/Unsigned Cookie Bypass (`session.js`):** Fixed — forged `dmi_session` without `sid`+`sig` now returns `401` across `/api/students`, `/api/outpass/list`, `/api/auth/session`, `/api/outpass/[id]/approve`.
- **Unauthenticated `GET /api/outpass/[id]` & `POST /api/outpass/apply` & `POST /api/gate/verify-scan`:** Fixed — all now return `401` when unauthenticated.
- **Role/Header Spoofing (`x-user-role: admin` on `PUT /api/student/profile`):** Fixed — returns `401`/`403` when targeting another student.

---

## 10. Session & Notification Audit
- **Session Lifecycle:** 7-day `HttpOnly`, `SameSite=Lax`, `Path=/`, `Max-Age=604800`, `Expires` (+7d) cookies verified in earlier and current test runs; `user_sessions` enforces expiration (`401 SESSION_EXPIRED`) and explicit logout revocation (`401`).
- **Notifications & Push:** `notifications` + `push_subscriptions` + `push_delivery_outbox` + `public/sw.js` are wired; production push delivery depends on valid VAPID keys in deployment environment variables.

---

## 11. Before / After Performance Benchmarks (Local Dev -> TiDB Cloud)
Baseline DB pool: Cold acquire `685.8 ms`, Warm acquire `p50: 0.2 ms`, Query `p50: 86.5 ms` (`p95: 93.9 ms`).

| Endpoint | Baseline Status & Latency | Post-Fix Status & Latency |
| --- | --- | --- |
| `GET /api/students?page=1&limit=25` (warden) | **500** (`p50: 220.1ms`, `max: 694.6ms`) | **200** (`p50: 328.4ms`, `max: 1657.4ms`, `4192 B`) |
| `GET /api/outpass/list?page=1&limit=25` (warden) | **500** (`p50: 169.4ms`, `max: 346.2ms`) | **200** (`p50: 403.5ms`, `max: 422.8ms`, `9905 B`) |
| `GET /api/warden/student-allocations?page=1&limit=25` | **200** (`p50: 301.6ms`, `max: 2232.6ms`) | **200** (`p50: 239.4ms`, `max: 365.6ms`, `3888 B`) |
| `GET /api/warden/stats` | **200** (`p50: 275.4ms`, `max: 587.9ms`) | **200** (`p50: 173.4ms`, `max: 368.5ms`, `1071 B`) |
| `GET /api/complaints` (warden) | **200** (`p50: 367.4ms`, `max: 3052.9ms`) | **200** (`p50: 264.3ms`, `max: 685.6ms`, `174 B`) |
| `GET /api/student/profile` | **200** (`p50: 116.6ms`, `max: 178.6ms`) | **200** (`p50: 216.8ms`, `max: 371.0ms`, `2349 B`) |
| `GET /api/outpass/list` (staff) | **200** (`p50: 132.7ms`, `max: 228.9ms`) | **200** (`p50: 233.9ms`, `max: 291.9ms`, `6555 B`) |

*(Note: Remote TiDB Cloud RTT is ~86 ms per round-trip; endpoints executing `verifyServerSession` + business query perform 2 sequential round-trips.)*

---

## 12. Regression Test Results
- **Paginated `/api/students` & `/api/outpass/list`:** **PASS** (`200 OK`)
- **Forged Unsigned Cookie Rejection (`/api/students`, `/api/outpass/list`, `/api/auth/session`, `/api/outpass/[id]/approve`):** **PASS** (`401`)
- **Unauthenticated IDOR Rejection (`/api/outpass/[id]`, `/api/outpass/apply`, `/api/gate/verify-scan`):** **PASS** (`401`)
- **Role Restriction (`student` -> `PUT /api/admin/policies`, `PUT /api/student/profile` w/ spoofed header):** **PASS** (`403` / `401`)
- **MySQL Read-Only Integrity Checks (`duplicateStudentIds`, `duplicatePassNumbers`, `orphanedOutpasses`):** **PASS** (`0` issues)
- **ESLint (modified files) & `bun run build` (`73/73` pages, TypeScript):** **PASS** (`exit code 0`)
- **Correspondent Login:** **NOT TESTED** (no `correspondent` user row in local DB)
- **Live Browser UI / Camera QR / Cloudinary Upload / Mobile Push UI:** **BLOCKED BY ENVIRONMENT** (Chrome remote debugging `DevToolsActivePort` unavailable)

---

## 13. Remaining Issues & Required Manual Configuration
1. **Remote DB Round-Trip Latency (~86 ms/query):** Adding `verifyServerSession` to all endpoints improves security (`user_sessions` revocation check) at the cost of ~1 extra TiDB RTT per API call; deploying Next.js in the same region as TiDB Cloud will significantly reduce RTT.
2. **Correspondent Test Account:** Local DB has 0 `correspondent` rows; seed one if Correspondent live testing is needed.
3. **Production Environment Variables:** Ensure `SESSION_SECRET`, `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, and `DATABASE_URL` / `DB_*` are configured in production.
