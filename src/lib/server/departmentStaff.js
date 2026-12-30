import { NextResponse } from "next/server";
import { query } from "@/lib/db/mysql.js";
import { verifyServerSession } from "@/lib/auth/session.js";
import { normalizeDepartment } from "@/lib/services/reviewerAssignmentService.js";

export async function ensureDepartmentStaffSchema() {
  if (globalThis.__dmiDeptStaffEnsured) return;
  if (!globalThis.__dmiDeptStaffPromise) {
    globalThis.__dmiDeptStaffPromise = query(`
      CREATE TABLE IF NOT EXISTS department_staff_members (
        id VARCHAR(64) NOT NULL PRIMARY KEY,
        department VARCHAR(32) NOT NULL,
        staff_name VARCHAR(120) NOT NULL,
        normalized_name VARCHAR(120) NOT NULL,
        is_active TINYINT(1) NOT NULL DEFAULT 1,
        created_by_user_id VARCHAR(64) NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        removed_at DATETIME NULL DEFAULT NULL,
        UNIQUE KEY uk_dsm_dept_norm (department, normalized_name),
        INDEX idx_dsm_dept_active (department, is_active, staff_name)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
      .then(() => {
        globalThis.__dmiDeptStaffEnsured = true;
      })
      .catch((err) => {
        globalThis.__dmiDeptStaffPromise = null;
        throw err;
      });
  }
  return globalThis.__dmiDeptStaffPromise;
}

export function normalizeStaffName(raw) {
  return String(raw || "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

export function cleanStaffDisplayName(raw) {
  return String(raw || "")
    .trim()
    .replace(/\s+/g, " ");
}

/**
 * Authenticate Staff account and resolve its authoritative department strictly on the server.
 */
export async function resolveAuthenticatedStaffDepartment(request) {
  const verification = await verifyServerSession(request);
  if (!verification.ok) {
    return {
      error: NextResponse.json(
        { ok: false, code: verification.code || "UNAUTHENTICATED", message: verification.message || "Authentication required." },
        { status: verification.status || 401 }
      ),
    };
  }

  const session = verification.session;
  const role = String(session.role || "").toLowerCase();
  if (role !== "staff") {
    return {
      error: NextResponse.json(
        { ok: false, code: "FORBIDDEN", message: "Forbidden: Staff authorization required." },
        { status: 403 }
      ),
    };
  }

  const userId = String(session.id || "").trim();
  const rows = await query(
    `SELECT u.id, u.name, sp.department AS staff_department
     FROM users u
     LEFT JOIN staff_profiles sp ON sp.user_id = u.id
     WHERE u.id = ? AND LOWER(u.role) = 'staff'
     LIMIT 1`,
    [userId]
  );

  if (!rows || rows.length === 0) {
    return {
      error: NextResponse.json(
        { ok: false, code: "FORBIDDEN", message: "Staff account not found." },
        { status: 403 }
      ),
    };
  }

  let rawDept = rows[0].staff_department || session.department || "";
  if (!rawDept && userId.toUpperCase() === "FY_STAFF") {
    rawDept = "FY";
  } else if (!rawDept && userId.toUpperCase().endsWith("_STAFF")) {
    rawDept = userId.toUpperCase().replace(/_STAFF$/, "");
  }

  const department =
    String(rawDept).trim().toUpperCase() === "FY"
      ? "FY"
      : normalizeDepartment(rawDept || "CSE");

  return {
    userId,
    userName: rows[0].name || session.name || "Staff",
    department,
  };
}
