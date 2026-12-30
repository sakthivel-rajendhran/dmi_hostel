/**
 * Student Service
 * Manages student resident records, directory listing, room allocation, registration, and profile completeness.
 */

import { MOCK_STUDENTS, MOCK_USERS, MOCK_ROOMS, STORAGE_KEYS, getPersistentMock } from "@/lib/mock/index.js";
import { simulateLatency, successResponse, errorResponse, paginate } from "./base.js";
import { generateStudentId } from "@/lib/utils/student-id.js";
import { WORKFLOW_CONFIG } from "@/config/workflow.js";
import { PASS_STATUSES } from "@/config/status.js";
import { ROLES } from "@/config/roles.js";
import { getCurrentSession } from "./authService.js";
import { getPolicy } from "@/lib/services/settingsService.js";
import { getRegisterSchema, getFloorForRoom } from "@/lib/validators.js";
import { notificationService } from "./notificationService.js";
import { calculateProfileCompletion } from "@/lib/utils/profileCompletion.js";

/**
 * List students with search, filters and pagination
 */
export async function listStudents({ page = 1, pageSize = 10, search = "", department = "", year = "", floor = "", status = "accepted" } = {}) {
  // 1. Query MySQL API if in browser
  if (typeof window !== "undefined") {
    try {
      const params = new URLSearchParams();
      if (status) params.set("status", status);
      if (department) params.set("department", department);
      if (year) params.set("year", String(year));
      if (search) params.set("search", search);
      if (floor) params.set("floor", floor);

      const res = await fetch(`/api/students?${params.toString()}`);
      if (res.ok) {
        const json = await res.json();
        if (json.ok && Array.isArray(json.data)) {
          const paginationMeta = paginate(json.data, page, pageSize);
          return successResponse(paginationMeta.items, {
            total: paginationMeta.total,
            page: paginationMeta.page,
            pageSize: paginationMeta.pageSize,
            totalPages: paginationMeta.totalPages,
          });
        }
      }
    } catch (e) {
      console.warn("Could not fetch students from MySQL /api/students:", e);
    }

    // Return empty list if no records or error in MySQL - do not use mock students
    const paginationMeta = paginate([], page, pageSize);
    return successResponse(paginationMeta.items, {
      total: 0,
      page,
      pageSize,
      totalPages: 0,
    });
  }

  const paginationMeta = paginate([], page, pageSize);
  return successResponse(paginationMeta.items, {
    total: 0,
    page,
    pageSize,
    totalPages: 0,
  });
}

const inFlightProfileRequests = new Map();

/**
 * Retrieve student by ID or Student Number
 * @param {string} studentId
 */
export async function getStudentById(studentId) {
  // 1. Query MySQL profile API with in-flight deduplication
  if (typeof window !== "undefined" && studentId) {
    const key = String(studentId).trim();
    try {
      let pending = inFlightProfileRequests.get(key);
      if (!pending) {
        pending = fetch(`/api/student/profile?studentId=${encodeURIComponent(key)}`, {
          credentials: "include",
        })
          .then(async (res) => {
            if (!res.ok) return null;
            return res.json();
          })
          .finally(() => {
            inFlightProfileRequests.delete(key);
          });
        inFlightProfileRequests.set(key, pending);
      }
      const json = await pending;
      if (json?.ok && json?.data) {
        return successResponse(json.data);
      }
    } catch (e) {
      console.warn("Could not fetch student from MySQL API:", e);
    }
  }

  return errorResponse("NOT_FOUND", "Student record not found in system.");
}

/**
 * Check if a Register Number is already registered
 * @param {object} params
 * @param {string} params.regNo
 * @param {string} [params.excludeStudentId]
 */
