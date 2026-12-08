"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, LogOut } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar.jsx";
import { cn } from "@/lib/utils/cn.js";

const CLOSE_ALL_DROPDOWNS_EVENT = "dmi_close_all_dropdowns";

/**
 * Shared account dropdown used across all portals (Student, Warden, Staff, HOD, Correspondent).
 * Automatically closes on outside tap/click, page scroll or swipe, route navigation,
 * Escape key, item/Sign Out selection, other dropdowns opening, and component unmount.
 */
export function AccountMenuDropdown({
  user,
  displayName,
  subtitle,
  items = [],
  onLogout,
  isOpen: controlledIsOpen,
  onOpenChange,
  hideChevronOnMobile = false,
  showChevron = true,
  avatarClassName = "",
  menuId = "portal-account-menu",
  menuLabel = "Account menu",
}) {
  const pathname = usePathname();
  const [internalOpen, setInternalOpen] = useState(false);
  const containerRef = useRef(null);
  const prevPathnameRef = useRef(pathname);

  const isControlled = controlledIsOpen !== undefined;
  const open = isControlled ? controlledIsOpen : internalOpen;

  const openRef = useRef(open);
  const onOpenChangeRef = useRef(onOpenChange);

  useEffect(() => {
    openRef.current = open;
    onOpenChangeRef.current = onOpenChange;
  }, [open, onOpenChange]);

  const setOpen = useCallback(
    (next) => {
      const resolved = typeof next === "function" ? next(openRef.current) : next;
      if (!isControlled) {
        setInternalOpen(resolved);
      }
      if (onOpenChangeRef.current) {
        onOpenChangeRef.current(resolved);
      }
    },
    [isControlled]
  );

  const closeMenu = useCallback(() => {
    setOpen(false);
  }, [setOpen]);

  // Close when navigating to another route
  useEffect(() => {
    if (prevPathnameRef.current !== pathname) {
      prevPathnameRef.current = pathname;
      if (openRef.current) {
        closeMenu();
      }
    }
  }, [pathname, closeMenu]);

  // Ensure controlled menu closes if parent unmounts while open
  useEffect(() => {
    return () => {
      if (openRef.current) {
        onOpenChangeRef.current?.(false);
      }
    };
  }, []);

  // Auto-close listeners while dropdown is open
  useEffect(() => {
    if (!open || typeof window === "undefined") return;

    const isContainerVisible = () => {
      const el = containerRef.current;
      return Boolean(el && el.getClientRects().length > 0);
    };

    const handleOutsidePointer = (e) => {
      if (!isContainerVisible()) return;
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        closeMenu();
      }
    };

    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        closeMenu();
      }
    };

    const handleScroll = (e) => {
      if (containerRef.current && e?.target instanceof Node && containerRef.current.contains(e.target)) {
        return;
      }
      closeMenu();
    };

    const handleTouchMove = (e) => {
      if (!isContainerVisible()) return;
      if (containerRef.current && e?.target instanceof Node && !containerRef.current.contains(e.target)) {
        closeMenu();
      }
    };

    const handleCloseAll = (e) => {
      if (e?.detail?.source !== containerRef.current && e?.detail?.id !== containerRef.current) {
        closeMenu();
      }
    };

    document.addEventListener("mousedown", handleOutsidePointer, true);
    document.addEventListener("touchstart", handleOutsidePointer, { capture: true, passive: true });
    document.addEventListener("touchmove", handleTouchMove, { capture: true, passive: true });
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("scroll", handleScroll, { capture: true, passive: true });
    window.addEventListener(CLOSE_ALL_DROPDOWNS_EVENT, handleCloseAll);

    return () => {
      document.removeEventListener("mousedown", handleOutsidePointer, true);
      document.removeEventListener("touchstart", handleOutsidePointer, true);
      document.removeEventListener("touchmove", handleTouchMove, true);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("scroll", handleScroll, true);
      window.removeEventListener(CLOSE_ALL_DROPDOWNS_EVENT, handleCloseAll);
    };
  }, [open, closeMenu]);

  const avatarSrc = user?.photo || user?.photoUrl || user?.avatarUrl || user?.avatar_url || "";
  const resolvedName = displayName || user?.name || "User";
  const resolvedSubtitle = subtitle || user?.email || user?.studentId || user?.id || "";

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          const nextOpen = !open;
          if (nextOpen && typeof window !== "undefined") {
            window.dispatchEvent(
              new CustomEvent(CLOSE_ALL_DROPDOWNS_EVENT, {
                detail: { source: containerRef.current },
              })
            );
          }
          setOpen(nextOpen);
        }}
        onMouseDown={(e) => e.stopPropagation()}
        className="flex items-center gap-1.5 sm:gap-2 p-1 rounded-full hover:ring-2 hover:ring-primary/25 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer"
        aria-label="User menu"
        aria-expanded={open}
        aria-haspopup="menu"
        aria-controls={menuId}
      >
        <Avatar
          src={avatarSrc}
          name={resolvedName}
          alt={resolvedName}
          size="sm"
          statusDot="online"
          className={avatarClassName}
        />
        {showChevron && (
          <ChevronDown
            className={cn(
              "w-3.5 h-3.5 text-slate-400 transition-transform duration-150",
              hideChevronOnMobile ? "hidden sm:block" : "block",
              open && "rotate-180 text-primary"
            )}
          />
        )}
      </button>

      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label={menuLabel}
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          className="absolute right-0 top-full mt-2 w-60 max-w-[calc(100vw-1.5rem)] bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 p-2 z-50 animate-scale-in"
        >
          {/* Header with user info */}
          <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800 mb-1">
            <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
              {resolvedName}
            </p>
            {resolvedSubtitle && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {resolvedSubtitle}
              </p>
            )}
          </div>

          {/* Role-specific navigation / account links */}
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                role="menuitem"
                onClick={() => setOpen(false)}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 sm:py-2 text-xs font-medium text-slate-700 dark:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {Icon && <Icon className="w-4 h-4 text-slate-400 shrink-0" />}
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}

          {/* Sign Out action */}
          {onLogout && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onLogout();
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 sm:py-2 text-xs font-medium text-danger rounded-xl hover:bg-danger/10 transition text-left cursor-pointer mt-1 border-t border-slate-100 dark:border-slate-800 pt-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-danger"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>Sign Out</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default AccountMenuDropdown;
