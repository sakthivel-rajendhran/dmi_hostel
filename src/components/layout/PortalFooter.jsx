"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils/cn.js";

const DEVELOPERS = [
  {
    id: "sakthivel",
    name: "SAKTHIVEL R",
    designation: "Frontend and Backend Developer",
    initials: "SR",
    imageSrc: "/images/developers/sakthivel-r.jpg",
    accentClass: "from-indigo-600 to-blue-600",
  },
  {
    id: "anbumani",
    name: "ANBUMANI S",
    designation: "Frontend and Backend Developer",
    initials: "AS",
    imageSrc: "/images/developers/anbumani-s.jpg",
    accentClass: "from-blue-600 to-violet-600",
  },
];

function DeveloperAvatar({ developer }) {
  const [imgFailed, setImgFailed] = useState(false);
  const showImage = Boolean(developer.imageSrc) && !imgFailed;

  if (showImage) {
    return (
      <div className="relative w-11 h-11 rounded-full overflow-hidden border border-slate-200 dark:border-slate-700 shrink-0 shadow-xs ring-2 ring-white dark:ring-slate-900">
        <Image
          src={developer.imageSrc}
          alt={developer.name}
          fill
          sizes="44px"
          onError={() => setImgFailed(true)}
          className="object-cover object-top"
        />
      </div>
    );
  }

  return (
    <div
      className={cn(
        "w-11 h-11 rounded-full bg-gradient-to-br text-white font-bold text-xs flex items-center justify-center shrink-0 shadow-xs ring-2 ring-white dark:ring-slate-900",
        developer.accentClass
      )}
      aria-hidden="true"
    >
      {developer.initials}
    </div>
  );
}

const SETTINGS_ROUTES = new Set([
  "/warden/settings",
  "/student/settings",
  "/staff/settings",
  "/hod/settings",
  "/correspondent/settings",
]);

/**
 * Shared compact portal footer rendered exclusively on portal Settings routes.
 */
export function PortalFooter({ className = "" }) {
  const pathname = usePathname();
  const [isOpen, setIsOpen] = useState(false);
  const [prevPathname, setPrevPathname] = useState(pathname);
  const containerRef = useRef(null);

  const normalizedPath = String(pathname || "").replace(/\/+$/, "");
  const isSettingsRoute = SETTINGS_ROUTES.has(normalizedPath);

  if (prevPathname !== pathname) {
    setPrevPathname(pathname);
    if (isOpen) {
      setIsOpen(false);
    }
  }

  const closeCard = useCallback(() => {
    setIsOpen(false);
  }, []);

  useEffect(() => {
    if (!isOpen || typeof document === "undefined") return;

    const handleOutside = (e) => {
      if (containerRef.current && e.target instanceof Node && !containerRef.current.contains(e.target)) {
        closeCard();
      }
    };

    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        closeCard();
      }
    };

    document.addEventListener("mousedown", handleOutside, true);
    document.addEventListener("touchstart", handleOutside, { capture: true, passive: true });
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("mousedown", handleOutside, true);
      document.removeEventListener("touchstart", handleOutside, true);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, closeCard]);

  if (!isSettingsRoute) {
    return null;
  }

  return (
    <footer
      className={cn(
        "mt-6 pt-4 pb-1 border-t border-slate-200/80 dark:border-slate-800/80 text-center print:hidden",
        className
      )}
    >
      <div ref={containerRef} className="w-full max-w-sm mx-auto flex flex-col items-center">
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          aria-expanded={isOpen}
          aria-controls="portal-developer-credits-card"
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold text-slate-600 dark:text-slate-300 bg-white/90 dark:bg-slate-900/90 border border-slate-200/90 dark:border-slate-800 shadow-xs hover:border-primary/40 hover:text-primary dark:hover:text-indigo-400 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <span>Developed by</span>
          <ChevronDown
            className={cn(
              "w-3.5 h-3.5 transition-transform duration-200",
              isOpen && "rotate-180 text-primary"
            )}
          />
        </button>

        {isOpen && (
          <div
            id="portal-developer-credits-card"
            role="region"
            aria-label="Developer Credits"
            className="mt-2.5 w-full rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-lg p-2.5 space-y-2 text-left animate-scale-in"
          >
            {DEVELOPERS.map((dev) => (
              <div
                key={dev.id}
                className="flex items-center gap-3 p-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
              >
                <DeveloperAvatar developer={dev} />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-extrabold tracking-wide text-slate-900 dark:text-white truncate">
                    {dev.name}
                  </p>
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {dev.designation}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <p className="mt-2.5 text-[11px] font-bold tracking-wider uppercase text-slate-500 dark:text-slate-400 text-center">
        DMI HOSTEL MANAGEMENT SYSTEM
      </p>
    </footer>
  );
}

export default PortalFooter;
