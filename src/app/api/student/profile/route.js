import { after, NextResponse } from "next/server";
import { query, getPool } from "@/lib/db/mysql.js";
import { calculateProfileCompletion, parseAcademicYear } from "@/lib/utils/profileCompletion.js";
import { WORKFLOW_CONFIG } from "@/config/workflow.js";
import { resolveStudentHostel } from "@/lib/auth/wardenSession.js";
import { getHostelPolicies } from "@/lib/server/hostelPolicy.js";
import { verifyServerSession } from "@/lib/auth/session.js";

/**
 * Helper to format student profile database record into API response format
 */
function formatStudentProfile(s) {
  const data = {
    id: s.id,
    studentId: s.student_id || s.id,
    regNo: s.reg_no,
    regNumber: s.reg_no,
    name: s.name,
    email: s.email || "",
    department: s.department,
    dept: s.department,
    programme: s.programme || "B.Tech",
    section: s.section || "Section A",
    year: s.year,
    batch: s.batch,
    gender: s.gender || "",
    phone: s.phone || s.user_phone || "",
    floor: s.floor || null,
    room: s.room_number || null,
    roomNo: s.room_number || null,
    roomNumber: s.room_number || null,
    roomVerified: Boolean(s.room_verified),
    fatherName: s.father_name || "",
    fatherPhone: s.father_phone || "",
    motherName: s.mother_name || "",
    motherPhone: s.mother_phone || "",
    guardianName: s.guardian_name || "",
    guardianPhone: s.guardian_phone || "",
    guardianRelation: s.guardian_relation || "Father",
    address: s.home_address || "",
    bloodGroup: s.blood_group || "",
    dob: s.dob || "",
    photo: s.photo_url || s.avatar_url || null,
    photoUrl: s.photo_url || s.avatar_url || null,
    photoDataUrl: s.photo_url || s.avatar_url || null,
    profileCompleted: Boolean(s.profile_completed),
    allocationStatus: s.allocation_status || "waiting_for_warden",
    hostelVerification: s.room_number ? "verified" : "unallocated",
    status: s.user_status || "Active",
    accountStatus: s.user_account_status || s.account_status || "APPROVED",
    role: "student",
  };

  const completion = calculateProfileCompletion(data);
  data.completion = completion;
  data.profileCompleteness = completion.percentage;

  return data;
}

async function readSession(request) {
  const verification = await verifyServerSession(request);
  return verification.ok ? verification.session : null;
}

/**
 * GET /api/student/profile?studentId=...
 * Fetch student profile directly from MySQL
 */
