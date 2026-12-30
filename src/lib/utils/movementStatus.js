/**
 * Authoritative Outpass Movement Status Utility
 *
 * Source of truth: MySQL database fields (status, actual_exit_time, actual_return_time)
 *
 * WORKFLOW STATES:
 * - NOT_EXITED: Outpass approved/issued, no actual exit recorded yet. Button: "Scan to OUT"
 * - OUTSIDE_CAMPUS: Actual exit timestamp recorded or status OUT/OVERDUE, no return recorded. Button: "Scan at Gate to RE-ENTER"
 * - RETURNED: Actual return timestamp recorded or status RETURNED. Display: "PASS COMPLETED"
 */

export const MOVEMENT_STATES = {
  NOT_EXITED: "NOT_EXITED",
  OUTSIDE_CAMPUS: "OUTSIDE_CAMPUS",
  RETURNED: "RETURNED",
  EXPIRED: "EXPIRED",
  PENDING: "PENDING",
  REJECTED: "REJECTED",
  CANCELLED: "CANCELLED",
  UNKNOWN: "UNKNOWN",
};

/**
 * Determine the exact movement state of an outpass record.
 * @param {object} pass
 * @returns {string} One of MOVEMENT_STATES
 */
export function getMovementStatus(pass) {
  if (!pass) return MOVEMENT_STATES.UNKNOWN;

  const rawStatus = (pass.status || pass.overallStatus || pass.rawStatus || "").toLowerCase();
  const hasExit = Boolean(pass.actualExitTime || pass.actual_exit_time);
  const hasReturn = Boolean(pass.actualReturnTime || pass.actual_return_time || pass.actualEntryTime || pass.actual_entry_time);

  // STATE 3: RETURNED (or RETURNED_LATE)
  if (rawStatus === "returned" || rawStatus === "returned_late" || hasReturn) {
    return MOVEMENT_STATES.RETURNED;
  }

  // STATE 2: OUTSIDE CAMPUS
  if (rawStatus === "out" || rawStatus === "overdue" || (hasExit && !hasReturn)) {
    return MOVEMENT_STATES.OUTSIDE_CAMPUS;
  }

  // EXPIRED UNUSED PASS
  if (rawStatus === "expired") {
    return MOVEMENT_STATES.EXPIRED;
  }

  // STATE 1: APPROVED, NOT YET EXITED (check Home vs Local expiry boundary)
  if (["approved", "gate_pass_issued"].includes(rawStatus)) {
    const isHome =
      String(pass.type || pass.outpass_type || "").toLowerCase().includes("home") ||
      String(pass.workflowType || pass.workflow_type || "").toUpperCase() === "HOME";

    if (isHome) {
      if (typeof pass.secondsToReturn === "number") {
        if (pass.secondsToReturn <= 0) return MOVEMENT_STATES.EXPIRED;
      } else {
        const retTime = pass.expectedReturnTime || pass.expected_return_time || pass.toTime;
        if (retTime && new Date(retTime).getTime() <= Date.now()) {
          return MOVEMENT_STATES.EXPIRED;
        }
      }
      return MOVEMENT_STATES.NOT_EXITED;
    }

    // Local Outpass: valid only on its approved Asia/Kolkata calendar date until expected_return_time
    const nowMs = typeof pass.serverNowMs === "number" ? pass.serverNowMs : Date.now();
    if (typeof pass.secondsToReturn === "number") {
      if (pass.secondsToReturn <= 0) return MOVEMENT_STATES.EXPIRED;
    } else {
      const retTime = pass.expectedReturnTime || pass.expected_return_time || pass.toTime;
      if (retTime && new Date(retTime).getTime() <= nowMs) {
        return MOVEMENT_STATES.EXPIRED;
      }
    }

    const depMs =
      typeof pass.secondsToExit === "number"
        ? nowMs + pass.secondsToExit * 1000
        : pass.departureTime || pass.departure_time || pass.fromTime
        ? new Date(pass.departureTime || pass.departure_time || pass.fromTime).getTime()
        : null;
    if (depMs !== null && depMs < nowMs) {
      const istFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" });
      if (istFmt.format(new Date(depMs)) !== istFmt.format(new Date(nowMs))) {
        return MOVEMENT_STATES.EXPIRED;
      }
    }
    return MOVEMENT_STATES.NOT_EXITED;
  }

  if (["pending", "recommended", "applied", "pending_staff", "pending_warden"].includes(rawStatus)) {
    return MOVEMENT_STATES.PENDING;
  }

  if (["rejected", "staff_rejected", "warden_rejected"].includes(rawStatus)) {
    return MOVEMENT_STATES.REJECTED;
  }

  if (rawStatus === "cancelled") {
    return MOVEMENT_STATES.CANCELLED;
  }

  return rawStatus ? rawStatus.toUpperCase() : MOVEMENT_STATES.UNKNOWN;
}
