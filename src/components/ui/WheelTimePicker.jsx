"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import { Clock } from "lucide-react";
import { parseTime24hTo12h, format12hPartsTo24h } from "@/lib/utils/format.js";
import { cn } from "@/lib/utils/cn.js";

const ITEM_HEIGHT = 44;
const WHEEL_HEIGHT = 220; // 5 visible items (2 above, 1 center, 2 below)
const SPACER_HEIGHT = (WHEEL_HEIGHT - ITEM_HEIGHT) / 2; // 88px

const HOURS = Array.from({ length: 12 }, (_, i) => String(i + 1)); // "1".."12"
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, "0")); // "00".."59"
const PERIODS = ["AM", "PM"];

/**
 * Single independently scrollable wheel column with touch, mouse-wheel, click, and keyboard support.
 */
function WheelColumn({ items, selectedValue, onSelect, label, displayTransform }) {
  const listRef = useRef(null);
  const scrollEndTimerRef = useRef(null);
  const isProgrammaticRef = useRef(false);

  const selectedIndex = Math.max(
    0,
    items.findIndex((item) => item === selectedValue)
  );

  // Align scroll position when modal opens or value changes programmatically
  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const targetTop = selectedIndex * ITEM_HEIGHT;
    if (Math.abs(el.scrollTop - targetTop) > 1) {
      isProgrammaticRef.current = true;
      el.scrollTop = targetTop;
      const t = setTimeout(() => {
        isProgrammaticRef.current = false;
      }, 80);
      return () => clearTimeout(t);
    }
  }, [selectedIndex]);

  const commitScrollIndex = useCallback(() => {
    const el = listRef.current;
    if (!el) return;
    const idx = Math.max(0, Math.min(items.length - 1, Math.round(el.scrollTop / ITEM_HEIGHT)));
    const nextVal = items[idx];
    if (nextVal !== undefined && nextVal !== selectedValue) {
      onSelect(nextVal);
    }
  }, [items, selectedValue, onSelect]);

  const handleScroll = () => {
    if (isProgrammaticRef.current) return;
    if (scrollEndTimerRef.current) clearTimeout(scrollEndTimerRef.current);
    // Immediate feedback while scrolling + final snap settle
    commitScrollIndex();
    scrollEndTimerRef.current = setTimeout(commitScrollIndex, 90);
  };

  useEffect(() => {
    return () => {
      if (scrollEndTimerRef.current) clearTimeout(scrollEndTimerRef.current);
    };
  }, []);

  const scrollToItem = (idx) => {
    const el = listRef.current;
    if (!el) return;
    const clamped = Math.max(0, Math.min(items.length - 1, idx));
    onSelect(items[clamped]);
    el.scrollTo({ top: clamped * ITEM_HEIGHT, behavior: "smooth" });
  };

  const handleKeyDown = (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      scrollToItem(selectedIndex + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      scrollToItem(selectedIndex - 1);
    } else if (e.key === "Home") {
      e.preventDefault();
      scrollToItem(0);
    } else if (e.key === "End") {
      e.preventDefault();
      scrollToItem(items.length - 1);
    }
  };

  return (
    <div
      ref={listRef}
      role="listbox"
      tabIndex={0}
      aria-label={label}
      onScroll={handleScroll}
      onKeyDown={handleKeyDown}
      style={{ height: `${WHEEL_HEIGHT}px` }}
      className="relative flex-1 overflow-y-auto snap-y snap-mandatory no-scrollbar overscroll-contain focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 rounded-xl touch-pan-y select-none"
    >
      <div style={{ height: `${SPACER_HEIGHT}px` }} aria-hidden="true" />
      {items.map((item, idx) => {
        const isSelected = item === selectedValue;
        const labelText = displayTransform ? displayTransform(item) : item;
        return (
          <button
            key={item}
            type="button"
            role="option"
            aria-selected={isSelected}
            onClick={() => scrollToItem(idx)}
            style={{ height: `${ITEM_HEIGHT}px` }}
            className={cn(
              "w-full snap-center flex items-center justify-center transition-all duration-150 cursor-pointer",
              isSelected
                ? "text-lg font-extrabold text-primary dark:text-indigo-300 scale-105"
                : "text-sm font-medium text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300"
            )}
          >
            {labelText}
          </button>
        );
      })}
      <div style={{ height: `${SPACER_HEIGHT}px` }} aria-hidden="true" />
    </div>
  );
}

/**
 * Reusable mobile-style wheel time picker (Hour 1–12, Minute 00–59, AM/PM)
 * that emits standard 24-hour "HH:mm" values for backend/Zod compatibility.
 */
