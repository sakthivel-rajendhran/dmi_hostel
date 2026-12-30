/**
 * Date, time and pass ID formatting utilities
 */

import { format, formatDistanceToNow, parseISO, isValid } from "date-fns";

/**
 * Formats a pass ID or sequence into a human-friendly format
 * e.g. "DMI-PASS-2026-0042"
 * @param {string|number} passId
 * @returns {string}
 */
export function formatPassId(passId) {
  if (!passId) return "DMI-PASS-000";
  const str = String(passId);
  if (str.startsWith("DMI-")) return str;
  return `DMI-PASS-${str.padStart(4, "0")}`;
}

/**
 * Standard date & time formatter
 * @param {string|Date} date
 * @param {string} [formatStr="dd MMM yyyy, hh:mm a"]
 * @returns {string}
 */
export function formatDateTime(date, formatStr = "dd MMM yyyy, hh:mm a") {
  if (!date) return "—";
  try {
    const d = typeof date === "string" ? parseISO(date) : date;
    if (!isValid(d)) return "—";
    return format(d, formatStr);
  } catch (e) {
    return "—";
  }
}

/**
 * Formats a timestamp consistently in Asia/Kolkata (IST) regardless of browser timezone.
 */
export function formatIstDateTime(date) {
  if (!date) return "—";
  try {
    const d = typeof date === "string" ? new Date(date) : date;
    if (!(d instanceof Date) || Number.isNaN(d.getTime())) return "—";
    return new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }).format(d);
  } catch {
    return "—";
  }
}

/**
 * Formats overdue elapsed duration strictly from expectedReturnTime and current timestamp.
 * Examples: "Overdue by 1 min", "Overdue by 59 min", "Overdue by 1 hr", "Overdue by 1 hr 5 min", "Overdue by 2 hrs"
 */
export function formatOverdueDuration(expectedReturnTime, nowMs = Date.now()) {
  if (!expectedReturnTime) return "";
  const expMs = new Date(expectedReturnTime).getTime();
  if (!Number.isFinite(expMs) || nowMs <= expMs) return "";

  const totalMinutes = Math.max(1, Math.floor((nowMs - expMs) / 60000));
  if (totalMinutes < 60) {
    return `Overdue by ${totalMinutes} min`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  const hrUnit = hours === 1 ? "hr" : "hrs";
  if (mins === 0) {
    return `Overdue by ${hours} ${hrUnit}`;
  }
  return `Overdue by ${hours} ${hrUnit} ${mins} min`;
}

/**
 * Standard date-only formatter (e.g. "19 Nov 2026")
 * @param {string|Date} date
 * @param {string} [formatStr="dd MMM yyyy"]
 * @returns {string}
 */
export function formatDate(date, formatStr = "dd MMM yyyy") {
  return formatDateTime(date, formatStr);
}

/**
 * Parses a 24-hour "HH:mm" (or "HH:mm:ss") string into 12-hour parts.
 * @param {string} timeStr
 * @returns {{ hour: string, minute: string, period: "AM" | "PM" }}
 */
export function parseTime24hTo12h(timeStr) {
  const match = typeof timeStr === "string" ? timeStr.trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/) : null;
  if (!match) {
    return { hour: "12", minute: "00", period: "PM" };
  }
  const h24 = Number(match[1]);
  const m = Number(match[2]);
  if (Number.isNaN(h24) || Number.isNaN(m) || h24 < 0 || h24 > 23 || m < 0 || m > 59) {
    return { hour: "12", minute: "00", period: "PM" };
  }
  const period = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return {
    hour: String(h12).padStart(2, "0"),
    minute: String(m).padStart(2, "0"),
    period,
  };
}

/**
 * Converts 12-hour parts into a 24-hour "HH:mm" string.
 * @param {string|number} hour12
 * @param {string|number} minute
 * @param {"AM"|"PM"} period
 * @returns {string}
 */
export function format12hPartsTo24h(hour12, minute, period) {
  let h = Number(hour12);
  let m = Number(minute);
  if (Number.isNaN(h) || h < 1 || h > 12) h = 12;
  if (Number.isNaN(m) || m < 0 || m > 59) m = 0;

  let h24 = h % 12;
  if (String(period).toUpperCase() === "PM") {
    h24 += 12;
  }
  return `${String(h24).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/**
 * Formats a 24-hour "HH:mm" time string into 12-hour "hh:mm AM/PM" format.
 * @param {string} timeStr
 * @returns {string}
 */
export function formatTime12h(timeStr) {
  const match = typeof timeStr === "string" ? timeStr.trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/) : null;
  if (!match) return "—";
  const h24 = Number(match[1]);
  const m = Number(match[2]);
  if (Number.isNaN(h24) || Number.isNaN(m) || h24 < 0 || h24 > 23 || m < 0 || m > 59) {
    return "—";
  }
  const { hour, minute, period } = parseTime24hTo12h(timeStr);
  return `${hour}:${minute} ${period}`;
}

/**
 * Relative time ago formatter (e.g. "5 minutes ago", "2 hours ago")
 * @param {string|Date} date
 * @returns {string}
 */
export function timeAgo(date) {
  if (!date) return "—";
  try {
    const d = typeof date === "string" ? parseISO(date) : date;
    if (!isValid(d)) return "—";
    return formatDistanceToNow(d, { addSuffix: true });
  } catch (e) {
    return "—";
  }
}
