"use client";

import React, { useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, Check, CheckCheck } from "lucide-react";
import {
  useNotifications,
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
} from "@/hooks/queries/useNotifications.js";
import { useAuth } from "@/hooks/use-auth.js";
import { DropdownMenu } from "./DropdownMenu.jsx";
import { timeAgo } from "@/lib/utils/format.js";
import {
  getNotificationVisual,
  getSafeNotificationContent,
} from "@/lib/utils/notificationIcons.js";

const ROLE_NOTIFICATIONS_ROUTES = {
  student: "/student/notifications",
  warden: "/warden/notifications",
  staff: "/staff/notifications",
  hod: "/hod/notifications",
  correspondent: "/correspondent/notifications",
};

const ROLE_FALLBACK_ROUTES = {
  student: "/student/notifications",
  warden: "/warden/dashboard",
  staff: "/staff/dashboard",
  hod: "/hod/dashboard",
  correspondent: "/correspondent/overview",
};

function getCategoryBadge(notif) {
  const type = String(notif?.type || "").toLowerCase();
  if (type.startsWith("complaint")) return { label: "Complaint", cls: "bg-rose-50 text-rose-700 border-rose-200" };
  if (type.startsWith("gate_") || type.includes("security")) return { label: "Gate", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" };
  if (type.startsWith("pass_") || type.includes("emergency") || notif?.passId) return { label: "Outpass", cls: "bg-[#3446a5]/10 text-[#3446a5] border-[#3446a5]/20" };
  return { label: "Announcement", cls: "bg-[#f6f0df] text-[#3446a5] border-[#3446a5]/25" };
}

function resolveNotificationHref(notif, rawRole) {
  const role = String(rawRole || "").toLowerCase();
  const type = String(notif?.type || "").toLowerCase();
  const passId = notif?.passId ? encodeURIComponent(String(notif.passId)) : "";

  if (type.startsWith("complaint")) {
    if (role === "warden") return passId ? `/warden/complaints?id=${passId}` : "/warden/complaints";
    if (role === "student") return passId ? `/student/complaints?id=${passId}` : "/student/complaints";
    return ROLE_FALLBACK_ROUTES[role] || null;
  }

  if (type.includes("registration") || type.includes("allocation")) {
    if (role === "warden") return "/warden/student-allocation";
    if (role === "student") return "/student/profile";
    return ROLE_FALLBACK_ROUTES[role] || null;
  }

  if (type.includes("letter")) {
    if (role === "correspondent") return "/correspondent/letters";
    if (role === "student") return "/student/letters";
    return ROLE_FALLBACK_ROUTES[role] || null;
  }

  if (type.includes("announcement") || type === "circular") {
    return ROLE_NOTIFICATIONS_ROUTES[role] || ROLE_FALLBACK_ROUTES[role] || null;
  }

  if (type.startsWith("gate_") || type.includes("security")) {
    if (role === "student") return passId ? `/student/passes/${passId}` : "/student/passes";
    if (role === "warden") return "/warden/security-log";
    if (role === "correspondent") return "/correspondent/security-log";
    return ROLE_FALLBACK_ROUTES[role] || null;
  }

  if (type.startsWith("pass_") || type.includes("emergency") || passId) {
    if (role === "student") return passId ? `/student/passes/${passId}` : "/student/passes";
    if (role === "staff") return "/staff/requests";
    if (role === "hod") return "/hod/requests";
    if (role === "warden") return "/warden/approvals";
    if (role === "correspondent") return "/correspondent/overview";
    return null;
  }

  return ROLE_NOTIFICATIONS_ROUTES[role] || ROLE_FALLBACK_ROUTES[role] || null;
}

export function NotificationBell({ className = "" }) {
  const router = useRouter();
  const { user } = useAuth();
  const navigatingRef = useRef(false);
  const role = String(user?.role || "").toLowerCase();
  const studentId = user?.studentId || user?.id || "";

  const { data: notifications = [] } = useNotifications(
    studentId ? { studentId } : {},
    { enabled: Boolean(studentId) }
  );
  const markAll = useMarkAllNotificationsRead();
  const markSingle = useMarkNotificationRead();

  const unreadCount = notifications.filter((n) => !n.read).length;
  const allNotificationsHref = ROLE_NOTIFICATIONS_ROUTES[role] || "/student/notifications";

  const handleNotificationClick = (arg1, arg2) => {
    const notif =
      (arg2 && typeof arg2 === "object" && arg2.id ? arg2 : null) ||
      (arg1 && typeof arg1 === "object" && arg1.id ? arg1 : null);

    if (!notif || navigatingRef.current) return;

    if (!notif.read && notif.id) {
      markSingle.mutate(notif.id);
    }

    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("dmi_close_all_dropdowns"));
    }

    const targetHref = resolveNotificationHref(notif, role);
    if (targetHref) {
      navigatingRef.current = true;
      router.push(targetHref);
      setTimeout(() => {
        navigatingRef.current = false;
      }, 400);
    }
  };

  const trigger = (
    <button
      type="button"
      className="relative p-2.5 rounded-2xl bg-white border border-[#3446a5]/15 text-[#3446a5] hover:bg-[#f6f0df] transition-colors shadow-sm focus:outline-none focus:ring-2 focus:ring-[#3446a5]"
      aria-label="View notifications"
    >
      <Bell className="w-5 h-5" />
      {unreadCount > 0 && (
        <span className="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-[#3446a5] text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-white">
          {unreadCount > 9 ? "9+" : unreadCount}
        </span>
      )}
    </button>
  );

  const notificationItems =
    notifications.length === 0
      ? [
          {
            as: "div",
            className: "p-0",
            label: (
              <div className="p-6 text-center">
                <div className="w-10 h-10 rounded-full bg-[#f6f0df] text-[#3446a5] flex items-center justify-center mx-auto mb-2">
                  <Bell className="w-4 h-4" />
                </div>
                <p className="text-xs font-semibold text-slate-800">All caught up</p>
                <p className="text-[11px] text-slate-500 mt-0.5">No notifications right now.</p>
              </div>
            ),
          },
        ]
      : notifications.slice(0, 2).map((n) => {
          const { icon: Icon, iconColor, bgClass } = getNotificationVisual(n);
          const { title, message } = getSafeNotificationContent(n);
          const badge = getCategoryBadge(n);

          return {
            as: "div",
            className: "p-0",
            onClick: () => handleNotificationClick(n),
            label: (
              <div
                className={`p-3 w-full text-left transition-colors flex items-start gap-3 cursor-pointer border-b border-slate-100 last:border-b-0 ${
                  !n.read
                    ? "bg-[#f6f0df]/55 hover:bg-[#f6f0df]/80"
                    : "bg-white hover:bg-slate-50"
                }`}
              >
                <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${bgClass}`}>
                  <Icon className={`w-4 h-4 ${iconColor}`} />
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${badge.cls}`}
                    >
                      {badge.label}
                    </span>
                    <span className="text-[10px] text-slate-400 shrink-0 whitespace-nowrap">
                      {timeAgo(n.date)}
                    </span>
                  </div>
                  <p className="font-bold text-xs text-slate-900 line-clamp-1 mt-1">
                    {title}
                  </p>
                  <p className="text-xs text-slate-600 line-clamp-2 mt-0.5 leading-snug">
                    {message}
                  </p>
                  {n.senderName && (
                    <p className="text-[10px] text-slate-400 mt-1">From: {n.senderName}</p>
                  )}
                </div>

                {!n.read && (
                  <button
                    type="button"
                    title="Mark as read"
                    onClick={(e) => {
                      e.stopPropagation();
                      markSingle.mutate(n.id);
                    }}
                    className="mt-1 p-1 rounded-lg text-[#3446a5] hover:bg-[#3446a5]/10 shrink-0"
                    aria-label="Mark notification as read"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ),
          };
        });

  return (
    <div className={className}>
      <DropdownMenu
        trigger={trigger}
        align="right"
        wide
        className="p-0 overflow-hidden"
        items={[
          {
            as: "div",
            className: "p-0",
            label: (
              <div className="sticky top-0 z-10 px-4 py-3 bg-[#f6f0df] border-b border-[#3446a5]/15 flex items-center justify-between w-full">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-sm text-slate-900">Notifications</span>
                  {unreadCount > 0 && (
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#3446a5] text-white">
                      {unreadCount}
                    </span>
                  )}
                </div>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e?.stopPropagation?.();
                      markAll.mutate(studentId);
                    }}
                    className="text-xs font-semibold text-[#3446a5] hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <CheckCheck className="w-3.5 h-3.5" /> Mark all read
                  </button>
                )}
              </div>
            ),
          },
          ...notificationItems,
          {
            as: "div",
            className: "p-0",
            label: (
              <div className="sticky bottom-0 z-10 p-2.5 bg-slate-50 border-t border-slate-100 text-center">
                <Link
                  href={allNotificationsHref}
                  onClick={() => {
                    if (typeof window !== "undefined") {
                      window.dispatchEvent(new CustomEvent("dmi_close_all_dropdowns"));
                    }
                  }}
                  className="text-xs font-bold text-[#3446a5] hover:underline"
                >
                  View all notifications
                </Link>
              </div>
            ),
          },
        ]}
      />
    </div>
  );
}

export default NotificationBell;