export function WheelTimePicker({
  value = "12:00",
  onChange,
  onBlur,
  name,
  id,
  disabled = false,
  className,
  ariaLabelPrefix = "Time",
}) {
  const [isOpen, setIsOpen] = useState(false);

  const parsed = parseTime24hTo12h(value);
  const currentHour = String(Number(parsed.hour)); // "1".."12"
  const currentMinute = parsed.minute; // "00".."59"
  const currentPeriod = parsed.period; // "AM"|"PM"

  const [draftHour, setDraftHour] = useState(currentHour);
  const [draftMinute, setDraftMinute] = useState(currentMinute);
  const [draftPeriod, setDraftPeriod] = useState(currentPeriod);

  const openPicker = () => {
    if (disabled) return;
    setDraftHour(currentHour);
    setDraftMinute(currentMinute);
    setDraftPeriod(currentPeriod);
    setIsOpen(true);
  };

  const handleCancel = useCallback(() => {
    setIsOpen(false);
    if (onBlur) onBlur();
  }, [onBlur]);

  const handleDone = useCallback(() => {
    const next24h = format12hPartsTo24h(draftHour, draftMinute, draftPeriod);
    if (onChange) onChange(next24h);
    setIsOpen(false);
    if (onBlur) onBlur();
  }, [draftHour, draftMinute, draftPeriod, onChange, onBlur]);

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e) => {
      if (e.key === "Escape") handleCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [isOpen, handleCancel]);

  const displayFormatted = `${String(Number(parsed.hour)).padStart(2, "0")}:${parsed.minute} ${parsed.period}`;

  return (
    <>
      <button
        type="button"
        id={id}
        data-name={name}
        disabled={disabled}
        onClick={openPicker}
        aria-label={`${ariaLabelPrefix}: ${displayFormatted}. Click to change time`}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        className={cn(
          "w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white hover:border-primary/50 focus:outline-none focus:ring-2 focus:ring-primary transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed",
          className
        )}
      >
        <span className="truncate tabular-nums">{displayFormatted}</span>
        <Clock className="w-3.5 h-3.5 text-primary shrink-0" />
      </button>

      {isOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs animate-fade-in"
            role="dialog"
            aria-modal="true"
            aria-label={`Select ${ariaLabelPrefix}`}
            onClick={handleCancel}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-sm bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-2xl border-t sm:border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom,0px)]"
            >
              {/* Top Action Bar: Cancel | Title | Done */}
              <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={handleCancel}
                  className="px-2 py-1 text-sm font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white transition cursor-pointer"
                >
                  Cancel
                </button>
                <span className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                  {ariaLabelPrefix}
                </span>
                <button
                  type="button"
                  onClick={handleDone}
                  className="px-2.5 py-1 text-sm font-bold text-primary hover:text-primary/80 dark:text-indigo-400 transition cursor-pointer"
                >
                  Done
                </button>
              </div>

              {/* Column Headers */}
              <div className="grid grid-cols-3 px-4 pt-3 pb-1 text-center text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                <span>Hour</span>
                <span>Minute</span>
                <span>Period</span>
              </div>

              {/* 3-Column Scroll Wheel */}
              <div className="relative px-4 pb-5">
                {/* Center Selection Highlight Band */}
                <div
                  style={{ height: `${ITEM_HEIGHT}px`, top: `${SPACER_HEIGHT}px` }}
                  className="pointer-events-none absolute left-4 right-4 rounded-xl bg-blue-50/90 dark:bg-indigo-950/50 border border-blue-200/80 dark:border-indigo-800/60"
                  aria-hidden="true"
                />

                {/* Top & Bottom Soft Fade Masks */}
                <div
                  className="pointer-events-none absolute top-0 left-0 right-0 h-14 bg-gradient-to-b from-white via-white/75 to-transparent dark:from-slate-900 dark:via-slate-900/75 z-10"
                  aria-hidden="true"
                />
                <div
                  className="pointer-events-none absolute bottom-5 left-0 right-0 h-14 bg-gradient-to-t from-white via-white/75 to-transparent dark:from-slate-900 dark:via-slate-900/75 z-10"
                  aria-hidden="true"
                />

                <div className="relative z-0 flex items-center gap-2">
                  <WheelColumn
                    items={HOURS}
                    selectedValue={draftHour}
                    onSelect={setDraftHour}
                    label={`${ariaLabelPrefix} hour`}
                  />
                  <WheelColumn
                    items={MINUTES}
                    selectedValue={draftMinute}
                    onSelect={setDraftMinute}
                    label={`${ariaLabelPrefix} minute`}
                  />
                  <WheelColumn
                    items={PERIODS}
                    selectedValue={draftPeriod}
                    onSelect={setDraftPeriod}
                    label={`${ariaLabelPrefix} AM or PM`}
                  />
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}

export default WheelTimePicker;