export async function checkRegNoAvailable({ regNo, excludeStudentId } = {}) {
  if (!regNo) return { available: true };
  const cleanRegNo = String(regNo).trim().toUpperCase();

  // Check MySQL first
  if (typeof window !== "undefined") {
    try {
      const res = await fetch("/api/auth/check-reg", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ regNo: cleanRegNo, excludeStudentId }),
      });
      const data = await res.json();
      if (data && data.available === false) {
        return {
          available: false,
          error: data.error || "REGNO_EXISTS",
          message: data.message || "Register Number is already registered in MySQL.",
        };
      }
    } catch (e) {
      console.warn("Could not check MySQL for regNo, falling back:", e);
    }
  }

  const students = getPersistentMock(STORAGE_KEYS.STUDENTS, MOCK_STUDENTS);
  const users = getPersistentMock(STORAGE_KEYS.USERS, MOCK_USERS);

  const existsInStudents = students.some(
    (s) => (s.regNo === cleanRegNo || s.regNumber === cleanRegNo) && s.studentId !== excludeStudentId
  );
  const existsInUsers = users.some(
    (u) => (u.regNo === cleanRegNo || u.regNumber === cleanRegNo) && u.studentId !== excludeStudentId && u.id !== excludeStudentId
  );

  if (existsInStudents || existsInUsers) {
    return { available: false, error: "REGNO_EXISTS", message: "Register number is already registered." };
  }
  return { available: true };
}

/**
 * Check room availability and capacity
 * @param {object} params
 * @param {string} params.floor
 * @param {string} params.roomNo
 */
export async function checkRoomAvailability({ floor, roomNo } = {}) {
  if (!floor || !roomNo) {
    return { available: false, error: "MISSING_PARAMS", message: "Floor and Room Number required." };
  }

  const cleanRoom = String(roomNo).trim().toUpperCase();
  const students = getPersistentMock(STORAGE_KEYS.STUDENTS, MOCK_STUDENTS);

  // Count active students in this room
  const occupants = students.filter(
    (s) => s.floor === floor && (s.room === cleanRoom || s.roomNo === cleanRoom || s.roomNumber === cleanRoom)
  );

  const capacity = WORKFLOW_CONFIG.roomCapacity || 4;
  const count = occupants.length;

  if (count >= capacity) {
    return {
      available: false,
      occupied: count,
      capacity,
      error: "ROOM_FULL",
      message: `Room ${cleanRoom} is already at full capacity (${count}/${capacity} residents).`,
    };
  }

  return {
    available: true,
    occupied: count,
    capacity,
  };
}

/**
 * Check profile completeness for a student
 * Required fields: photo, phone, guardianName, guardianPhone, floor & room (unless unallocated)
 * @param {string} studentId
 */
export async function getProfileCompleteness(studentId) {
  const res = await getStudentById(studentId);
  if (!res.ok) {
    return successResponse({
      complete: false,
      meets80Threshold: false,
      is100Percent: false,
      threshold: 80,
      percentage: 0,
      filledCount: 0,
      totalRequired: 12,
      missingFields: ["Profile Record"],
      missingFieldKeys: ["all"],
    });
  }

  const s = res.data;
  const stats = s.completion || calculateProfileCompletion(s);

  return successResponse({
    complete: stats.meets80Threshold ?? stats.percentage >= 80,
    meets80Threshold: stats.meets80Threshold ?? stats.percentage >= 80,
    is100Percent: Boolean(stats.is100Percent),
    threshold: stats.threshold || 80,
    percentage: stats.percentage,
    filledCount: stats.filledCount,
    totalRequired: stats.totalRequired,
    missingFields: stats.missingFields,
    missingFieldKeys: stats.missingFieldKeys,
    isUnallocated: s.hostelVerification === "unallocated",
  });
}

/**
 * Register a new student via the Sign-Up Wizard
 * Strictly enforces active roomAllocationMode and photo policy
 * @param {object} payload
 */
