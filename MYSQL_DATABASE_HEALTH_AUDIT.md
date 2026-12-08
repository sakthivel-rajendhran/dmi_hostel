# MySQL Database Health Check & Data Integrity Audit Report

**Audit Date:** 2026-12-07  
**Target Database:** TiDB Cloud (`gateway01.ap-southeast-1.prod.aws.tidbcloud.com:4000`, database `hostel_management`, TLS/SSL enabled)  
**Connection Layer:** [src/lib/db/mysql.js](src/lib/db/mysql.js) (`mysql2/promise`)

---

## 1. Database Connection Status

- **Direct `testConnection()` (`SELECT 1 AS connected`):** **PASS** (`{"ok":true,"connected":true}`, `676 ms`)
- **Local App (`/api/health/db` on `http://localhost:3000`):** **PASS** (`status: "connected"`, pointing to `gateway01.ap-southeast-1.prod.aws.tidbcloud.com`)
- **Production App (`/api/health/db` on `https://dmi-hostel-management.vercel.app`):** **PASS** (`status: "connected"`, pointing to `gateway01.ap-southeast-1.prod.aws.tidbcloud.com`)
- **Environment Consistency:** Both local `.env.local` and Vercel Production point to the same TiDB Cloud `hostel_management` cluster. Local `127.0.0.1:3306` MySQL was not audited separately because `.env.local` is configured for TiDB Cloud.

---

## 2. Schema Verification (`27` Tables Inspected)

All `27` tables in `hostel_management` were inspected via `information_schema.TABLES`, `information_schema.COLUMNS`, `information_schema.STATISTICS`, and `information_schema.KEY_COLUMN_USAGE`:

- `allocation_decisions`, `audit_logs`, `backup_deleted_accounts`, `complaint_number_sequences`, `complaints`, `gate_movement_summaries`, `gate_tokens`, `hostel_complaint_attachments`, `hostel_complaint_history`, `hostel_complaints`, `letters`, `notifications`, `outpass_approval_history`, `outpass_number_sequences`, `outpasses`, `pass_timeline`, `password_resets`, `push_subscriptions`, `retention_logs`, `security_logs`, `staff_profiles`, `student_id_sequences`, `student_photos`, `student_registration_approvals`, `students`, `system_settings`, `users`.
- **Foreign Keys Verified:** `9` foreign-key constraints present in `information_schema.KEY_COLUMN_USAGE`.
- **Key Columns Verified:**
  - `outpasses.pass_number`: `VARCHAR(64) NULL` with `UNIQUE` index (`KEY: UNI`).
  - `students.photo_url` & `users.avatar_url`: `TEXT NULL` (storing Cloudinary `secure_url` values).
  - `hostel_complaint_attachments.file_url`: `TEXT NOT NULL` (storing Cloudinary `secure_url` values).

---

## 3. Record Counts by Important Table

| Table | Row Count |
|---|---|
| `users` | `20` (`1` Warden `WARDEN-001` (`ALL`, `APPROVED`), `7` Staff, `7` HOD, `5` Students) |
| `students` | `5` (`5/5` have `photo_url`; `2` on Cloudinary `res.cloudinary.com`) |
| `staff_profiles` | `15` |
| `outpasses` | `2` (`P2601`, `P2607`) |
| `outpass_approval_history` | `4` |
| `pass_timeline` | `8` |
| `security_logs` | `4` |
| `gate_movement_summaries` | `2` |
| `gate_tokens` | `20` |
| `hostel_complaints` | `0` |
| `hostel_complaint_attachments` | `0` |
| `hostel_complaint_history` | `0` |
| `notifications` | `13` |
| `system_settings` | `1` (`warden_fallback_policy`) |
| `student_id_sequences` | `4` |
| `complaint_number_sequences` | `1` |
| `outpass_number_sequences` | `1` |
| `student_photos` | `5` |
| `push_subscriptions` | `1` |
| `letters` | `0` |

---

## 4. Duplicate & Orphan Record Findings

| Integrity Check | Result | Count |
|---|---|---|
| Duplicate `students.student_id` | **PASS** | `0` |
| Duplicate `outpasses.pass_number` | **PASS** | `0` |
| Duplicate `hostel_complaints.complaint_number` | **PASS** | `0` |
| Duplicate `users.email` (case-insensitive) | **PASS** | `0` |
| Orphan `students` without `users` row | **PASS** | `0` |
| Orphan `outpasses` without `students` row | **PASS** | `0` |
| Orphan `outpass_approval_history` rows | **PASS** | `0` |
| Orphan `hostel_complaint_attachments` rows | **PASS** | `0` |
| Orphan `hostel_complaint_history` rows | **PASS** | `0` |
| Orphan `security_logs` rows | **PASS** | `0` |
| Approved outpasses missing `pass_number` | **PASS** | `0` |

