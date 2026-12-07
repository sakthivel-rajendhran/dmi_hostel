"use client";

import React from "react";

export function PortalSkeleton() {
  return (
    <div className="space-y-6 animate-pulse" aria-busy="true" aria-label="Loading page">
      {/* Header skeleton */}
      <div className="space-y-2">
        <div className="h-7 w-48 rounded-xl bg-slate-200 dark:bg-slate-800" />
        <div className="h-4 w-72 max-w-full rounded-lg bg-slate-100 dark:bg-slate-800/70" />
      </div>

      {/* Summary cards skeleton */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="h-24 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
          >
            <div className="h-3 w-20 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="h-6 w-14 rounded-lg bg-slate-200 dark:bg-slate-800" />
          </div>
        ))}
      </div>

      {/* Main table/content card skeleton */}
      <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap gap-3">
          <div className="h-10 w-64 max-w-full rounded-xl bg-slate-100 dark:bg-slate-800" />
          <div className="h-10 w-36 rounded-xl bg-slate-100 dark:bg-slate-800" />
        </div>
        <div className="space-y-3 pt-2">
          {[1, 2, 3, 4, 5].map((r) => (
            <div
              key={r}
              className="h-12 w-full rounded-xl bg-slate-100/80 dark:bg-slate-800/60"
            />
          ))}
        </div>
      </div>
    </div>
  );
}

export default PortalSkeleton;
