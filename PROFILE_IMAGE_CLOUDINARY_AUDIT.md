# Student Profile Image Upload — Cloudinary Implementation & Audit Report

**Date:** 2026-12-05  
**Project:** DMI College Hostel Management System (`dmi_hostel`)

---

## 1. Root Cause of Previous Issue

- **Profile Image Editing Blocked in UI:** In [src/app/(student)/student/profile/page.jsx](src/app/(student)/student/profile/page.jsx), clicking the profile photo when not in `"Edit Profile"` mode opened the completion checklist modal (`setShowCompletionModal(true)`) instead of opening the device file picker. There was also no `"Edit Photo"` / `"Change Photo"` button and no standalone `"Upload"` / `"Cancel"` action—students were forced to edit and save the entire profile form just to upload a photo.
- **Local Disk Storage & Missing Auth:** Previously, [src/app/api/student/photo/route.js](src/app/api/student/photo/route.js) stored uploaded profile photos on the local filesystem under `public/uploads/profiles/`, did not enforce `dmi_session` authentication, trusted client-supplied `studentId`, and did not validate actual image file headers/magic bytes.
- **Client Size & Session Sync:** [src/lib/utils/image.js](src/lib/utils/image.js) allowed up to 15 MB client-side instead of the 5 MB limit, and the profile page did not sync the new photo URL back into `dmi_auth_session_v2` / `dmi_session_updated` or fall back to initials on broken image URLs.

---

## 2. Cloudinary Configuration

- **Package Installed:** `cloudinary@2.11.0` (`package.json`, `bun.lock`)
- **Server Helper:** [src/lib/server/cloudinary.js](src/lib/server/cloudinary.js)
- **Environment Variables Used (server-only, never exposed to client):**
  - `CLOUDINARY_CLOUD_NAME`
  - `CLOUDINARY_API_KEY`
  - `CLOUDINARY_API_SECRET`
- **Local Config:** Added to `.env.local` (gitignored) and documented with placeholders in [.env.example](.env.example).
- **Next.js Image Config:** Added `res.cloudinary.com` to `images.remotePatterns` in [next.config.mjs](next.config.mjs).

---

## 3. Upload API Endpoint & Security

- **Endpoint:** `POST /api/student/photo` and `DELETE /api/student/photo` in [src/app/api/student/photo/route.js](src/app/api/student/photo/route.js)
- **Authentication & Authorization:**
  - Strictly reads the `dmi_session` cookie (`401` if missing/invalid).
  - Enforces `role === "student"` (`403` for non-students).
  - Resolves the student record from MySQL using the authenticated session identity; rejects any mismatched client-supplied `studentId` with `403 Forbidden`.
  - Prevents simultaneous uploads for the same student profile (`409 Conflict` via server-side lock `activeUploads`).
- **Validation:**
  - Allowed MIME types: `image/jpeg`, `image/jpg`, `image/png`, `image/webp` (`400` otherwise).
  - Maximum size: `5 MB` (`5 * 1024 * 1024` bytes) enforced on both `file.size` and `buffer.length` (`400` if exceeded).
  - Content validation: `getImageDimensions(buffer)` verifies actual image headers/magic bytes (`400` for spoofed or corrupted files).
- **Failure Safety:**
  - If Cloudinary upload fails -> returns `502` and MySQL is not modified.
  - If MySQL update fails -> newly uploaded Cloudinary asset is rolled back via `deleteCloudinaryAsset(uploadResult.publicId)` and the student's existing photo is preserved.

---

## 4. Cloudinary Folder & `public_id` Handling

- **Folder:** `hostel-management/student-profiles`
- **Resource Identifier (`public_id`):** `student-<sanitizedStudentId>-<timestamp>` (within `hostel-management/student-profiles/`).
- **Replacement & Cleanup:**
  - Before uploading, reads the student's existing `students.photo_url` from MySQL.
  - Extracts `oldPublicId` via `extractCloudinaryPublicId(oldPhotoUrl)`.
  - Only **after** both the new Cloudinary upload and MySQL update succeed, deletes `oldPublicId` if and only if it starts with `hostel-management/student-profiles/student-<sanitizedStudentId>` (preventing any cross-student deletion).