---

## 5. ID Sequence Verification

- **Student Unique IDs (`student_id_sequences`):**
  - Global counter row `__GLOBAL__` (`academic_year = 0`) is at `last_sequence = 4` (existing IDs: `CSE0400`, `CSE0401`, `MECH0402`, `IT0403`, `CSE0204`). Next global sequence: `5`.
- **Gate Pass IDs (`outpass_number_sequences`):**
  - `calendar_year = 2026`, `last_sequence = 7` (stored passes: `P2601`, `P2607`). Next pass sequence: `8` (`P2608`).
- **Complaint IDs (`complaint_number_sequences`):**
  - `calendar_year = 2026`, `last_sequence = 15`. Next complaint sequence: `16` (`C2616`).

---

## 6. Database-First API Dependency Mapping

| API Endpoint | Database Tables | SQL Operation | Database Status |
|---|---|---|---|
| `/api/auth/login` | `users`, `students`, `staff_profiles` | `SELECT ... LEFT JOIN` | **PASS** |
| `/api/outpass/apply` | `users`, `students`, `outpasses`, `pass_timeline`, `outpass_approval_history`, `notifications` | `SELECT`, `INSERT` | **PASS** |
| `/api/outpass/list` & `[id]` | `outpasses`, `students`, `outpass_approval_history`, `pass_timeline` | `SELECT ... JOIN` | **PASS** |
| `/api/outpass/[id]/approve` & `reject` | `outpasses`, `outpass_number_sequences`, `outpass_approval_history`, `notifications` | Transaction `FOR UPDATE`, `UPDATE`, `INSERT` | **PASS** |
| `/api/complaints` & `[id]` | `hostel_complaints`, `hostel_complaint_attachments`, `hostel_complaint_history`, `complaint_number_sequences`, `notifications` | Transaction `INSERT`, `SELECT`, `UPDATE` | **PASS** |
| `/api/student/photo` & `/api/student/profile` | `students`, `users` | `SELECT`, `UPDATE` (`photo_url`, `avatar_url`) | **PASS** |
| `/api/warden/student-allocations` | `students`, `users`, `allocation_decisions`, `student_registration_approvals` | `SELECT`, `UPDATE`, `INSERT` | **PASS** |
| `/api/admin/policies` & `fallback-policy` | `system_settings` | `SELECT`, `INSERT ... ON DUPLICATE KEY UPDATE` | **PASS** |
| `/api/gate/scan-intent` & `movement` | `outpasses`, `gate_tokens`, `security_logs`, `gate_movement_summaries` | Transaction `FOR UPDATE`, `INSERT`, `UPDATE` | **PASS** |

---

## 7. Issues Identified & Fixes Applied

1. **Transient Connection Drops / `10.0s` Login Timeout (`ECONNRESET` / `connect ETIMEDOUT`):**
   - **Root Cause:** During concurrent queries or TiDB Cloud Serverless cold-starts, [src/lib/db/mysql.js](src/lib/db/mysql.js) used `connectTimeout: 10000`, `idleTimeout: 60000`, `connectionLimit: 10` locally, and had no retry on transient socket drops (`ECONNRESET`, `ETIMEDOUT`, `PROTOCOL_CONNECTION_LOST`), causing `POST /api/auth/login 500 in 10.0s` and `ECONNRESET` under parallel load.
   - **Fix Applied in [src/lib/db/mysql.js](src/lib/db/mysql.js):**
     - Increased `connectTimeout` to `20000` ms.
     - Reduced `idleTimeout` to `30000` ms and set `keepAliveInitialDelay: 10000` so idle sockets recycle cleanly before TiDB Cloud closes them.
     - Tuned `connectionLimit` to `process.env.VERCEL ? 3 : 5` (`maxIdle: process.env.VERCEL ? 2 : 3`).
     - Added automatic 1-time retry in `query()` for transient socket errors (`ECONNRESET`, `ETIMEDOUT`, `PROTOCOL_CONNECTION_LOST`, `EPIPE`, `ECONNREFUSED`).
   - **Retest:** Full `27`-table schema + integrity audit and `bun run build` (`71/71` routes) completed with **0 errors**.

---

## 8. Remaining Issues

- None blocking database health. Note that [src/lib/db/mysql.js](src/lib/db/mysql.js) and [MYSQL_DATABASE_HEALTH_AUDIT.md](MYSQL_DATABASE_HEALTH_AUDIT.md) are kept local and uncommitted per restrictions (`Do not commit, push, merge, or deploy to Vercel`).