export async function registerStudent(payload) {
  await simulateLatency(300, 600);

  const policy = getPolicy();
  const hasRoomSelection = Boolean(payload?.floor && payload?.roomNo);
  const mode = hasRoomSelection ? (policy.roomAllocationMode || "student_enters") : "warden_allocates";

  // Validate payload against Zod schema
  const schema = getRegisterSchema(mode);
  const parseResult = schema.safeParse(payload);
  if (!parseResult.success) {
    const firstIssue = parseResult.error.issues[0];
    return errorResponse("VALIDATION_ERROR", firstIssue ? firstIssue.message : "Invalid registration details.");
  }

  const data = parseResult.data;

  // 1. Check duplicate email
  const users = getPersistentMock(STORAGE_KEYS.USERS, MOCK_USERS);
  const students = getPersistentMock(STORAGE_KEYS.STUDENTS, MOCK_STUDENTS);

  const cleanEmail = data.email.trim().toLowerCase();
  const emailTaken = users.some((u) => u.email && u.email.toLowerCase() === cleanEmail) ||
    students.some((s) => s.email && s.email.toLowerCase() === cleanEmail);

  if (emailTaken) {
    return errorResponse("EMAIL_EXISTS", "An account with this email address already exists.");
  }

  // 2. Check duplicate Register Number
  const regNoCheck = await checkRegNoAvailable({ regNo: data.regNo });
  if (!regNoCheck.available) {
    return errorResponse("REGNO_EXISTS", regNoCheck.message || "This Register Number is already registered.");
  }

  // 3. Handle Hostel Allocation according to roomAllocationMode
  let floor = null;
  let floorLabel = null;
  let roomNo = data.roomNo ? String(data.roomNo).trim().toUpperCase() : null;
  let hostelVerification = roomNo ? "allocated" : "unallocated";

  if (roomNo) {
    floor = data.floor || getFloorForRoom(roomNo);
    const flConfig = WORKFLOW_CONFIG.floors?.find((f) => f.id === floor);
    floorLabel = flConfig ? flConfig.label : floor;
  } else if (hasRoomSelection && mode === "student_enters") {
    floor = data.floor;
    const flConfig = WORKFLOW_CONFIG.floors?.find((f) => f.id === floor);
    floorLabel = flConfig ? flConfig.label : floor;
    roomNo = data.roomNo;
    hostelVerification = "pending";
  } else {
    // Mode is warden_allocates and no room provided: floor & room null
    floor = null;
    floorLabel = null;
    roomNo = null;
    hostelVerification = "unallocated";
  }

  // 4. Save directly into MySQL database (Do NOT store in browser mock storage)
  if (typeof window !== "undefined") {
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: data.name,
          email: cleanEmail,
          gender: data.gender,
          dept: data.dept,
          year: data.year,
          phone: data.phone || "",
          regNo: data.regNo,
          guardianName: data.guardianName || "",
          guardianPhone: data.guardianPhone || "",
          guardianRelation: data.guardianRelation || "Father",
          floor,
          roomNo,
          photoDataUrl: data.photoDataUrl || null,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.ok) {
        return errorResponse(
          json.code || "REGISTRATION_FAILED",
          json.message || "Failed to create resident account in MySQL."
        );
      }

      // DO NOT store in browser localStorage. Return real MySQL database record.
      return successResponse(json.data);
    } catch (apiErr) {
      console.error("MySQL registration API failed:", apiErr);
      return errorResponse("NETWORK_ERROR", "Could not connect to MySQL database service.");
    }
  }

  // Server-side fallback: Generate Student ID (e.g. CSE-1-002)
  const existingIds = [
    ...students.map((s) => s.studentId || s.id),
    ...users.map((u) => u.studentId || u.id),
  ];

  const studentId = generateStudentId({
    dept: data.dept,
    year: data.year,
    existingIds,
  });

  const defaultPassword = WORKFLOW_CONFIG.defaultPassword;

  // 5. Construct full record
  const newStudent = {
    id: studentId,
    studentId,
    name: data.name.trim(),
    email: cleanEmail,
    department: data.dept,
    dept: data.dept,
    year: Number(data.year),
    programme: data.programme,
    section: data.section,
    batch,
    regNumber: data.regNo,
    regNo: data.regNo,
    floor,
    floorLabel,
    room: roomNo,
    roomNo,
    roomNumber: roomNo,
    bed: roomNo ? "Bed A" : null,
    hostelVerification,
    phone: data.phone ? String(data.phone).trim() : "",
    guardianName: data.guardianName ? String(data.guardianName).trim() : "",
    guardianPhone: data.guardianPhone ? String(data.guardianPhone).trim() : "",
    guardianRelation: data.guardianRelation || "Father",
    photo: data.photoDataUrl || null,
    photoDataUrl: data.photoDataUrl || null,
    avatar: data.name.slice(0, 2).toUpperCase(),
    status: "Active",
    role: "student",
    mustChangePassword: true,
    defaultPassword,
    createdAt: new Date().toISOString(),
  };

  return successResponse({
    studentId,
    defaultPassword,
    user: newStudent,
    mode,
  });
}

