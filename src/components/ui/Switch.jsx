"use client";

import React from "react";
import { cn } from "@/lib/utils/cn.js";

export function Switch({
  checked = false,
  onChange,
  label,
  description,
  disabled = false,
  className = "",
  ...rest
}) {
  const handleToggle = () => {
    if (disabled) return;
    onChange?.(!checked);
  };

  return (
    <div
      className={cn(
        "inline-flex shrink-0 items-center gap-3 select-none",
        disabled && "opacity-60 cursor-not-allowed",
        className
      )}
    >
      <button
        type="button"
        role="switch"
        aria-checked={Boolean(checked)}
        disabled={disabled}
        onClick={handleToggle}
        className={cn(
          "relative inline-flex h-[28px] w-[48px] min-h-[28px] min-w-[48px] max-h-[28px] shrink-0 items-center rounded-full p-[3px] transition-colors duration-200 ease-in-out cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3446a5] focus-visible:ring-offset-2 disabled:cursor-not-allowed",
          checked
            ? "bg-[#3446a5] hover:bg-[#2c3c91]"
            : "bg-slate-300 hover:bg-slate-400/80 dark:bg-slate-700 dark:hover:bg-slate-600"
        )}
        {...rest}
      >
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none inline-block h-[22px] w-[22px] rounded-full bg-white shadow-md transition-transform duration-200 ease-in-out",
            checked ? "translate-x-[20px]" : "translate-x-0"
          )}
        />
      </button>

      {(label || description) && (
        <div className="flex flex-col">
          {label && (
            <span className="text-sm font-semibold text-[#111936] dark:text-white">
              {label}
            </span>
          )}
          {description && (
            <span className="text-xs text-text-muted dark:text-slate-400">
              {description}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export default Switch;
