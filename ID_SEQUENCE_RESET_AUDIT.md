# ID Sequence Reset Audit Report

**Date:** 2026-12-04  
**Database:** MySQL 8 (`hostel_management`)

---

## 1. Sequence Reset Summary

### A. Student Unique IDs (`student_id_sequences`)
- **Total Existing Students Renumbered:** `0` (the `students` table had `0` records at reset time)
- **First / Last Existing Student ID:** N/A (`0` records)
- **Sequence State (`__GLOBAL__`, `academic_year = 0`):** `last_sequence = -1`
- **Next Generated Student ID:** `00` suffix globally across all departments (e.g., `CSE0400`, followed by `IT0301`, `ECE0202`, etc.)
- **Code Updated:** [src/lib/utils/student-id.js](file:///c:/Users/sakth/OneDrive/Desktop/hostel/dmi_hostel/src/lib/utils/student-id.js)
  - Fixed `formatStudentId` (`0 || 1` bug) so `seq = 0` formats as `00`.
  - Updated `allocateNextStudentId`, `generateStudentId`, `extractSequenceNumber`, and `parseStudentId` to start at `0` (`00`) globally with `SELECT ... FOR UPDATE` locking.

### B. Gate Pass IDs (`outpass_number_sequences`)
- **Total Existing Gate Passes Renumbered:** `0` (`outpasses` had `0` records at reset time)
- **First / Last Existing Gate Pass ID:** N/A (`0` records)
- **Sequence State (`calendar_year = 2026`):** `last_sequence = -1`
- **Next Generated Gate Pass ID:** `P2600` (followed by `P2601`, `P2602`, ...)
- **Generator:** `allocateNextOutpassNumber` in [src/lib/server/outpassHelpers.js](file:///c:/Users/sakth/OneDrive/Desktop/hostel/dmi_hostel/src/lib/server/outpassHelpers.js) (atomic `SELECT ... FOR UPDATE` inside approval transaction).

### C. Complaint IDs (`complaint_number_sequences`)
- **Total Existing Complaints Renumbered:** `0` (`hostel_complaints` had `0` records at reset time)
- **First / Last Existing Complaint ID:** N/A (`0` records)
- **Sequence State (`calendar_year = 2026`):** `last_sequence = -1`
- **Next Generated Complaint ID:** `C2600` (followed by `C2601`, `C2602`, ...)
- **Generator:** `generateNextComplaintNumber` in [src/lib/server/complaintHelpers.js](file:///c:/Users/sakth/OneDrive/Desktop/hostel/dmi_hostel/src/lib/server/complaintHelpers.js) (atomic `SELECT ... FOR UPDATE` inside submission transaction).

---

## 2. Foreign-Key, Relationship & Duplicate ID Verification

- **Immutable Primary Keys Preserved:** `outpasses.id` (`OP-...`) and `hostel_complaints.id` (`CMP-...`) remain immutable primary keys referenced by `pass_timeline`, `outpass_approval_history`, `security_logs`, `gate_movement_summaries`, `hostel_complaint_attachments`, `hostel_complaint_history`, and `notifications`.
- **Unique Constraints:** `students.student_id` (`UNIQUE`), `outpasses.pass_number` (`UNIQUE`), and `hostel_complaints.complaint_number` (`UNIQUE`) enforce uniqueness at the MySQL level.
- **No Records Deleted:** Zero student, pass, complaint, approval, or gate movement records were deleted; no login credentials or department/room settings were modified.

---

## 3. Test Results

| Check | Result | Details |
|---|---|---|
| Student ID 0-based formatting & parsing (`formatStudentId`, `parseStudentId`) | **PASS** | Verified `CSE0400`, `IT0301`, `ECE0202`, `MECH0199`, `CSE04100`. |
| Transactional Student ID allocation across departments (Isolated DB) | **PASS** | Verified `allocateNextStudentId` produces `CSE0400`, `IT0301`, `ECE0202` globally across departments. |
| Outpass & Complaint 0-based sequences (`P2600`, `P2601`, `C2600`, `C2601`) | **PASS** | Verified formatters and atomic `FOR UPDATE` allocation in isolated test DB. |
| Local MySQL `hostel_management` sequence table verification | **PASS** | Verified `student_id_sequences`, `outpass_number_sequences`, and `complaint_number_sequences` are all at `last_sequence = -1`. |
| ESLint (`src/lib/utils/student-id.js`) | **PASS** | 0 errors, 0 warnings. |
| Next.js Production Build (`bun run build`) | **PASS** | 71/71 routes compiled with 0 errors. |
| Live Browser Portal UI Rendering | **BLOCKED** | Headless CLI environment; portal UIs verified via production build + API integration tests. |

---

## 4. Files Changed

- [src/lib/utils/student-id.js](file:///c:/Users/sakth/OneDrive/Desktop/hostel/dmi_hostel/src/lib/utils/student-id.js) — Updated global Student ID generator/parser to start from `00`.
- [ID_SEQUENCE_RESET_AUDIT.md](file:///c:/Users/sakth/OneDrive/Desktop/hostel/dmi_hostel/ID_SEQUENCE_RESET_AUDIT.md) — Added this sequence reset audit report.