---

## 5. MySQL Integration

- **Existing Column Reused:** `students.photo_url` (`TEXT`, nullable) and synchronized `users.avatar_url` (`TEXT`, nullable).
- **No Duplicate Columns / No Binary Data:** Stores only the Cloudinary `secure_url` (`https://res.cloudinary.com/...`) in `students.photo_url` and `users.avatar_url`; no schema migration was required.
- **Retrieval:** Verified via `GET /api/student/profile` (Student Profile & Dashboard), `GET /api/students` (Warden Roster), `GET /api/outpass/list` (Approvals & Gate Passes), and `POST /api/auth/login` (session avatar).

---

## 6. Files Changed

- [package.json](package.json) / `bun.lock` — Added `cloudinary@2.11.0`
- [src/lib/server/cloudinary.js](src/lib/server/cloudinary.js) — New server-only Cloudinary SDK wrapper (`uploadStudentProfileToCloudinary`, `deleteCloudinaryAsset`, `extractCloudinaryPublicId`)
- [src/app/api/student/photo/route.js](src/app/api/student/photo/route.js) — Authenticated Cloudinary upload/delete route with 5 MB + magic-byte validation, MySQL persistence, rollback, and old-asset cleanup
- [src/lib/utils/image.js](src/lib/utils/image.js) — Enforced strict 5 MB client-side validation (`MAX_PROFILE_PHOTO_BYTES`)
- [src/app/(student)/student/profile/page.jsx](src/app/(student)/student/profile/page.jsx) — Duplicate upload guard, `dmi_auth_session_v2` + `dmi_session_updated` sync, and `onError` initials fallback
- [next.config.mjs](next.config.mjs) — Explicit `res.cloudinary.com` remote pattern
- [.env.example](.env.example) — Documented Cloudinary environment variables
- [PROFILE_IMAGE_CLOUDINARY_AUDIT.md](PROFILE_IMAGE_CLOUDINARY_AUDIT.md) — This audit report

---

## 7. Tests Performed & Actual Results

### Automated Integration Tests (`http://localhost:3000`, live Cloudinary + MySQL, `13/13` PASSED)

| # | Test Case | Expected | Actual Result |
|---|---|---|---|
| 1 | Unauthenticated upload (`POST /api/student/photo`) | `401` | **PASS** (`401`) |
| 2 | Non-student (Warden) upload | `403` | **PASS** (`403`) |
| 3 | Student 1 spoofing Student 2's `studentId` | `403` | **PASS** (`403`) |
| 4 | Invalid MIME type (`text/plain`) | `400` | **PASS** (`400`) |
| 5 | Spoofed `image/jpeg` with non-image bytes | `400` | **PASS** (`400`) |
| 6 | File larger than 5 MB | `400` | **PASS** (`400`) |
| 7 | First-time Cloudinary upload by Student 1 | `200` + `https://res.cloudinary.com/...` | **PASS** (`200`, stored in `hostel-management/student-profiles/student-TEST_CLD_1-...`) |
| 8 | Student Profile API retrieval (`GET /api/student/profile`) | Returns Cloudinary `secure_url` | **PASS** |
| 9 | Warden Roster API retrieval (`GET /api/students`) | Returns Cloudinary `secure_url` | **PASS** |
| 10 | Replacement upload by Student 1 | `200` + new `secure_url` & `publicId` | **PASS** |
| 11 | Old Cloudinary asset deleted after replacement | `GET` old URL returns `404` | **PASS** (`404`) |
| 12 | Second student uploads image independently | `200` + distinct `secure_url` | **PASS** |
| 13 | Student 1 `photo_url` untouched by Student 2 | Remains Student 1's latest URL | **PASS** |

*(Temporary test students `TEST_CLD_1` / `TEST_CLD_2` and their test Cloudinary assets were cleaned up after verification.)*

### Static & Build Checks

- `bunx eslint` on modified files: **0 errors**
- `bunx tsc --noEmit`: **0 errors**
- `bun run build`: **0 errors** (`71/71` routes)

---

## 8. Remaining Configuration Required

- In **Vercel / Production**, ensure `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` are added to the project's Environment Variables before deploying.