export async function GET(request) {
  try {
    const session = await readSession(request);
    if (!session?.id || !session?.role) {
      return NextResponse.json({ ok: false, error: "Authentication required" }, { status: 401 });
    }

    const sessionRole = String(session.role).toLowerCase();
    const { searchParams } = new URL(request.url);
    const requestedId = searchParams.get("studentId") || request.headers.get("x-student-id");
    const studentId =
      sessionRole === "student"
        ? String(session.studentId || session.id).trim()
        : requestedId;

    if (!studentId) {
      return NextResponse.json({ ok: false, error: "Student ID required" }, { status: 400 });
    }

    const cleanId = String(studentId).trim();
    // Fast-path primary-key lookup avoids OR index-merge penalty
    let rows = await query(
      `SELECT
        s.*,
        u.email,
        u.phone as user_phone,
        u.avatar_url,
        u.role,
        u.status as user_status,
        COALESCE(u.account_status, s.account_status, 'PENDING_WARDEN') as user_account_status
      FROM students s
      LEFT JOIN users u ON u.id = s.id
      WHERE s.id = ?
      LIMIT 1`,
      [cleanId]
    );

    if (!rows || rows.length === 0) {
      rows = await query(
        `SELECT
          s.*,
          u.email,
          u.phone as user_phone,
          u.avatar_url,
          u.role,
          u.status as user_status,
          COALESCE(u.account_status, s.account_status, 'PENDING_WARDEN') as user_account_status
        FROM students s
        LEFT JOIN users u ON u.id = s.id OR u.id = s.student_id
        WHERE s.student_id = ? OR s.reg_no = ?
        LIMIT 1`,
        [cleanId, cleanId]
      );
    }

    if (!rows || rows.length === 0) {
      return NextResponse.json({ ok: false, code: "NOT_FOUND", message: "Student record not found in MySQL" }, { status: 404 });
    }

    const s = rows[0];

    // Backend Security: Block pending, rejected, or disabled accounts
    const accStatus = (s.user_account_status || s.account_status || "").toUpperCase();
    if (accStatus === "PENDING_WARDEN" || accStatus === "PENDING") {
      return NextResponse.json(
        { ok: false, code: "PENDING_APPROVAL", message: "Your registration is awaiting Warden approval." },
        { status: 403 }
      );
    }
    if (accStatus === "REJECTED") {
      return NextResponse.json(
        { ok: false, code: "ACCOUNT_REJECTED", message: "Your account registration has been rejected." },
        { status: 403 }
      );
    }
    if (s.user_status === "Disabled" || s.user_status === "disabled") {
      return NextResponse.json(
        { ok: false, code: "ACCOUNT_DISABLED", message: "This account has been disabled." },
        { status: 403 }
      );
    }

    const data = formatStudentProfile(s);

    // Sync profile_completed flag in database in background if needed (80% threshold)
    if (Boolean(s.profile_completed) !== data.completion.meets80Threshold) {
      data.profileCompleted = data.completion.meets80Threshold;
      after(async () => {
        await query(
          "UPDATE students SET profile_completed = ? WHERE id = ? OR student_id = ?",
          [data.completion.meets80Threshold ? 1 : 0, s.id, s.student_id]
        ).catch(() => {});
      });
    }

    return NextResponse.json({ ok: true, data });
  } catch (err) {
    console.error("GET /api/student/profile error:", err);
    return NextResponse.json({ ok: false, message: "Database query failed" }, { status: 500 });
  }
}

/**
 * PUT /api/student/profile
 * Updates student profile in MySQL with independent section persistence
 */
