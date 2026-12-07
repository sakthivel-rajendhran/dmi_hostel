/**
 * Student ID generator & parser utility
 * Format: DEPARTMENT CODE + 2-DIGIT ACADEMIC YEAR (01..04) + GLOBAL SEQUENCE NUMBER (min 2 digits, unlimited growth)
 * Examples: CSE0401, CSE0402, MECH0303, IT0404, CSE0305, MECH0406, CSE04100
 * Also supports parsing legacy formats (CSE01, CSE0001, CSE-4-001).
 */

const GLOBAL_SEQUENCE_DEPT = "__GLOBAL__";
const GLOBAL_SEQUENCE_YEAR = 0;

/**
 * Standardize department code
 * @param {string} dept
 * @returns {string}
 */
export function normalizeDepartment(dept = "") {
  if (!dept || typeof dept !== "string") return "CSE";
  const upper = dept.trim().toUpperCase();
  if (upper === "AIDS" || upper === "AI-DS" || upper === "AI & DS") return "AI&DS";
  if (upper === "AIML" || upper === "AI-ML" || upper === "AI & ML") return "AI&ML";
  return upper;
}

/**
 * Format department, current academic year, and global sequence number into standard Student ID.
 * Sequence is zero-padded to at least 2 digits and grows beyond 99 without truncation.
 * @param {string} dept - e.g. "CSE", "IT", "MECH"
 * @param {number|string} year - Academic year (1..4 -> "01".."04")
 * @param {number|string} seq - Global sequence number, e.g. 1 -> "01", 100 -> "100"
 * @returns {string} e.g. "CSE0401", "MECH0303", "CSE04100"
 */
export function formatStudentId(dept, year, seq) {
  const normDept = normalizeDepartment(dept);
  const numYear = Math.min(4, Math.max(1, parseInt(year, 10) || 1));
  const parsedSeq = parseInt(seq, 10);
  const numSeq = Number.isNaN(parsedSeq) || parsedSeq < 0 ? 0 : parsedSeq;
  const yearStr = String(numYear).padStart(2, "0");
  const seqStr = String(numSeq).padStart(2, "0");
  return `${normDept}${yearStr}${seqStr}`;
}

/**
 * Extract numeric sequence from any existing student ID (standard or legacy).
 * @param {string} id
 * @returns {number}
 */
function extractSequenceNumber(id) {
  if (!id || typeof id !== "string") return -1;
  const clean = id.trim().toUpperCase();

  // Legacy dash format: CSE-4-001 -> 1
  const dashMatch = clean.match(/^[A-Z&]+-[1-4]-(\d+)$/);
  if (dashMatch) {
    const n = parseInt(dashMatch[1], 10);
    return Number.isNaN(n) ? -1 : n;
  }

  // Standard format: DEPT + 2-digit Year (01..04) + 2+ digit Seq (e.g. CSE0400 -> 0, CSE04100 -> 100)
  const yearSeqMatch = clean.match(/^[A-Z&]+(0[1-4])(\d{2,})$/);
  if (yearSeqMatch) {
    const n = parseInt(yearSeqMatch[2], 10);
    return Number.isNaN(n) ? -1 : n;
  }

  // Older no-year global format: CSE00 -> 0, CSE01 -> 1
  const globalMatch = clean.match(/^[A-Z&]+(\d+)$/);
  if (globalMatch) {
    const n = parseInt(globalMatch[1], 10);
    return Number.isNaN(n) ? -1 : n;
  }

  return -1;
}

/**
 * Generate next globally sequential non-colliding student ID (in-memory candidate)
 * @param {object} params
 * @param {string} params.dept - Department code (e.g. "CSE", "IT")
 * @param {number|string} [params.year=1] - Academic year (1..4)
 * @param {string[]} [params.existingIds=[]] - Array of existing student IDs across all departments
 * @returns {string} e.g. "CSE0401"
 */
export function generateStudentId({ dept = "CSE", year = 1, existingIds = [] }) {
  const normDept = normalizeDepartment(dept);
  const numYear = Math.min(4, Math.max(1, parseInt(year, 10) || 1));

  const existingSet = new Set();
  let maxSeq = -1;

  for (const rawId of existingIds) {
    if (typeof rawId !== "string") continue;
    const clean = rawId.toUpperCase().trim();
    if (!clean) continue;
    existingSet.add(clean);
    const seqNum = extractSequenceNumber(clean);
    if (seqNum > maxSeq) maxSeq = seqNum;
  }

  let seq = maxSeq + 1;
  while (true) {
    const candidate = formatStudentId(normDept, numYear, seq);
    if (!existingSet.has(candidate.toUpperCase())) {
      return candidate;
    }
    seq++;
  }
}

/**
 * Transaction-safe global sequence allocation directly within MySQL transaction connection.
 * Uses a single global sentinel row ('__GLOBAL__', 0) in student_id_sequences with row-level locking
 * (SELECT ... FOR UPDATE) so simultaneous registrations across any departments/years never collide.
 *
 * @param {object} conn - MySQL connection from transaction pool
 * @param {object} params
 * @param {string} params.dept - Department code (e.g. "CSE", "IT", "ECE", "MECH")
 * @param {number|string} [params.year=1] - Academic year (1..4)
 * @returns {Promise<string>} e.g. "CSE0401", "MECH0303"
 */
