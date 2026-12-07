/**
 * Consistent Profile Completion Calculator for Student Profile
 * Used by Backend APIs, Services, and Frontend Components.
 */

export const PROFILE_COMPLETION_THRESHOLD = 80;
export const SUPPORTED_ACADEMIC_YEARS = [1, 2, 3, 4];

export function parseAcademicYear(value) {
  if (value === undefined || value === null || value === "") return null;
  const raw = String(value).trim();
  if (/^[1-4]$/.test(raw)) return Number(raw);
  const match = raw.match(/^([1-4])(?:st|nd|rd|th)?\s*(?:year|yr)?$/i) || raw.match(/^year\s*([1-4])$/i);
  if (match) return Number(match[1]);
  return null;
}

export function formatAcademicYearLabel(value) {
  const num = parseAcademicYear(value);
  if (num === 1) return "1st Year";
  if (num === 2) return "2nd Year";
  if (num === 3) return "3rd Year";
  if (num === 4) return "4th Year";
  return "";
}

function normalizeIndianPhone(value) {
  if (!value) return "";
  const digits = String(value).replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) {
    return digits.slice(2);
  }
  return digits;
}

export const REQUIRED_PROFILE_FIELDS = [
  { key: "name", label: "Full Name", group: "Student Information" },
  { key: "year", label: "Academic Year", group: "Student Information" },
  { key: "department", label: "Department", group: "Student Information" },
  { key: "phone", label: "Student Mobile Number", group: "Student Information" },
  { key: "studentId", label: "Student ID", group: "Student Information" },
  { key: "regNo", label: "Register Number", group: "Student Information" },
  { key: "room", label: "Hostel Room Number", group: "Student Information" },
  { key: "bloodGroup", label: "Blood Group", group: "Additional Information" },
  { key: "dob", label: "Date of Birth", group: "Additional Information" },
  { key: "gender", label: "Gender", group: "Additional Information" },
  { key: "address", label: "Address", group: "Additional Information" },
  { key: "guardianPhone", label: "Parent / Guardian Mobile Number", group: "Additional Information" },
];

export function calculateProfileCompletion(data = {}) {
  const name = Boolean(data.name && String(data.name).trim().length >= 2);
  const parsedYear = parseAcademicYear(data.year);
  const year = Boolean(parsedYear && SUPPORTED_ACADEMIC_YEARS.includes(parsedYear));
  const department = Boolean((data.department || data.dept) && String(data.department || data.dept).trim().length > 0);
  const studentDigits = normalizeIndianPhone(data.phone);
  const phone = /^[6-9]\d{9}$/.test(studentDigits);
  const studentId = Boolean((data.studentId || data.student_id || data.id) && String(data.studentId || data.student_id || data.id).trim().length > 0);
  const regNo = Boolean((data.regNo || data.reg_no || data.regNumber) && String(data.regNo || data.reg_no || data.regNumber).trim().length > 0);
  const roomVal = data.room || data.roomNo || data.room_number || data.roomNumber;
  const room = Boolean(roomVal && String(roomVal).trim().length > 0);
  const bloodVal = data.bloodGroup || data.blood_group;
  const bloodGroup = Boolean(bloodVal && String(bloodVal).trim().length > 0);
  const dob = Boolean(data.dob && String(data.dob).trim().length > 0);
  const gender = Boolean(data.gender && String(data.gender).trim().length > 0);
  const addressVal = data.address || data.home_address;
  const address = Boolean(addressVal && String(addressVal).trim().length >= 5);
  const guardianDigits = normalizeIndianPhone(data.guardianPhone || data.guardian_phone);
  const guardianPhone = /^[6-9]\d{9}$/.test(guardianDigits) && guardianDigits !== studentDigits;

  const fieldStatus = {
    name,
    year,
    department,
    phone,
    studentId,
    regNo,
    room,
    bloodGroup,
    dob,
    gender,
    address,
    guardianPhone,
  };

  const fields = REQUIRED_PROFILE_FIELDS.map((f) => ({
    ...f,
    complete: Boolean(fieldStatus[f.key]),
  }));

  const filledCount = fields.filter((f) => f.complete).length;
  const totalRequired = REQUIRED_PROFILE_FIELDS.length;
  const percentage = Math.round((filledCount / totalRequired) * 100);
  const missingFields = fields.filter((f) => !f.complete).map((f) => f.label);
  const missingFieldKeys = fields.filter((f) => !f.complete).map((f) => f.key);
  const meets80Threshold = percentage >= PROFILE_COMPLETION_THRESHOLD;

  return {
    fields,
    filledCount,
    totalRequired,
    percentage,
    threshold: PROFILE_COMPLETION_THRESHOLD,
    meets80Threshold,
    is80Percent: meets80Threshold,
    complete: meets80Threshold,
    is100Percent: percentage === 100,
    missingFields,
    missingFieldKeys,
  };
}
