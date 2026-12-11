"use client";

import React, { useState, useEffect, useRef } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock.js";
import {
  LayoutDashboard,
  CheckSquare,
  CalendarCheck,
  QrCode,
  Users,
  Bed,
  ShieldAlert,
  Shield,
  Megaphone,
  Settings,
  ClipboardCheck,
  ClipboardList,
  BarChart3,
  TrendingUp,
  AlertTriangle,
  User,
  UserCog,
  UserMinus,
  Home,
  PlusCircle,
  FileText,
  Bell,
  Menu,
  X,
  ChevronLeft,
  ChevronRight,
  LogOut,
  Moon,
  Sun,
  ChevronDown,
} from "lucide-react";
import { useTheme } from "next-themes";
import { useAuth } from "@/hooks/use-auth.js";
import { usePolicy } from "@/hooks/usePolicy.js";
import { ROLE_CONFIG, ROLES } from "@/config/roles.js";
import { NotificationBell } from "@/components/ui/NotificationBell.jsx";
import { Avatar } from "@/components/ui/Avatar.jsx";
import { AccountMenuDropdown } from "./AccountMenuDropdown.jsx";
import { PageTransition } from "./PageTransition.jsx";
import { PortalFooter } from "./PortalFooter.jsx";
import { cn } from "@/lib/utils/cn.js";

// Icon mapping helper
const ICON_MAP = {
  LayoutDashboard,
  CheckSquare,
  CalendarCheck,
  QrCode,
  Users,
  Bed,
  ShieldAlert,
  Shield,
  Megaphone,
  Settings,
  ClipboardCheck,
  ClipboardList,
  BarChart3,
  TrendingUp,
  AlertTriangle,
  User,
  UserCog,
  UserMinus,
  Home,
  PlusCircle,
  FileText,
  Bell,
};

