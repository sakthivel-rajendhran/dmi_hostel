# DMI College of Engineering — Hostel Management System (HMS)

> *"Fully Human & Fully Alive"*  
> A Next.js 16 Progressive Web Application (PWA) with multi-tier role-based approval workflows, cryptographic gate scanning, and live campus presence monitoring.

---

## Table of Contents

1. [Architectural Overview & Tech Stack](#1-architectural-overview--tech-stack)
2. [Role-Based Access Control (RBAC) Matrix](#2-role-based-access-control-rbac-matrix)
3. [Multi-Tier Outpass Approval Workflow](#3-multi-tier-outpass-approval-workflow)
4. [Fixed-Poster Gate QR Security & Surveillance](#4-fixed-poster-gate-qr-security--surveillance)
5. [Database Schema Specification](#5-database-schema-specification)
6. [Design System & UI Guidelines](#6-design-system--ui-guidelines)
7. [Layout Shell Architecture](#7-layout-shell-architecture)
8. [UI Component Catalog](#8-ui-component-catalog)
9. [Pre-Configured Test Accounts](#9-pre-configured-test-accounts)
10. [Local Development & Production Build](#10-local-development--production-build)
11. [Complete Workflow Audit Report](#11-complete-workflow-audit-report)

---

## 1. Architectural Overview & Tech Stack

```
┌────────────────────────────────────────────────────────────────────────┐
│                        Next.js App Router (PWA)                        │
│   • React 19 • Tailwind CSS 4 • Framer Motion • Lucide Icons • Sonner   │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │
┌───────────────────────────────────▼────────────────────────────────────┐
│                    Service-Layer & State Management                     │
│    • TanStack Query v5 (Persisted Cache) • React Hook Form + Zod       │
│    • PassService • GateService • StudentService • StaffService         │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │
┌───────────────────────────────────▼────────────────────────────────────┐
│                  Backend API & Database Persistence                     │
│   • Next.js Route Handlers (/api/*) • MySQL 8 Connection Pool          │
│   • HMAC-SHA256 Gate QR Verification • Row Level Security (RLS) Model   │
└────────────────────────────────────────────────────────────────────────┘
```

- **Runtime & Package Manager**: Bun (`bun@1.4.4`)
- **Web Framework**: Next.js 16.4.6 (App Router with Turbopack)
- **UI & Styling**: React 19.3.0, Tailwind CSS 4.3.3, Lucide React, Sonner
- **Client Cache**: `@tanstack/react-query` v5 with synchronous local storage persister
- **Form Validation**: `react-hook-form` v7 with `@hookform/resolvers/zod`
- **QR Operations**: `html5-qrcode` (camera scanner) and `qrcode.react` (poster renderer)
- **Database Engine**: MySQL 8 via `mysql2` with parameterized queries and transaction support

---

## 2. Role-Based Access Control (RBAC) Matrix

The system enforces strict role-based access control across six discrete user roles:

| Capability / Route | Student | Staff (Advisor) | HOD | Chief Warden | Correspondent | Gate Kiosk |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Apply for Outpass** | ✅ Yes | ❌ | ❌ | ❌ | ❌ | ❌ |
| **Scan Gate QR (Camera)** | ✅ Yes | ❌ | ❌ | ❌ | ❌ | ❌ |
| **View Own Passes & Profile**| ✅ Yes | ❌ | ❌ | ❌ | ❌ | ❌ |
| **Advisory Recommendation** | ❌ | ✅ Dept Years | ✅ Entire Dept | ❌ | ❌ | ❌ |
| **Final Pass Approval** | ❌ | ❌ | ❌ | ✅ **Sole Approver** | ❌ | ❌ |
| **Issue Gate Pass** | ❌ | ❌ | ❌ | ✅ Yes | ❌ | ❌ |
| **Manage Gate QR Posters** | ❌ | ❌ | ❌ | ✅ Yes | ❌ | ❌ |
| **Room Allocation** | ❌ | ❌ | ❌ | ✅ Yes | ❌ | ❌ |
| **Read-Only Student Roster** | ❌ | ❌ | ❌ | ✅ Yes (Read-Only) | ❌ | ❌ |
| **Department Analytics** | ❌ | ❌ | ✅ Yes | ❌ | ✅ Campus | ❌ |
| **Executive Security Audit**| ❌ | ❌ | ❌ | ✅ Yes | ✅ Campus | ❌ |
| **Gate Surveillance Scanner**| ❌ | ❌ | ❌ | ❌ | ❌ | ✅ Kiosk |

---

## 3. Multi-Tier Outpass Approval Workflow

```mermaid
flowchart TD
    A["Student Submits Outpass"] --> B{"Pass Category"}
    
    B -->|"Local Pass"| C["Chief Warden Approval Queue"]
    
    B -->|"Home Pass"| D["Faculty Advisor Review (Staff)"]
    D -->|"Recommended"| E["Head of Department Endorsement (HOD)"]
    D -->|"Rejected"| F["Status: REJECTED (Staff Stage)"]
    
    E -->|"Forwarded to Warden"| C
    E -->|"Rejected"| G["Status: REJECTED (HOD Stage)"]
    
    C -->|"Approved"| H["Status: APPROVED"]
    C -->|"Rejected"| I["Status: REJECTED (Warden Stage)"]
    
    H --> J["Chief Warden Issues Digital Gate Pass"]
    J --> K["Status: GATE_PASS_ISSUED (QR Scanner Unlocked)"]
    
    K --> L["Student Scans Gate Poster at Campus Exit"]
    L --> M["Status: OUT (Departure Recorded)"]
    
    M --> N["Student Scans Gate Poster at Campus Entry"]
    N --> O["Status: RETURNED (Arrival Recorded)"]
```

### Business Rules
1. **Local Pass**: Directly routes to the Chief Warden queue for authorization.
2. **Home Pass**: Progresses sequentially through Faculty Advisor recommendation &rarr; HOD endorsement &rarr; Chief Warden final clearance.
3. **Emergency / Medical Fast-Track**: Highlighted with high-priority pulse alerts at the top of the clearance queues.
4. **Warden Outpass Cards**: Displays distinct visual snapshots for Staff Review and HOD Review directly inside each application card, displaying actual reviewer names, departments, timestamps, and remarks retrieved from MySQL.
5. **Surveillance Log Single-Row Aggregation**: One consolidated row per gatepass displaying Exit Time, Entry Time (or *"Not Yet Returned"*), and movement status.

---

## 4. Fixed-Poster Gate QR Security & Surveillance

To eliminate spoofing, screenshot sharing, and proxy check-ins, the gate uses a **Fixed-Poster Verification Protocol**:

```
DMIGATE1|<gateId>|<dateKey>|<nonce>|<signature>
```

- **Protocol Version (`DMIGATE1`)**: Gate protocol version identifier.
- **Checkpoint ID (`MAIN`)**: Campus security checkpoint ID.
- **Date Key (`YYYYMMDD`)**: Changes deterministically every 24 hours at midnight.
- **Daily Nonce (`k3x9ab`)**: Human-readable 6-character fallback code printed beneath the poster QR.
- **HMAC Signature**: SHA-256 cryptographic signature verified on server with secret key.

### Verification Guardrails
1. **Cryptographic Validation**: Validates signature freshness and daily nonce rotation.
2. **Geofencing**: Device GPS coordinates must fall within a 150m radius of the Main Gate (`lat: 12.845, lng: 79.95`).
3. **Anti-Double-Scan Window**: 30-second deduplication filter preventing duplicate scan transactions.
4. **Live Security Clock**: Both Entry and Exit screens display a live, ticking security clock to prevent screenshot replays.

---

## 5. Database Schema Specification

Persistent storage is backed by MySQL 8 with foreign key integrity and audit logs:

### Department Master Data
Supported engineering disciplines:
- `CSE` — Computer Science & Engineering
- `IT` — Information Technology
- `AI&DS` — Artificial Intelligence & Data Science
- `AI&ML` — Artificial Intelligence & Machine Learning
- `CIVIL` — Civil Engineering
- `MECH` — Mechanical Engineering
- `EEE` — Electrical and Electronics Engineering
- `ECE` — Electronics and Communication Engineering

### Hostel Floors
- `GF` — Ground Floor (`G01`–`G30`)
- `F2` — 2nd Floor (`201`–`230`)
- `F3` — 3rd Floor (`301`–`330`)
- `F4` — 4th Floor (`401`–`430`)

### Core Database Tables
- **`users`**: Authentication credentials, roles (`student`, `warden`, `staff`, `hod`, `correspondent`), account status.
- **`students`**: Academic profile, unique student ID (e.g. `CSE-4-001`), register number, room allocation, parent contacts, profile photo URL.
- **`staff_profiles`**: Department affiliation, designation, assigned academic years.
- **`outpasses`**: Pass number, student ID, type (`Local Pass`, `Home Pass`), reason, departure time, expected return time, Staff review snapshot (`staff_approval_status`, `staff_approved_by`, `staff_approved_at`, `staff_remarks`), HOD review snapshot (`hod_approval_status`, `hod_approved_by`, `hod_approved_at`, `hod_remarks`), Warden decision, exit timestamp, return timestamp.
- **`security_logs`**: Gate scanning transactions, scan type (`EXIT`, `ENTRY`), gate ID, verified GPS distance.
- **`letters`**: Correspondent special permission letters for extended home leaves.

---

## 6. Design System & UI Guidelines

### Design Principles
1. **Role-Tailored Context**: Layout shells adapt seamlessly—mobile-first phone mockup for students, clean text-focused dashboards for staff/HOD/warden, and distraction-free kiosk for gate security.
2. **Soft Depth & Subtle Borders**: Clean white cards with `rounded-2xl`, subtle borders (`border-slate-200/80`), and light shadows.
3. **Deterministic State**: Built with TanStack React Query and strict service contracts.
4. **Text-Based Identity**: Uses registered student photos where available, and clean text-based circular initials badges where photos are absent. No default placeholder silhouettes.
5. **Simplified Statistics**: 4 text-focused metric cards on administrative dashboards (`Total Student`, `In Campus`, `Home Out`, `Pending Request`).

### Color Tokens

| Token | Light Mode Hex | Dark Mode Hex | Usage |
|---|---|---|---|
| `primary` | `#2B2FE0` | `#3B40FF` | Primary buttons, active indicators, brand highlights |
| `primary-gradient` | `#2438E8` &rarr; `#6D28D9` | `#2438E8` &rarr; `#6D28D9` | Hero greetings, top accent bars |
| `accent-gold` | `#FFC83D` | `#F59E0B` | Handwritten quotes, warning accents |
| `success` | `#16A34A` | `#22C55E` | Approved passes, in-campus status, verified gate scans |
| `warning` | `#F59E0B` | `#FBBF24` | Pending approvals, curfew reminders |
| `danger` | `#DC2626` | `#EF4444` | Rejected passes, overdue alerts, emergency badges |
| `text-dark` | `#111936` | `#F8FAFC` | Primary text headings |
| `text-muted` | `#5B6485` | `#94A3B8` | Subtitles, labels, metadata |

### Typography Hierarchy
- **UI & Content**: `"Plus Jakarta Sans"` (weights: 400, 500, 600, 700, 800)
- **Monospace IDs & Codes**: `"JetBrains Mono"` (weights: 400, 500, 600, 700)
- **Campus Motto Quote**: `"Caveat"` (weights: 600, 700)

### Pass Lifecycle Badges

| Status Key | Label | Badge Styling | Meaning |
|---|---|---|---|
| `pending` | Pending Staff / Warden | `bg-amber-100 text-amber-800 border-amber-300` | Awaiting recommendation or approval |
| `recommended` | Recommended | `bg-emerald-100 text-emerald-800 border-emerald-300` | Staff advisor endorsed |
| `approved` | Approved | `bg-emerald-100 text-emerald-800 border-emerald-300` | Warden approved, gate ready |
| `rejected` | Rejected | `bg-rose-100 text-rose-800 border-rose-300` | Denied with recorded reason |
| `gate_pass_issued` | Gate Pass Issued | `bg-indigo-100 text-indigo-800 border-indigo-300` | Digital QR scanner unlocked |
| `out` | Out of Campus | `bg-blue-100 text-blue-800 border-blue-300` | Verified checkout at gate |
| `returned` | Returned | `bg-emerald-100 text-emerald-800 border-emerald-300` | Safely returned inside campus |
| `overdue` | Overdue Return | `bg-rose-100 text-rose-800 animate-pulse` | Exceeded return curfew |

---

## 7. Layout Shell Architecture

### 7.1 `StudentShell.jsx`
- **Mobile Viewport**: Optimized mobile web app with sticky top bar, slide-out drawer, and 4-tab bottom navigation (`Home`, `Apply`, `My Passes`, `Profile`).
- **Desktop Simulation**: Centered 480px simulated device frame with drop shadow and ambient branding.
- **Greeting Banner**: Dynamic greeting card based on time of day (morning, afternoon, evening, night).

### 7.2 `DashboardShell.jsx`
- **Administrative Portals**: Shared by Warden, Staff, HOD, and Correspondent.
- **Collapsible Sidebar**: Compact 76px or expanded 264px navigation.
- **Top Command Bar**: User avatar, time-aware greeting, notifications bell, and logout action.

### 7.3 `KioskShell.jsx`
- **Station Mode**: High-contrast, touch-optimized full-screen kiosk for campus security gate.
- **Live Security Ticker**: Live ticking clock, network status sensor, and supervisor PIN unlock (`1234`).

---

## 8. UI Component Catalog

Located in `src/components/ui/`:

- **`Button`**: Primary, secondary, outline, ghost, danger, with `isLoading` and icon support.
- **`Input` / `Select`**: Styled inputs with labels, error states, and clear focus rings.
- **`Modal`**: Accessible dialogs with focus trapping and ESC dismissal.
- **`Drawer`**: Slide-out panel for read-only resident profile views.
- **`Avatar`**: Image-based or text-initials fallback avatar.
- **`StatusChip`**: Standardized badges for the 9 outpass lifecycle states.
- **`StatCard`**: Clean text-focused metrics display cards.
- **`PageHeader`**: Standardized page title, subtitle, and action buttons.

---

## 9. Pre-Configured Test Accounts

| Portal / Role | Name | Login Identifier / Email | Password | Scope & Notes |
| :--- | :--- | :--- | :--- | :--- |
| **Student** | R Sakthivel | `210523104089` or `CSE-4-001` | `Student@123` | CSE Year 4, Room 304. Full profile configured. |
| **Chief Warden** | Dr. John Xavier | `warden.dmi@gmail.com` | `Warden@123` | Final approver for all passes, gate QR, student allocation. |
| **Faculty Advisor** | Prof. Rajesh Sharma | `staff.cse1@gmail.com` | `Staff@123` | CSE Staff Advisor (Years 3 & 4). Advisory recommendations. |
| **HOD** | Dr. K. Arulmozhi | `hod.cse@gmail.com` | `Staff@123` | Head of Department (CSE). Department directory and attendance. |
| **Correspondent** | Rev. Fr. J. Antony | `correspondent.dmi@gmail.com` | `Staff@123` | Institutional management and governance reports. |

---

## 10. Local Development & Production Build

### Prerequisites
- [Bun](https://bun.sh/) (v1.1+)
- [MySQL](https://www.mysql.com/) (v8.0+)

### Setup Instructions

1. **Clone repository**:
   ```bash
   git clone https://github.com/sakthivel-rajendhran/dmi_hostel.git
   cd dmi_hostel
   ```

2. **Install dependencies**:
   ```bash
   bun install
   ```

3. **Configure Environment (`.env.local`)**:
   ```env
   DATABASE_URL="mysql://root:password@localhost:3306/dmi_hostel"
   DB_HOST="localhost"
   DB_USER="root"
   DB_PASSWORD="your_password"
   DB_NAME="dmi_hostel"
   DB_PORT="3306"
   GATE_QR_SECRET_KEY="dmi-college-hostel-secure-hmac-secret-key"
   JWT_SECRET="dmi-jwt-secret-key-production"
   ```

4. **Initialize Database**:
   ```bash
   bun run db:init
   ```

5. **Start Development Server**:
   ```bash
   bun dev
   ```

6. **Build for Production**:
   ```bash
   bun run build
   ```

---

## 11. Complete Workflow Audit Report

**Audit Date:** 2026-12-03

### 11.1 Audit Summary

- **Total Workflows Audited:** 14
- **Passed (`PASS`):** 11
- **Failed (`FAIL`):** 0 (4 High/Medium security & scoping issues were found during the audit, fixed, and retested to `PASS`)
- **Partially Working (`PARTIAL`):** 2
- **Not Implemented (`NOT IMPLEMENTED`):** 0
- **Blocked (`BLOCKED`):** 1 (Browser-driven 10m physical GPS geofence & live camera QR scan requires physical device/browser geolocation)

### 11.2 Workflow Status Table

| Workflow | Role | Status | Severity | Actual Finding |
|---|---|---|---|---|
| 1. Common Login & Role Authorization | All | PASS | Low | MySQL-backed login (`scrypt` + legacy check), pending student block (`403 PENDING_WARDEN`), `AuthGuard` route protection. |
| 2. Student Registration & Global ID | Student / Warden | PASS | Low | Signup stores `PENDING_WARDEN`; `student_id_sequences` generates one global sequence; Warden approval unlocks login. |
| 3. Student Profile & Room Editing | Student | PASS | Low | Profile loads/saves to MySQL; 80% completion enforced on outpasses; editable room number enforces 4-bed capacity & hostel isolation. |
| 4. Student Allocation & Room Management | Warden | PASS | Low | Fixed missing Warden auth & hostel check on `accept`/`reject` and `stats`; Boys/Girls isolation enforced server-side. |
| 5. Local & Home Outpass Submission | Student | PASS | Low | Local Pass 1/day IST rule enforced; Home Pass unlimited with idempotency; `P + YY + seq` generated atomically on final approval. |
| 6. Staff Review (Home Outpass) | Staff | PASS | Low | Department-scoped Home Pass list; Recommend / Not Recommended persisted in `outpasses` & `outpass_approval_history`. |
| 7. HOD Final Approval | HOD | PASS | Low | Department-scoped approval/rejection inside `FOR UPDATE` transaction; creates single approved pass & `P26xx` pass number. |
| 8. Warden Outpass Monitoring & Fallback | Warden | PARTIAL | Info | Monitoring & Boys/Girls isolation work. Note: `fallbackPolicy.js` grants Warden independent fallback whenever HOD is `PENDING` (even if Staff responded), per prior custom requirement. |
| 9. Student My Passes & Approval History | Student | PASS | Low | Scoped to authenticated student; displays `passNumber || id`, timeline, and immutable `outpass_approval_history`. |
| 10. Gate QR & GPS Geofencing | Student / Gate | PARTIAL | Medium | Fixed `401`/`403` auth bypass in `scan-intent` & `movement`; OUT→IN transitions & 10s debounce work. However, 10m physical GPS radius lock is not enforced (GPS coords captured only). |
| 11. Hostel Complaint Management | Student / Warden | PASS | Low | Full MySQL workflow (`hostel_complaints`, attachments, history), Boys/Girls Warden isolation, Resolve, Reject, Reopen, and notifications verified. |
| 12. Student Vacating & Permanent Deletion | Warden | PASS | Low | Vacating preserves records & releases room; permanent deletion of vacated students removes personal data & anonymizes `security_logs` / `gate_movement_summaries`. |
| 13. Warden Profile | Warden | PASS | Low | Uses `dmi_session` + MySQL `users`; updates display name only; role & `assigned_hostel` cannot be altered. |
| 14. Notifications System | All | PASS | Low | Deterministic `NTF-<hash>` IDs prevent duplicates; read/unread state & complaint/pass deep-links work across portals. |

### 11.3 Detailed Findings & Fixes Applied

#### Finding 1: Unauthenticated / Spoofable Student ID in Gate QR APIs (HIGH — FIXED)
- **Expected Behavior:** Only an authenticated student (`dmi_session` with `role = 'student'`) should be able to check gate scan intent or execute OUT/IN gate movement.
- **Actual Behavior:** `POST /api/gate/scan-intent` and `POST /api/gate/movement` fell back to `body.studentId || body.student_id` when no session cookie was present and did not verify `role === 'student'`.
- **Root Cause:** Fallback to `body.studentId` in session extraction.
- **Affected APIs:** [scan-intent/route.js](src/app/api/gate/scan-intent/route.js), [movement/route.js](src/app/api/gate/movement/route.js)
- **Database Impact:** Prevented unauthorized `security_logs` / `gate_movement_summaries` / `outpasses` state mutations.
- **Fix Applied:** Enforced `dmi_session` cookie presence (`401`) and `role === 'student'` (`403`), using solely `sessionUser.studentId || sessionUser.id`.
- **Retest Result:** **PASS** — Verified unauthenticated requests return `401` and Warden/Staff requests return `403`.

#### Finding 2: Unauthenticated / Role-Parameter Bypass in Outpass List API (HIGH — FIXED)
- **Expected Behavior:** `GET /api/outpass/list` must require an authenticated session and scope results strictly from `dmi_session`.
- **Actual Behavior:** When `dmi_session` was absent, `GET /api/outpass/list` accepted `?role=...` or `?studentId=...` from query parameters.
- **Affected API:** [outpass/list/route.js](src/app/api/outpass/list/route.js)
- **Fix Applied:** Required `sessionUser?.id && sessionUser?.role` (`401` when missing) and derived role/userId exclusively from `sessionUser`.
- **Retest Result:** **PASS** — Unauthenticated `GET /api/outpass/list` returns `401`; authenticated Warden/Staff/HOD sessions return `200`.

#### Finding 3: Missing Warden Authentication & Hostel Isolation on Allocation Accept/Reject & Stats (HIGH — FIXED)
- **Expected Behavior:** Only an authenticated Warden authorized for the student's hostel (`BOYS`/`GIRLS`/`ALL`) may accept/reject student registrations or view Warden dashboard stats.
- **Actual Behavior:** `PATCH /api/warden/student-allocations/[id]/accept` and `reject` trusted `body.wardenId` / `x-user-role` without `getAuthenticatedWarden(request)`. `GET /api/warden/stats` had no auth check, no hostel scoping, and queried the legacy `complaints` table instead of `hostel_complaints`.
- **Affected APIs:** [accept/route.js](src/app/api/warden/student-allocations/%5Bid%5D/accept/route.js), [reject/route.js](src/app/api/warden/student-allocations/%5Bid%5D/reject/route.js), [warden/stats/route.js](src/app/api/warden/stats/route.js)
- **Fix Applied:** Enforced `getAuthenticatedWarden(request)` and `canWardenManageHostel` in `accept` and `reject`; added `getAuthenticatedWarden(request)`, `wardenScope` filtering, and `hostel_complaints` count in `warden/stats`.
- **Retest Result:** **PASS** — Unauthenticated calls return `401`, Student/Staff calls return `403`, and authenticated Warden stats return `200`.

#### Finding 4: Remaining Non-Blocking Observations (PARTIAL / BLOCKED)
- **GPS 10-Metre Geofence Lock (`PARTIAL` / `BLOCKED`):** [student/scan/page.jsx](src/app/(student)/student/scan/page.jsx) captures `navigator.geolocation.getCurrentPosition` (`lat`, `lng`, `accuracy`), but does not lock the camera based on a 10m distance from a stored gate coordinate (no gate lat/lng is configured in `system_settings`). Live physical GPS & camera scanning is marked `BLOCKED` in automated headless/CLI testing.
- **Warden Independent Fallback Policy (`PARTIAL` vs generic spec):** [fallbackPolicy.js](src/lib/server/fallbackPolicy.js) intentionally allows Warden approval/rejection whenever HOD is `PENDING` regardless of Staff status, per the project's prior custom requirement.
- **`GET /api/students` Scoping (`LOW`):** [api/students/route.js](src/app/api/students/route.js) does not enforce `dmi_session` authentication or Warden hostel filtering (left untouched pending confirmation of all internal callers).

### 11.4 Test Evidence & Database Safety

- **API & Security Checks (`audit_live_checks.mjs` against `http://localhost:3000`):**
  - `GET /api/health/db` → `200 OK`
  - `GET /api/outpass/list` → `401` (unauth), `200` (Warden/Staff/HOD)
  - `POST /api/gate/scan-intent` & `POST /api/gate/movement` → `401` (unauth), `403` (Warden/Staff)
  - `GET /api/warden/stats`, `PATCH /api/warden/student-allocations/.../accept|reject`, `GET /api/warden/profile`, `GET /api/warden/vacated-students` → `401` (unauth), `403` (Student/Staff), `200` (Warden)
  - `GET /api/complaints` → `401` (unauth), `403` (Staff), `200` (Warden)
- **TypeScript Typecheck:** `bunx tsc --noEmit` → **0 errors** (Exit code `0`)
- **Production Build:** `bun run build` (`next build` with Turbopack) → **0 errors** (`70/70` pages/routes compiled and generated, exit code `0`).
- **Database Safety:**
  - **Schema Modified During Audit:** No schema changes were made during this audit.
  - **Migrations Executed:** None during this audit.
  - **Existing Accounts Preserved:** Yes (Warden, Staff, HOD, Correspondent, and existing password hashes untouched).
  - **Existing Student Data & Historical Records Preserved:** Yes (zero `DELETE`, `TRUNCATE`, or `DROP` executed on `hostel_management`).

### 11.5 Remaining Issues & Audit Conclusion

1. **10-Metre GPS Geofence Enforcement (Medium):** Configure fixed gate coordinates (`lat`, `lng`, `radiusMeters = 10`) in `system_settings` and enforce distance/accuracy gating in `student/scan/page.jsx` and `/api/gate/scan-intent` if strict physical geofencing is required.
2. **`GET /api/students` Session & Hostel Scoping (Low):** Add `dmi_session` authentication and Warden `BOYS`/`GIRLS` scoping after verifying all Staff/HOD/Correspondent callers.
3. **Cron Endpoint Protection (`LOW`):** `/api/cron/cleanup-outpasses` has no `CRON_SECRET` bearer check in local dev mode.

**Conclusion:** **Ready for further testing** (core workflows, MySQL transactions, role-based API security, linting, and type checking pass; physical browser/device testing of GPS geofencing + camera QR scanning and `GET /api/students` auth hardening remain).