export async function PUT(request) {
  try {
    const session = await readSession(request);
    if (!session?.id || !session?.role) {
      return NextResponse.json({ ok: false, message: "Authentication required" }, { status: 401 });
    }

    const sessionRole = String(session.role).toLowerCase();
    if (!["student", "warden", "correspondent", "admin"].includes(sessionRole)) {
      return NextResponse.json(
        { ok: false, message: "Forbidden: Insufficient permissions to update student profile." },
        { status: 403 }
      );
    }

    const body = await request.json();
    const studentId =
      sessionRole === "student"
        ? String(session.studentId || session.id).trim()
        : (body.studentId || body.id || request.headers.get("x-student-id"));

    if (!studentId) {
      return NextResponse.json({ ok: false, message: "Student ID required" }, { status: 400 });
    }

    // Role Guard: Verify authenticated session server-side (never trust client headers/body)
    const sessionUser = await readSession(request);
    if (!sessionUser?.id || !sessionUser?.role) {
      return NextResponse.json(
        { ok: false, code: "UNAUTHENTICATED", message: "Authentication required." },
        { status: 401 }
      );
    }

    const callerRole = String(sessionUser.role).toLowerCase();
    const sessionStudentId =
      callerRole === "student"
        ? String(sessionUser.studentId || sessionUser.id || "").trim()
        : null;

    if (callerRole === "warden" || callerRole === "correspondent") {
      return NextResponse.json(
        { ok: false, code: "FORBIDDEN", message: "Wardens have read-only access to resident profiles." },
        { status: 403 }
      );
    }
    if (!["student", "staff", "hod", "admin"].includes(callerRole)) {
      return NextResponse.json(
        { ok: false, code: "FORBIDDEN", message: "Unauthorized role for profile updates." },
        { status: 403 }
      );
    }

    const cleanId = sessionStudentId || String(studentId).trim();

    // Verify student exists and account is approved
    const checkRows = await query(
      `SELECT
         s.id, s.student_id, s.department, s.year as existing_year,
         s.room_number as existing_room_number, s.hostel_type, s.gender,
         COALESCE(s.hostel_occupancy_status, 'ACTIVE') AS hostel_occupancy_status,
         s.phone as existing_phone, s.guardian_phone as existing_guardian_phone,
         COALESCE(u.account_status, s.account_status, 'PENDING_WARDEN') AS account_status,
         u.status
       FROM students s
       LEFT JOIN users u ON u.id = s.id OR u.id = s.student_id
       WHERE s.id = ? OR s.student_id = ? OR u.id = ? LIMIT 1`,
      [cleanId, cleanId, cleanId]
    );

    if (!checkRows || checkRows.length === 0) {
      return NextResponse.json({ ok: false, message: "Student record not found." }, { status: 404 });
    }

    const matchedStudent = checkRows[0];
    if (
      sessionStudentId &&
      studentId &&
      String(studentId).trim() !== matchedStudent.id &&
      String(studentId).trim() !== matchedStudent.student_id
    ) {
      return NextResponse.json(
        { ok: false, code: "FORBIDDEN", message: "Unauthorized: You cannot modify another student's profile." },
        { status: 403 }
      );
    }
    const accStatus = (matchedStudent.account_status || "").toUpperCase();
    if (accStatus !== "APPROVED" || matchedStudent.status === "Disabled") {
      return NextResponse.json({ ok: false, code: "FORBIDDEN", message: "Account not approved or disabled." }, { status: 403 });
    }

    // Validate Student Name if provided
    if (body.name !== undefined) {
      const cleanName = typeof body.name === "string" ? body.name.trim() : "";
      if (!cleanName || cleanName.length < 2) {
        return NextResponse.json(
          { ok: false, code: "INVALID_NAME", message: "Student name cannot be empty and must be at least 2 characters." },
          { status: 400 }
        );
      }
      if (cleanName.length > 50) {
        return NextResponse.json(
          { ok: false, code: "INVALID_NAME", message: "Student name cannot exceed 50 characters." },
          { status: 400 }
        );
      }
      if (!/^[a-zA-Z\s.']+$/.test(cleanName)) {
        return NextResponse.json(
          { ok: false, code: "INVALID_NAME", message: "Student name may only contain letters, spaces, dots, and apostrophes." },
          { status: 400 }
        );
      }
    }

    // Validate Academic Year if provided (1st Year - 4th Year, preserving historical outpass assignments)
    let validatedYear = undefined;
    if (body.year !== undefined && body.year !== null && body.year !== "") {
      const parsedYear = parseAcademicYear(body.year);
      if (!parsedYear || ![1, 2, 3, 4].includes(parsedYear)) {
        return NextResponse.json(
          { ok: false, code: "INVALID_YEAR", message: "Unsupported academic year. Please choose 1st Year through 4th Year." },
          { status: 400 }
        );
      }
      if (!matchedStudent.department || String(matchedStudent.department).trim().length === 0) {
        return NextResponse.json(
          { ok: false, code: "INVALID_ACADEMIC_RECORD", message: "Department record missing; cannot update academic year." },
          { status: 400 }
        );
      }
      validatedYear = parsedYear;
    }

    // Validate mobile numbers if provided
    const normalizeTenDigit = (val) => {
      if (val === undefined || val === null) return "";
      const trimmed = String(val).trim();
      return trimmed;
    };

    const incomingPhone = body.phone !== undefined ? normalizeTenDigit(body.phone) : undefined;
    const incomingGuardianPhone = body.guardianPhone !== undefined ? normalizeTenDigit(body.guardianPhone) : undefined;
    const incomingFatherPhone = body.fatherPhone !== undefined ? normalizeTenDigit(body.fatherPhone) : undefined;
    const incomingMotherPhone = body.motherPhone !== undefined ? normalizeTenDigit(body.motherPhone) : undefined;

    if (incomingPhone !== undefined && incomingPhone !== "" && !/^[6-9]\d{9}$/.test(incomingPhone)) {
      return NextResponse.json(
        { ok: false, code: "INVALID_PHONE", message: "Enter a valid 10-digit Indian mobile number." },
        { status: 400 }
      );
    }
    if (incomingGuardianPhone !== undefined && incomingGuardianPhone !== "" && !/^[6-9]\d{9}$/.test(incomingGuardianPhone)) {
      return NextResponse.json(
        { ok: false, code: "INVALID_GUARDIAN_PHONE", message: "Enter a valid 10-digit Indian Parent / Guardian mobile number." },
        { status: 400 }
      );
    }
    if (incomingFatherPhone !== undefined && incomingFatherPhone !== "" && !/^[6-9]\d{9}$/.test(incomingFatherPhone)) {
      return NextResponse.json(
        { ok: false, code: "INVALID_FATHER_PHONE", message: "Enter a valid 10-digit Indian father mobile number." },
        { status: 400 }
      );
    }
    if (incomingMotherPhone !== undefined && incomingMotherPhone !== "" && !/^[6-9]\d{9}$/.test(incomingMotherPhone)) {
      return NextResponse.json(
        { ok: false, code: "INVALID_MOTHER_PHONE", message: "Enter a valid 10-digit Indian mother mobile number." },
        { status: 400 }
      );
    }

    const effectiveStudentPhone = incomingPhone !== undefined ? incomingPhone : normalizeTenDigit(matchedStudent.existing_phone);
    const effectiveGuardianPhone = incomingGuardianPhone !== undefined ? incomingGuardianPhone : normalizeTenDigit(matchedStudent.existing_guardian_phone);
    if (effectiveStudentPhone && effectiveGuardianPhone && effectiveStudentPhone === effectiveGuardianPhone) {
      return NextResponse.json(
        {
          ok: false,
          code: "GUARDIAN_PHONE_SAME_AS_STUDENT",
          message: "Parent / Guardian mobile number cannot be the same as the student's mobile number.",
        },
        { status: 400 }
      );
    }

    // Dynamic field building: Only update fields that were explicitly passed in the request body
    // This guarantees independent section saves (e.g. updating Parent details preserves Guardian and Student info).
    const studentUpdates = [];
    const studentParams = [];

    const fieldMap = {
      name: "name",
      gender: "gender",
      phone: "phone",
      bloodGroup: "blood_group",
      address: "home_address",
      dob: "dob",
      fatherName: "father_name",
      fatherPhone: "father_phone",
      motherName: "mother_name",
      motherPhone: "mother_phone",
      guardianName: "guardian_name",
      guardianPhone: "guardian_phone",
      guardianRelation: "guardian_relation",
      photoUrl: "photo_url",
      photo: "photo_url",
    };

    if (validatedYear !== undefined) {
      studentUpdates.push("year = ?");
      studentParams.push(validatedYear);
    }

    // Validate & authorize Room Number update if provided
    const rawRoomInput = body.roomNumber !== undefined ? body.roomNumber : body.roomNo !== undefined ? body.roomNo : body.room;
    if (rawRoomInput !== undefined) {
      if (String(matchedStudent.hostel_occupancy_status || "ACTIVE").toUpperCase() === "VACATED") {
        return NextResponse.json(
          { ok: false, code: "HOSTEL_VACATED", message: "Vacated students cannot update their room number." },
          { status: 403 }
        );
      }

      const cleanRoom = String(rawRoomInput || "").trim().toUpperCase();
      if (!cleanRoom || !/^[A-Z0-9-]{1,20}$/.test(cleanRoom)) {
        return NextResponse.json(
          { ok: false, code: "INVALID_ROOM", message: "Enter a valid room number (1–20 alphanumeric characters or hyphens)." },
          { status: 400 }
        );
      }

      const existingRoom = String(matchedStudent.existing_room_number || "").trim().toUpperCase();
      if (cleanRoom !== existingRoom) {
        const { policies } = await getHostelPolicies();
        if (policies.student_room_editing_enabled === false) {
          return NextResponse.json(
            { ok: false, code: "POLICY_DISABLED", message: "Student room editing is currently disabled by hostel policy." },
            { status: 403 }
          );
        }
        const roomCapacity = Number(policies.max_room_capacity || WORKFLOW_CONFIG.roomCapacity || 4);
        const myHostel = resolveStudentHostel(matchedStudent);
        const conn = await getPool().getConnection();
        try {
          await conn.beginTransaction();
          const [occupants] = await conn.execute(
            `SELECT id, student_id, hostel_type, gender
             FROM students
             WHERE UPPER(room_number) = ?
               AND COALESCE(hostel_occupancy_status, 'ACTIVE') = 'ACTIVE'
               AND id != ?
               AND COALESCE(student_id, '') != ?
             FOR UPDATE`,
            [cleanRoom, matchedStudent.id, matchedStudent.student_id || matchedStudent.id]
          );

          for (const occ of occupants || []) {
            const occHostel = resolveStudentHostel(occ);
            if (
              (myHostel === "BOYS" || myHostel === "GIRLS") &&
              (occHostel === "BOYS" || occHostel === "GIRLS") &&
              occHostel !== myHostel
            ) {
              await conn.rollback();
              return NextResponse.json(
                { ok: false, code: "HOSTEL_MISMATCH", message: `Room ${cleanRoom} belongs to the ${occHostel === "BOYS" ? "Boys" : "Girls"} Hostel.` },
                { status: 403 }
              );
            }
          }

          if ((occupants || []).length >= roomCapacity) {
            await conn.rollback();
            return NextResponse.json(
              {
                ok: false,
                code: "ROOM_FULL",
                message: `Room ${cleanRoom} is already at full capacity (${roomCapacity}/${roomCapacity} beds occupied).`,
              },
              { status: 409 }
            );
          }

          await conn.execute(
            `UPDATE students SET room_number = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? OR student_id = ?`,
            [cleanRoom, matchedStudent.id, matchedStudent.student_id]
          );
          await conn.commit();
        } catch (roomTxErr) {
          await conn.rollback();
          throw roomTxErr;
        } finally {
          conn.release();
        }
      }
    }

    for (const [prop, col] of Object.entries(fieldMap)) {
      if (body[prop] !== undefined) {
        // Avoid duplicate push if both photo and photoUrl were sent
        if (studentUpdates.some((u) => u.startsWith(`${col} =`))) {
          continue;
        }
        const val = typeof body[prop] === "string" ? body[prop].trim() : body[prop];
        studentUpdates.push(`${col} = ?`);
        studentParams.push(val === "" ? null : val);
      }
    }

    if (studentUpdates.length > 0) {
      studentUpdates.push("updated_at = CURRENT_TIMESTAMP");
      studentParams.push(matchedStudent.id, matchedStudent.student_id);

      await query(
        `UPDATE students SET ${studentUpdates.join(", ")} WHERE id = ? OR student_id = ?`,
        studentParams
      );
    }

    // Update users table for synchronized fields
    const userUpdates = [];
    const userParams = [];
    if (body.name !== undefined) {
      userUpdates.push("name = ?");
      userParams.push(body.name?.trim() || null);
    }
    if (body.phone !== undefined) {
      userUpdates.push("phone = ?");
      userParams.push(body.phone?.trim() || null);
    }
    const finalPhoto = body.photoUrl || body.photo;
    if (finalPhoto !== undefined) {
      userUpdates.push("avatar_url = ?");
      userParams.push(finalPhoto || null);
    }

    if (userUpdates.length > 0) {
      userUpdates.push("updated_at = CURRENT_TIMESTAMP");
      userParams.push(matchedStudent.id, matchedStudent.student_id);
      await query(
        `UPDATE users SET ${userUpdates.join(", ")} WHERE id = ? OR id = ?`,
        userParams
      );
    }

    // Fetch the updated record from MySQL to calculate fresh score & status
    const refreshedRows = await query(
      `SELECT
        s.*,
        u.email,
        u.phone as user_phone,
        u.avatar_url,
        u.role,
        u.status as user_status,
        COALESCE(u.account_status, s.account_status, 'APPROVED') as user_account_status
      FROM students s
      LEFT JOIN users u ON u.id = s.id OR u.id = s.student_id
      WHERE s.id = ? OR s.student_id = ?
      LIMIT 1`,
      [matchedStudent.id, matchedStudent.student_id]
    );

    const refreshed = refreshedRows[0];
    const formatted = formatStudentProfile(refreshed);

    // Update profile_completed in database (80% threshold)
    await query(
      "UPDATE students SET profile_completed = ? WHERE id = ? OR student_id = ?",
      [formatted.completion.meets80Threshold ? 1 : 0, matchedStudent.id, matchedStudent.student_id]
    ).catch(() => {});

    formatted.profileCompleted = formatted.completion.meets80Threshold;

    return NextResponse.json({
      ok: true,
      message: "Profile updated successfully in MySQL",
      data: formatted,
      completion: formatted.completion,
    });
  } catch (err) {
    console.error("PUT /api/student/profile error:", err);
    return NextResponse.json({ ok: false, message: "Failed to update profile in database: " + err.message }, { status: 500 });
  }
}