export function DashboardShell({ children }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth();
  const { theme, setTheme } = useTheme();
  const { policy } = usePolicy();

  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [prevPathname, setPrevPathname] = useState(pathname);
  const mobileDrawerRef = useRef(null);

  if (prevPathname !== pathname) {
    setPrevPathname(pathname);
    if (isMobileOpen) {
      setIsMobileOpen(false);
    }
  }

  useBodyScrollLock(isMobileOpen, mobileDrawerRef, () => setIsMobileOpen(false));

  // Read sidebar collapsed preference
  useEffect(() => {
    if (typeof window === "undefined") return;
    const saved = localStorage.getItem("dmi_sidebar_collapsed");
    if (saved !== null) {
      const initTimer = setTimeout(() => {
        setIsCollapsed(saved === "true");
      }, 0);
      return () => clearTimeout(initTimer);
    }
  }, []);

  const toggleCollapsed = () => {
    const next = !isCollapsed;
    setIsCollapsed(next);
    if (typeof window !== "undefined") {
      localStorage.setItem("dmi_sidebar_collapsed", String(next));
    }
  };

  const handleLogout = async () => {
    await logout();
  };

  const roleKey = user?.role || ROLES.WARDEN;
  const isWarden = roleKey === ROLES.WARDEN || pathname?.startsWith("/warden");
  const currentRoleConfig = ROLE_CONFIG[roleKey] || ROLE_CONFIG[ROLES.WARDEN];
  const allNavItems = currentRoleConfig.nav || [];
  const navItems = allNavItems.filter((item) => {
    if (item.featureFlag === "studentLetters") {
      return Boolean(policy?.studentLetters?.enabled);
    }
    return true;
  });

  // Role accent styles
  const getRoleAccentBorder = () => {
    switch (roleKey) {
      case ROLES.WARDEN:
        return "border-indigo-500/20";
      case ROLES.STAFF:
        return "border-teal-500/20";
      case ROLES.HOD:
        return "border-purple-500/20";
      case ROLES.CORRESPONDENT:
        return "border-amber-500/20";
      default:
        return "border-primary/20";
    }
  };

  const getActiveNavClass = () => {
    switch (roleKey) {
      case ROLES.STAFF:
        return "bg-teal-600 text-white shadow-md shadow-teal-600/25 font-semibold";
      case ROLES.HOD:
        return "bg-violet-600 text-white shadow-md shadow-violet-600/25 font-semibold";
      case ROLES.CORRESPONDENT:
        return "bg-gradient-to-r from-amber-600 to-amber-700 text-white shadow-md shadow-amber-600/25 font-semibold";
      default:
        return "bg-primary text-white shadow-md shadow-primary/25 font-semibold";
    }
  };

  const sidebarContent = (
    <aside
      className={cn(
        "h-full flex flex-col overflow-hidden bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 transition-all duration-300 z-40 select-none",
        isCollapsed ? "w-[76px]" : "w-[264px]"
      )}
    >
      {/* Brand Header & Scrollable Nav */}
      <div className="flex-1 min-h-0 flex flex-col">
        <div
          className={cn(
            "h-16 shrink-0 flex items-center px-4 border-b border-slate-100 dark:border-slate-800/80 gap-3",
            isCollapsed && "justify-center px-2"
          )}
        >
          <div className="relative w-9 h-9 rounded-full overflow-hidden border border-amber-400 shadow-sm flex-none">
            <Image
              src="/images/dmi-foundations-logo.png"
              alt="DMI Foundations Logo"
              fill
              className="object-cover"
            />
          </div>
          {!isCollapsed && (
            <div className="min-w-0 flex-1">
              <h2 className="font-bold text-sm text-text-dark dark:text-white leading-tight truncate">
                DMI College
              </h2>
              <span className="text-[11px] text-text-muted dark:text-slate-400 block font-medium truncate">
                Hostel Admin Portal
              </span>
            </div>
          )}
        </div>

        {/* Navigation list */}
        <div className="flex-1 min-h-0 p-3 space-y-1.5 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = ICON_MAP[item.icon] || LayoutDashboard;
            const isActive = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setIsMobileOpen(false)}
                title={isCollapsed ? item.label : undefined}
                className={cn(
                  "flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all group relative",
                  isActive
                    ? getActiveNavClass()
                    : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800",
                  isCollapsed && "justify-center px-2"
                )}
              >
                <Icon className={cn("w-5 h-5 flex-none", isActive ? "text-white" : "text-slate-500 group-hover:text-primary dark:text-slate-400")} />
                {!isCollapsed && <span className="truncate">{item.label}</span>}
              </Link>
            );
          })}
        </div>
      </div>

      {/* Sidebar Footer */}
      <div className="shrink-0 border-t border-slate-200/80 dark:border-slate-800/80 px-3 pt-3.5 pb-3 space-y-2.5 bg-white dark:bg-slate-900">
        {/* User Card */}
        <div
          className={cn(
            "px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-700/50 flex items-center gap-3",
            isCollapsed && "justify-center p-1.5"
          )}
        >
          <Avatar name={user?.name || "Administrator"} size="sm" status="online" className="shrink-0" />
          {!isCollapsed && (
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-slate-900 dark:text-white leading-snug truncate">
                {user?.name || "Admin"}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 capitalize leading-tight truncate mt-0.5">
                {currentRoleConfig.label}
              </p>
            </div>
          )}
        </div>

        {/* Collapse toggle (desktop only) */}
        <button
          type="button"
          onClick={toggleCollapsed}
          className="hidden lg:flex w-full items-center justify-center p-2 rounded-xl text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition text-xs font-medium"
        >
          {isCollapsed ? (
            <ChevronRight className="w-4 h-4" />
          ) : (
            <div className="flex items-center gap-2">
              <ChevronLeft className="w-4 h-4" />
              <span>Collapse Sidebar</span>
            </div>
          )}
        </button>
      </div>
    </aside>
  );

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden flex bg-slate-50 dark:bg-slate-950 text-text-dark dark:text-slate-100 overflow-x-hidden">
      {/* Desktop Fixed Sidebar */}
      <div className="hidden lg:block lg:fixed lg:top-0 lg:left-0 lg:h-screen lg:z-40 print:hidden">
        {sidebarContent}
      </div>

      {/* Mobile Slide-Out Drawer (< 1024px) */}
      {isMobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden print:hidden" role="dialog" aria-modal="true">
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm transition-opacity touch-none"
            onClick={() => setIsMobileOpen(false)}
            aria-hidden="true"
          />
          {/* Drawer Body - Always full mobile width (280px-300px, max 85vw) */}
          <div
            ref={mobileDrawerRef}
            className="relative w-[300px] max-w-[85vw] h-full z-10 bg-white dark:bg-slate-900 shadow-2xl flex flex-col justify-between overflow-y-auto overscroll-contain animate-scale-in border-r border-slate-200 dark:border-slate-800"
          >
            <div>
              {/* Drawer Brand Header with Close Button */}
              <div className="h-16 flex items-center justify-between px-4 border-b border-slate-100 dark:border-slate-800/80">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="relative w-9 h-9 rounded-full overflow-hidden border border-amber-400 shadow-sm flex-none">
                    <Image
                      src="/images/dmi-foundations-logo.png"
                      alt="DMI Foundations Logo"
                      fill
                      className="object-cover"
                    />
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-bold text-sm text-text-dark dark:text-white leading-tight truncate">
                      DMI College
                    </h2>
                    <span className="text-[11px] text-text-muted dark:text-slate-400 block font-medium truncate">
                      Hostel Portal
                    </span>
                  </div>
                </div>
                <button
                  onClick={() => setIsMobileOpen(false)}
                  className="p-2 rounded-xl text-slate-500 hover:text-slate-800 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                  aria-label="Close navigation"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Mobile Drawer Navigation List */}
              <nav className="p-3 space-y-1.5" aria-label="Mobile Navigation">
                {navItems.map((item) => {
                  const Icon = ICON_MAP[item.icon] || LayoutDashboard;
                  const isActive = pathname === item.href;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setIsMobileOpen(false)}
                      className={cn(
                        "flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-medium transition-all group min-h-[44px]",
                        isActive
                          ? getActiveNavClass()
                          : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                      )}
                    >
                      <Icon className={cn("w-5 h-5 flex-none", isActive ? "text-white" : "text-slate-500 group-hover:text-primary dark:text-slate-400")} />
                      <span className="truncate">{item.label}</span>
                    </Link>
                  );
                })}
              </nav>
            </div>

            {/* Mobile Drawer Footer User Card */}
            <div className="p-3 border-t border-slate-100 dark:border-slate-800/80 space-y-2">
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 flex items-center gap-3">
                <Avatar name={user?.name || "Administrator"} size="sm" status="online" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-text-dark dark:text-white truncate">
                    {user?.name || "Admin"}
                  </p>
                  <p className="text-[10px] text-text-muted dark:text-slate-400 capitalize truncate">
                    {currentRoleConfig.label}
                  </p>
                </div>
              </div>
              <button
                onClick={handleLogout}
                className="w-full flex items-center justify-center gap-2 p-2.5 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition min-h-[40px]"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Column (independent vertical scroll on desktop) */}
      <div
        className={cn(
          "flex-1 flex flex-col min-w-0 lg:h-screen lg:min-h-0 lg:overflow-y-auto lg:overflow-x-hidden transition-[margin] duration-300 print:m-0 print:p-0",
          isCollapsed ? "lg:ml-[76px]" : "lg:ml-[264px]"
        )}
      >
        {/* Top Navbar */}
        <header className="h-16 shrink-0 sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-3.5 sm:px-6 flex items-center justify-between gap-2.5 print:hidden">
          {/* Left: Mobile Hamburger & Title */}
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              onClick={() => setIsMobileOpen(true)}
              className="p-2 -ml-1 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 lg:hidden shrink-0 min-h-[40px] min-w-[40px] flex items-center justify-center"
              aria-label="Open mobile navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 min-w-0 lg:hidden">
              <div className="relative w-7 h-7 rounded-full overflow-hidden border border-amber-400 shrink-0">
                <Image
                  src="/images/dmi-foundations-logo.png"
                  alt="DMI Logo"
                  fill
                  className="object-cover"
                />
              </div>
              <span className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white truncate whitespace-nowrap">
                DMI Hostel
              </span>
            </div>
          </div>

          {/* Right actions */}
          <div className="flex items-center gap-1.5 sm:gap-2 ml-auto shrink-0">
            <NotificationBell />

            {/* User Dropdown (Warden, Staff, HOD, Correspondent) */}
            <AccountMenuDropdown
              user={user}
              displayName={user?.name || "Administrator"}
              subtitle={user?.email || currentRoleConfig.label || "admin@dmi.edu"}
              items={
                roleKey === ROLES.WARDEN || roleKey === ROLES.STAFF || roleKey === ROLES.HOD
                  ? [
                      {
                        label: "Profile",
                        href:
                          roleKey === ROLES.WARDEN
                            ? "/warden/settings"
                            : roleKey === ROLES.HOD
                            ? "/hod/profile"
                            : "/staff/profile",
                        icon: User,
                      },
                    ]
                  : roleKey === ROLES.CORRESPONDENT
                  ? [
                      {
                        label: "Settings",
                        href: "/correspondent/settings",
                        icon: Settings,
                      },
                    ]
                  : []
              }
              onLogout={handleLogout}
              hideChevronOnMobile={true}
              menuId="dashboard-user-menu"
              menuLabel={`${currentRoleConfig.label} account menu`}
            />
          </div>
        </header>

        {/* Content body */}
        <main className="flex-1 flex flex-col p-3.5 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto print:p-0 print:m-0 print:max-w-none">
          <div className="flex-1">
            <PageTransition>{children}</PageTransition>
          </div>
          <PortalFooter />
        </main>
      </div>
    </div>
  );
}

export default DashboardShell;
