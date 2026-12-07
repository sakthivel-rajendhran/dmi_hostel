"use client";

import React, { useMemo } from "react";
import { parseTime24hTo12h, format12hPartsTo24h } from "@/lib/utils/format.js";
import { cn } from "@/lib/utils/cn.js";

const HOURS_12 = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0"));
const MINUTES_60 = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, "0"));

/**
 * Controlled 12-hour time selector (hh : mm AM/PM) that stores and emits
 * standard 24-hour "HH:mm" values so existing schemas, drafts, and APIs stay unchanged.
 */
export function TimeInput12h({
  value = "12:00",
  onChange,
  onBlur,
  name,
  id,
  disabled = false,
  className,
  ariaLabelPrefix = "Time",
}) {
  const { hour, minute, period } = useMemo(() => parseTime24hTo12h(value), [value]);

  const handleChange = (nextHour, nextMinute, nextPeriod) => {
    if (!onChange) return;
    onChange(format12hPartsTo24h(nextHour, nextMinute, nextPeriod));
  };

  const selectClass =
    "bg-transparent text-xs font-semibold text-slate-900 dark:text-white focus:outline-none cursor-pointer disabled:cursor-not-allowed py-0.5 rounded hover:bg-slate-200/60 dark:hover:bg-slate-700/60 transition-colors dark:[color-scheme:dark]";

  return (
    <div
      id={id}
      data-name={name}
      className={cn(
        "w-full flex items-center justify-between gap-1 px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-900 dark:text-white focus-within:ring-2 focus-within:ring-primary transition",
        disabled && "opacity-60 pointer-events-none",
        className
      )}
    >
      <div className="flex items-center gap-0.5 min-w-0">
        <select
          aria-label={`${ariaLabelPrefix} hour`}
          value={hour}
          disabled={disabled}
          onBlur={onBlur}
          onChange={(e) => handleChange(e.target.value, minute, period)}
          className={selectClass}
        >
          {HOURS_12.map((h) => (
            <option key={h} value={h} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white">
              {h}
            </option>
          ))}
        </select>

        <span className="text-slate-400 font-bold select-none">:</span>

        <select
          aria-label={`${ariaLabelPrefix} minute`}
          value={minute}
          disabled={disabled}
          onBlur={onBlur}
          onChange={(e) => handleChange(hour, e.target.value, period)}
          className={selectClass}
        >
          {MINUTES_60.map((m) => (
            <option key={m} value={m} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white">
              {m}
            </option>
          ))}
        </select>
      </div>

      <select
        aria-label={`${ariaLabelPrefix} AM or PM`}
        value={period}
        disabled={disabled}
        onBlur={onBlur}
        onChange={(e) => handleChange(hour, minute, e.target.value)}
        className={cn(
          selectClass,
          "px-1.5 font-bold text-primary dark:text-indigo-400 bg-primary/10 dark:bg-indigo-950/60 hover:bg-primary/15 dark:hover:bg-indigo-950/80"
        )}
      >
        <option value="AM" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white">
          AM
        </option>
        <option value="PM" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white">
          PM
        </option>
      </select>
    </div>
  );
}

export default TimeInput12h;