export async function allocateNextStudentId(conn, { dept = "CSE", year = 1 }) {
  const normDept = normalizeDepartment(dept);
  const numYear = Math.min(4, Math.max(1, parseInt(year, 10) || 1));

  // 1. Ensure the single global sequence row exists (starts at -1 so first ID is 00)
  await conn.execute(
    `INSERT INTO student_id_sequences (department, academic_year, last_sequence)
     VALUES (?, ?, -1)
     ON DUPLICATE KEY UPDATE department = department`,
    [GLOBAL_SEQUENCE_DEPT, GLOBAL_SEQUENCE_YEAR]
  );

  // 2. Lock and retrieve current global last_sequence using FOR UPDATE
  const [seqRows] = await conn.execute(
    `SELECT last_sequence 
     FROM student_id_sequences 
     WHERE department = ? AND academic_year = ? 
     FOR UPDATE`,
    [GLOBAL_SEQUENCE_DEPT, GLOBAL_SEQUENCE_YEAR]
  );

  const currentSeq =
    seqRows && seqRows.length > 0 && seqRows[0].last_sequence !== null
      ? Number(seqRows[0].last_sequence)
      : -1;

  // 3. Collect all existing student IDs across ALL departments to prevent collision with pre-existing data
  const [existingStudentRows] = await conn.execute(
    `SELECT id, student_id FROM students`
  );
  const [existingUserRows] = await conn.execute(
    `SELECT id FROM users WHERE role = 'student'`
  );

  const existingIds = new Set();
  let maxExistingSeq = -1;

  for (const row of existingStudentRows || []) {
    for (const val of [row.student_id, row.id]) {
      if (typeof val !== "string" || !val.trim()) continue;
      const upper = val.trim().toUpperCase();
      existingIds.add(upper);
      const seqNum = extractSequenceNumber(upper);
      if (seqNum > maxExistingSeq) maxExistingSeq = seqNum;
    }
  }

  for (const row of existingUserRows || []) {
    if (typeof row.id !== "string" || !row.id.trim()) continue;
    const upper = row.id.trim().toUpperCase();
    existingIds.add(upper);
    const seqNum = extractSequenceNumber(upper);
    if (seqNum > maxExistingSeq) maxExistingSeq = seqNum;
  }

  let nextSeq = Math.max(currentSeq, maxExistingSeq) + 1;
  let candidateId = formatStudentId(normDept, numYear, nextSeq);

  while (existingIds.has(candidateId.toUpperCase())) {
    nextSeq++;
    candidateId = formatStudentId(normDept, numYear, nextSeq);
  }

  // 4. Update global sequence row with the newly allocated sequence
  await conn.execute(
    `UPDATE student_id_sequences 
     SET last_sequence = ?, updated_at = NOW() 
     WHERE department = ? AND academic_year = ?`,
    [nextSeq, GLOBAL_SEQUENCE_DEPT, GLOBAL_SEQUENCE_YEAR]
  );

  return candidateId;
}

/**
 * Parse a student ID into its structural components (supports new and legacy formats)
 * Examples:
 *   CSE0401   -> { dept: "CSE", year: 4, seq: 1, isValid: true }
 *   AI&DS0401 -> { dept: "AI&DS", year: 4, seq: 1, isValid: true }
 *   CSE-4-001 -> { dept: "CSE", year: 4, seq: 1, isValid: true }
 * @param {string} id
 * @returns {{ dept: string|null, year: number|null, seq: number|null, isValid: boolean }}
 */
export function parseStudentId(id) {
  if (!id || typeof id !== "string") {
    return { dept: null, year: null, seq: null, isValid: false };
  }

  const clean = id.trim().toUpperCase();

  // Legacy dash format: DEPT-YEAR-SEQ (e.g. CSE-4-001)
  if (clean.includes("-")) {
    const parts = clean.split("-");
    if (parts.length === 3) {
      const dept = normalizeDepartment(parts[0]);
      const year = parseInt(parts[1], 10);
      const seq = parseInt(parts[2], 10);
      const isValid = Number.isInteger(year) && year >= 1 && year <= 4 && Number.isInteger(seq) && seq >= 0;
      return { dept: isValid ? dept : null, year: isValid ? year : null, seq: isValid ? seq : null, isValid };
    }
  }

  // Standard format: DEPT + 2-digit Year (01..04) + 2+ digit Seq (e.g. CSE0400, MECH0303, CSE04100)
  const yearSeqMatch = clean.match(/^([A-Z&]{2,6})(0[1-4])(\d{2,})$/);
  if (yearSeqMatch) {
    const dept = normalizeDepartment(yearSeqMatch[1]);
    const year = parseInt(yearSeqMatch[2], 10);
    const seq = parseInt(yearSeqMatch[3], 10);
    const isValid = Boolean(dept) && Number.isInteger(year) && year >= 1 && year <= 4 && Number.isInteger(seq) && seq >= 0;
    return {
      dept: isValid ? dept : null,
      year: isValid ? year : null,
      seq: isValid ? seq : null,
      isValid,
    };
  }

  // Older no-year format: DEPT + 2+ digit Seq (e.g. CSE00, CSE01, CSE0001)
  const globalMatch = clean.match(/^([A-Z&]{2,6})(\d{2,})$/);
  if (globalMatch) {
    const dept = normalizeDepartment(globalMatch[1]);
    const seq = parseInt(globalMatch[2], 10);
    const isValid = Boolean(dept) && Number.isInteger(seq) && seq >= 0;
    return {
      dept: isValid ? dept : null,
      year: null,
      seq: isValid ? seq : null,
      isValid,
    };
  }

  return { dept: null, year: null, seq: null, isValid: false };
}