/**
 * Warden allocates or changes a student's room
 * @param {object} params
 * @param {string} params.studentId
 * @param {string} params.floor
 * @param {string} params.roomNo
 * @param {string} [params.actor]
 */
export async function allocateRoom({ studentId, floor, roomNo, actor = "Chief Warden" } = {}) {
  await simulateLatency(200, 400);

  const session = getCurrentSession();
  const callerRole = session?.user?.role || session?.role;
  if (callerRole === ROLES.CORRESPONDENT) {
    return errorResponse("NOT_ALLOWED", "Correspondent has read-only oversight access.");
  }
  if (callerRole === ROLES.WARDEN) {
    return errorResponse("NOT_ALLOWED", "Wardens have read-only access to resident profiles.");
  }

  // Check room capacity
  const check = await checkRoomAvailability({ floor, roomNo });
  if (!check.available) {
    return errorResponse("ROOM_FULL", check.message || "Room is full.");
  }

  const flConfig = WORKFLOW_CONFIG.floors.find((f) => f.id === floor);
  const floorLabel = flConfig ? flConfig.label : floor;

  const patch = {
    floor,
    floorLabel,
    room: roomNo,
    roomNo,
    roomNumber: roomNo,
    hostelVerification: "verified",
  };

  const updateRes = await updateStudent(studentId, patch);
  if (!updateRes.ok) return updateRes;

  // Create notification
  try {
    await notificationService.createNotification({
      userId: studentId,
      studentId,
      type: "announcement",
      category: "room",
      title: "Hostel Room Allocated",
      message: `Your hostel room has been allocated: ${floorLabel}, Room ${roomNo}.`,
      author: actor,
    });
  } catch (e) {
    console.warn("Could not send room allocation notification:", e);
  }

  return updateRes;
}

/**
 * Update hostel verification status
 * @param {object} params
 * @param {string} params.studentId
 * @param {string} params.status - 'verified' | 'pending' | 'unallocated' | 'needs_correction'
 * @param {string} [params.note]
 */
export async function setHostelVerification({ studentId, status, note } = {}) {
  await simulateLatency(150, 300);

  const session = getCurrentSession();
  const callerRole = session?.user?.role || session?.role;
  if (callerRole === ROLES.CORRESPONDENT) {
    return errorResponse("NOT_ALLOWED", "Correspondent has read-only oversight access.");
  }
  if (callerRole === ROLES.WARDEN) {
    return errorResponse("NOT_ALLOWED", "Wardens have read-only access to resident profiles.");
  }

  const patch = { hostelVerification: status };
  return updateStudent(studentId, patch);
}

/**
 * Enroll a new student, legacy helper
 */
