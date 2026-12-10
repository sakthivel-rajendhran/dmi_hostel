"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { DEVELOPERS } from "@/config/developers.js";
import { cn } from "@/lib/utils/cn.js";

const FOOTER_VISIBLE_ROUTES = new Set([
  "/warden/settings",
  "/student/settings",
  "/student/profile",
  "/staff/settings",
  "/hod/settings",
  "/correspondent/settings",
]);

/**
 * Shared compact portal footer rendered on portal Settings routes and Student Profile.
 */
export function PortalFooter({ className = "" }) {
  const pathname = usePathname();
  const normalizedPath = String(pathname || "").replace(/\/+$/, "");

  if (!FOOTER_VISIBLE_ROUTES.has(normalizedPath)) {
    return null;
  }

  return (
    <footer
      className={cn(
        "mt-6 pt-5 pb-2 border-t border-slate-200/80 dark:border-slate-800/80 text-center print:hidden",
        className
      )}
    >
      <div className="max-w-xl mx-auto flex flex-col items-center gap-1.5 px-2">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
          Developed by
        </p>

        <p className="text-xs sm:text-sm font-bold tracking-wide text-slate-800 dark:text-slate-100">
          {DEVELOPERS.map((dev) => dev.name).join(" · ")}
        </p>

        <Link
          href="/developer-credentials"
          data-testid="footer-developer-credentials-link"
          className="inline-flex items-center gap-1.5 mt-1 px-3.5 py-1.5 rounded-full text-xs font-semibold text-primary dark:text-indigo-400 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs hover:border-primary/40 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <span>Developer Credentials</span>
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </Link>

        <p className="mt-1.5 text-[11px] font-bold tracking-wider uppercase text-slate-500 dark:text-slate-400">
          DMI HOSTEL MANAGEMENT SYSTEM
        </p>
      </div>
    </footer>
  );
}

export default PortalFooter;