export async function createStudent(studentData) {
  const session = getCurrentSession();
  const callerRole = session?.user?.role || session?.role;
  if (callerRole === ROLES.CORRESPONDENT) {
    return errorResponse("NOT_ALLOWED", "Correspondent has read-only oversight access.");
  }
  if (callerRole === ROLES.WARDEN) {
    return errorResponse("NOT_ALLOWED", "Wardens have read-only access to resident profiles.");
  }

  return registerStudent(studentData);
}

/**
 * Update an existing student record (Profile update)
 * Synchronizes with persistent users, students, and active session
 * @param {string} studentId
 * @param {object} patch
 */
export async function updateStudent(studentId, patch) {
  await simulateLatency(150, 300);

  const session = getCurrentSession();
  const callerRole = session?.user?.role || session?.role;
  if (callerRole === ROLES.CORRESPONDENT) {
    return errorResponse("NOT_ALLOWED", "Correspondent has read-only oversight access.");
  }
  if (callerRole === ROLES.WARDEN) {
    return errorResponse("NOT_ALLOWED", "Wardens have read-only access to resident profiles.");
  }

  // 1. Direct MySQL Database Update when running in browser
  if (typeof window !== "undefined" && studentId) {
    try {
      const res = await fetch("/api/student/profile", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "x-student-id": studentId,
        },
        body: JSON.stringify({
          studentId,
          ...patch,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.ok) {
        return errorResponse("UPDATE_FAILED", json.message || "Failed to update profile in database.");
      }

      const updatedRecord = json.data;

      // Synchronize active session in localStorage so that header, profile cards, and forms update instantly
      try {
        const sessionRaw = localStorage.getItem("dmi_auth_session_v2");
        if (sessionRaw) {
          const activeSession = JSON.parse(sessionRaw);
          if (
            activeSession.user &&
            (activeSession.user.studentId === studentId || activeSession.user.id === studentId)
          ) {
            activeSession.user = { ...activeSession.user, ...updatedRecord };
            localStorage.setItem("dmi_auth_session_v2", JSON.stringify(activeSession));
            window.dispatchEvent(new Event("storage"));
          }
        }
      } catch (e) {
        console.warn("Could not sync local session user:", e);
      }

      return successResponse(updatedRecord);
    } catch (apiErr) {
      console.error("PUT /api/student/profile failed:", apiErr);
      return errorResponse("NETWORK_ERROR", "Could not connect to student profile service.");
    }
  }

  // Fallback for non-browser environment
  return successResponse({ studentId, ...patch });
}

export const updateStudentProfile = updateStudent;

/**
 * Get aggregate statistics for students
 */
export async function getStudentStats() {
  if (typeof window !== "undefined") {
    try {
      const res = await fetch("/api/warden/stats");
      if (res.ok) {
        const json = await res.json();
        if (json.ok && json.data) {
          const d = json.data;
          return successResponse({
            totalResidents: d.totalRegistered || 0,
            activeInside: Math.max(0, (d.totalRegistered || 0) - (d.studentsOutside || 0)),
            currentlyOutside: d.studentsOutside || 0,
            totalRooms: 120,
            occupancyRate: d.totalRegistered > 0 ? `${Math.round((d.allocatedStudents / Math.max(1, d.totalRegistered)) * 100)}%` : "0%",
          });
        }
      }
    } catch (e) {
      console.warn("Could not fetch student stats from MySQL API:", e);
    }
  }

  const students = getPersistentMock(STORAGE_KEYS.STUDENTS, []);
  return successResponse({
    totalResidents: students.length,
    activeInside: students.length,
    currentlyOutside: 0,
    totalRooms: 120,
    occupancyRate: "0%",
  });
}

/**
 * Helper to get current staff or hod user from session or fallback
 */
function getActiveStaffOrHod() {
  const session = getCurrentSession();
  if (session?.user && (session.user.role === ROLES.STAFF || session.user.role === ROLES.HOD)) {
    return session.user;
  }
  return MOCK_USERS.find((u) => u.role === ROLES.STAFF) || MOCK_USERS[3];
}

function matchesFloorFilter(rawFloor, filterFloor) {
  if (!filterFloor || filterFloor === "all") return true;
  const f = String(rawFloor || "").trim().toUpperCase();
  const target = String(filterFloor).trim().toUpperCase();
  if (target === "GF" || target.includes("GROUND")) return f === "GF" || f.includes("GROUND");
  if (target === "F2" || target.includes("2")) return f === "F2" || f.includes("2");
  if (target === "F3" || target.includes("3")) return f === "F3" || f.includes("3");
  if (target === "F4" || target.includes("4")) return f === "F4" || f.includes("4");
  return f === target;
}

/**
 * List students scoped to active staff/hod department and assigned years
 */
export async function listForDepartment({ filters = {}, page = 1, pageSize = 20 } = {}) {
  await simulateLatency(150, 300);
  const user = getActiveStaffOrHod();
  const dept = user.dept || user.department || "CSE";
  const deptQuery = dept === "ALL" ? "all" : dept;
  const isStaff = user.role === ROLES.STAFF || user.role === "staff";
  const isHod = user.role === ROLES.HOD || user.role === "hod";
  const assignedYears = Array.isArray(user.assignedYears) ? user.assignedYears : [];

  let students = [];
  let passes = [];

  if (typeof window !== "undefined") {
    try {
      const [stuRes, passRes] = await Promise.all([
        fetch(`/api/students?department=${encodeURIComponent(deptQuery)}&status=accepted`),
        fetch(
          `/api/outpass/list?role=${isHod ? "hod" : "staff"}&department=${encodeURIComponent(deptQuery)}&includeAllTypes=1`
        ),
      ]);

      if (stuRes.ok) {
        const json = await stuRes.json();
        if (json.ok && Array.isArray(json.data)) {
          students = json.data;
        }
      }

      if (passRes.ok) {
        const json = await passRes.json();
        if (json.ok && Array.isArray(json.data)) {
          passes = json.data;
        }
      }
    } catch (e) {
      console.warn("Could not fetch department students/passes from MySQL:", e);
    }
  }

  // Department & Year scope
  const deptStudents = students.filter((s) => {
    const sDept = s.department || s.dept || "";
    if (dept !== "ALL" && sDept.toUpperCase() !== dept.toUpperCase()) return false;
    if (isStaff && assignedYears.length > 0) {
      return assignedYears.includes(Number(s.year));
    }
    return true;
  });

  // Current month bounds for monthly Home Pass applications count
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth();
  const ninetyDaysAgo = new Date(now.getTime() - 90 * 86400000);

  // Enrich each student from real MySQL outpass records
  const enriched = deptStudents.map((s) => {
    const studentPasses = passes.filter(
      (p) =>
        p.studentId === s.id ||
        p.studentId === s.studentId ||
        p.student_id === s.id ||
        p.student_id === s.studentId
    );

    // Current Campus Presence (across both Local Pass and Home Pass)
    const overduePass = studentPasses.find((p) => (p.status || "").toLowerCase() === PASS_STATUSES.OVERDUE);
    const outPass = studentPasses.find((p) => (p.status || "").toLowerCase() === PASS_STATUSES.OUT);

    let campusStatus = "in_campus";
    let activePass = null;
    if (overduePass) {
      campusStatus = "overdue";
      activePass = overduePass;
    } else if (outPass) {
      campusStatus = "out";
      activePass = outPass;
    }

    // Home Pass records (unlimited policy — no quota)
    const homePasses = studentPasses.filter((p) => (p.type || "").toLowerCase().includes("home"));

    const homePassesThisMonth = homePasses.filter((p) => {
      const st = (p.status || "").toLowerCase();
      if (st === "cancelled") return false;
      const passDate = new Date(p.appliedAt || p.createdAt || p.departureTime || p.fromTime || 0);
      return passDate.getFullYear() === currentYear && passDate.getMonth() === currentMonth;
    });

    const homePassPendingCount = homePasses.filter((p) =>
      ["pending", "recommended"].includes((p.status || "").toLowerCase())
    ).length;

    const homePassApprovedCount = homePasses.filter((p) =>
      ["approved", "gate_pass_issued"].includes((p.status || "").toLowerCase())
    ).length;

    const currentlyOutsideHomePass = homePasses.filter((p) =>
      ["out", "overdue"].includes((p.status || "").toLowerCase())
    ).length;

    const homePassReturnedCount = homePasses.filter(
      (p) => (p.status || "").toLowerCase() === "returned"
    ).length;

    // Late returns in last 90 days
    const lateReturnsCount = studentPasses.filter((p) => {
      const passDate = new Date(p.actualReturnTime || p.appliedAt || p.createdAt || 0);
      if (passDate < ninetyDaysAgo) return false;
      return Boolean(p.isLate) || (p.status || "").toLowerCase() === PASS_STATUSES.OVERDUE;
    }).length;

    return {
      ...s,
      campusStatus,
      activePass,
      homePassApplicationsThisMonth: homePassesThisMonth.length,
      homePassesUsedThisMonth: homePassesThisMonth.length,
      homePassPendingCount,
      homePassApprovedCount,
      currentlyOutsideHomePass,
      homePassReturnedCount,
      homePassTotalApplications: homePasses.filter((p) => (p.status || "").toLowerCase() !== "cancelled").length,
      lateReturnsCount,
    };
  });

  let filtered = [...enriched];

  // Filters
  if (filters.search) {
    const q = filters.search.toLowerCase().trim();
    filtered = filtered.filter(
      (s) =>
        (s.name && s.name.toLowerCase().includes(q)) ||
        (s.studentId && s.studentId.toLowerCase().includes(q)) ||
        (s.regNo && s.regNo.toLowerCase().includes(q)) ||
        (s.room && s.room.toLowerCase().includes(q)) ||
        (s.roomNo && s.roomNo.toLowerCase().includes(q)) ||
        (s.email && s.email.toLowerCase().includes(q))
    );
  }

  if (filters.year && filters.year !== "all") {
    filtered = filtered.filter((s) => String(s.year) === String(filters.year));
  }

  if (filters.floor && filters.floor !== "all") {
    filtered = filtered.filter((s) => matchesFloorFilter(s.floor, filters.floor));
  }

  if (filters.campusStatus && filters.campusStatus !== "all") {
    filtered = filtered.filter((s) => s.campusStatus === filters.campusStatus);
  }

  if (filters.homePass && filters.homePass !== "all") {
    if (filters.homePass === "has_applications") {
      filtered = filtered.filter((s) => s.homePassApplicationsThisMonth > 0);
    } else if (filters.homePass === "currently_outside") {
      filtered = filtered.filter((s) => s.currentlyOutsideHomePass > 0);
    } else if (filters.homePass === "pending") {
      filtered = filtered.filter((s) => s.homePassPendingCount > 0);
    } else if (filters.homePass === "approved") {
      filtered = filtered.filter((s) => s.homePassApprovedCount > 0);
    }
  }

  const paginationMeta = paginate(filtered, page, pageSize);
  return successResponse(paginationMeta.items, {
    total: paginationMeta.total,
    page: paginationMeta.page,
    pageSize: paginationMeta.pageSize,
    totalPages: paginationMeta.totalPages,
  });
}

/**
 * Get student details scoped strictly to user department and assigned years
 */
export async function getByIdScoped(studentId) {
  await simulateLatency(100, 200);

  const session = getCurrentSession();
  const callerRole = session?.user?.role || session?.role;
  const isCampusWide =
    callerRole === ROLES.CORRESPONDENT ||
    callerRole === ROLES.WARDEN;

  const studentRes = await getStudentById(studentId);
  if (!studentRes.ok) return studentRes;

  const student = studentRes.data;

  if (!isCampusWide) {
    const user = getActiveStaffOrHod();
    const dept = user.dept || user.department || "CSE";
    const isStaff = user.role === ROLES.STAFF || user.role === "staff";
    const assignedYears = Array.isArray(user.assignedYears) ? user.assignedYears : [];

    const sDept = student.department || student.dept || "";
    if (dept !== "ALL" && sDept.toUpperCase() !== dept.toUpperCase()) {
      return errorResponse("NOT_ALLOWED", "Student record is out of your department scope.");
    }

    if (isStaff && assignedYears.length > 0 && !assignedYears.includes(Number(student.year))) {
      return errorResponse("NOT_ALLOWED", "Student belongs to an unassigned year.");
    }
  }

  // Enrich with real pass history from MySQL
  let studentPasses = [];
  if (typeof window !== "undefined") {
    try {
      const targetKey = student.studentId || student.id;
      const res = await fetch(`/api/outpass/list?studentId=${encodeURIComponent(targetKey)}`);
      if (res.ok) {
        const json = await res.json();
        if (json.ok && Array.isArray(json.data)) {
          studentPasses = json.data.sort(
            (a, b) => new Date(b.appliedAt || b.createdAt || 0) - new Date(a.appliedAt || a.createdAt || 0)
          );
        }
      }
    } catch (e) {
      console.warn("Could not fetch student pass history from MySQL:", e);
    }
  }

  const overduePass = studentPasses.find((p) => (p.status || "").toLowerCase() === PASS_STATUSES.OVERDUE);
  const outPass = studentPasses.find((p) => (p.status || "").toLowerCase() === PASS_STATUSES.OUT);
  let campusStatus = "in_campus";
  if (overduePass) campusStatus = "overdue";
  else if (outPass) campusStatus = "out";

  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth();
  const ninetyDaysAgo = new Date(now.getTime() - 90 * 86400000);

  const homePasses = studentPasses.filter((p) => (p.type || "").toLowerCase().includes("home"));
  const homePassApplicationsThisMonth = homePasses.filter((p) => {
    if ((p.status || "").toLowerCase() === "cancelled") return false;
    const passDate = new Date(p.appliedAt || p.createdAt || p.departureTime || 0);
    return passDate.getFullYear() === currentYear && passDate.getMonth() === currentMonth;
  }).length;
  const currentlyOutsideHomePass = homePasses.filter((p) =>
    ["out", "overdue"].includes((p.status || "").toLowerCase())
  ).length;

  const lateReturnsCount = studentPasses.filter((p) => {
    const passDate = new Date(p.actualReturnTime || p.appliedAt || p.createdAt || 0);
    return passDate >= ninetyDaysAgo && (Boolean(p.isLate) || (p.status || "").toLowerCase() === PASS_STATUSES.OVERDUE);
  }).length;

  return successResponse({
    ...student,
    campusStatus,
    activePass: overduePass || outPass || null,
    passes: studentPasses,
    homePassApplicationsThisMonth,
    homePassesUsedThisMonth: homePassApplicationsThisMonth,
    currentlyOutsideHomePass,
    lateReturnsCount,
  });
}

/**
 * Get room allocation list with optional floor filter
 */
export async function getRooms({ floor = "all" } = {}) {
  await simulateLatency(100, 200);
  const rooms = getPersistentMock(STORAGE_KEYS.ROOMS, MOCK_ROOMS);
  const filtered = floor === "all" ? rooms : rooms.filter((r) => r.floor === floor);
  return successResponse(filtered);
}

export const studentService = {
  listStudents,
  listForDepartment,
  getStudentById,
  getByIdScoped,
  checkRegNoAvailable,
  checkRoomAvailability,
  getProfileCompleteness,
  registerStudent,
  allocateRoom,
  setHostelVerification,
  createStudent,
  updateStudent,
  updateStudentProfile,
  getStudentStats,
  getRooms,
};

export default studentService;
