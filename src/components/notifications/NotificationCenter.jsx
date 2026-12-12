"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Bell,
  Check,
  CheckCheck,
  Megaphone,
  Ticket,
  AlertTriangle,
  QrCode,
  Clock,
  UserCheck,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth.js";
import {
  useMyNotifications,
  useMarkNotificationRead,
  useMarkAllNotificationsRead,
} from "@/hooks/queries/useNotifications.js";
import { formatDateTime, timeAgo } from "@/lib/utils/format.js";
import { Skeleton } from "@/components/ui/Skeleton.jsx";
import {
  getNotificationVisual,
  getSafeNotificationContent,
} from "@/lib/utils/notificationIcons.js";

const FILTERS = [
  { id: "all", label: "All" },
  { id: "unread", label: "Unread" },
  { id: "announcement", label: "Announcements" },
  { id: "pass", label: "Outpass Updates" },
  { id: "complaint", label: "Complaints" },
  { id: "gate", label: "Gate" },
];

function classifyCategory(n) {
  const type = String(n?.type || "").toLowerCase();
  if (type.startsWith("complaint")) return "complaint";
  if (type.startsWith("gate_") || type.includes("security")) return "gate";
  if (type.startsWith("pass_") || type.includes("emergency") || Boolean(n?.passId)) return "pass";
  return "announcement";
}

function getCategoryMeta(cat) {
  switch (cat) {
    case "pass":
      return {
        label: "Outpass",
        Icon: Ticket,
        badgeCls: "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800/60",
      };
    case "complaint":
      return {
        label: "Complaint",
        Icon: AlertTriangle,
        badgeCls: "bg-rose-50 text-rose-700 border-rose-200",
      };
    case "gate":
      return {
        label: "Gate",
        Icon: QrCode,
        badgeCls: "bg-emerald-50 text-emerald-700 border-emerald-200",
      };
    default:
      return {
        label: "Announcement",
        Icon: Megaphone,
        badgeCls: "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
      };
  }
}

export function NotificationCenter({
  title = "Notifications",
  subtitle = "Stay updated with hostel circulars, outpass approvals, complaints, and gate alerts.",
  headerExtra = null,
}) {
  const router = useRouter();
  const { user } = useAuth();
  const userId = user?.studentId || user?.id || "";
  const role = String(user?.role || "").toLowerCase();

  const { data: notifications = [], isLoading } = useMyNotifications(userId);
  const markRead = useMarkNotificationRead();
  const markAllRead = useMarkAllNotificationsRead();

  const [activeFilter, setActiveFilter] = useState("all");

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const filteredNotifications = useMemo(() => {
    if (activeFilter === "all") return notifications;
    if (activeFilter === "unread") return notifications.filter((n) => !n.read);
    return notifications.filter((n) => classifyCategory(n) === activeFilter);
  }, [notifications, activeFilter]);

  const handleOpenNotification = (notif) => {
    if (!notif.read && notif.id) {
      markRead.mutate(notif.id);
    }
    const cat = classifyCategory(notif);
    if (cat === "pass" && notif.passId && role === "student") {
      router.push(`/student/passes/${encodeURIComponent(String(notif.passId))}`);
    } else if (cat === "pass" && role === "warden") {
      router.push("/warden/approvals");
    } else if (cat === "pass" && role === "staff") {
      router.push("/staff/requests");
    } else if (cat === "pass" && role === "hod") {
      router.push("/hod/requests");
    } else if (cat === "complaint" && role === "warden") {
      router.push("/warden/complaints");
    } else if (cat === "complaint" && role === "student") {
      router.push("/student/complaints");
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-sm">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
                <Bell className="h-5 w-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-xl font-bold text-slate-900">{title}</h1>
                  {unreadCount > 0 && (
                    <span className="rounded-full bg-indigo-600 px-2.5 py-0.5 text-xs font-bold text-white">
                      {unreadCount} unread
                    </span>
                  )}
                </div>
                <p className="text-sm text-slate-600 mt-0.5">{subtitle}</p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {unreadCount > 0 && (
              <button
                type="button"
                disabled={markAllRead.isPending}
                onClick={() => markAllRead.mutate(userId)}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60 cursor-pointer"
              >
                <CheckCheck className="h-4 w-4" />
                {markAllRead.isPending ? "Marking..." : "Mark All as Read"}
              </button>
            )}
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div className="mt-4 flex flex-wrap gap-2">
          {FILTERS.map((f) => {
            const active = activeFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setActiveFilter(f.id)}
                className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                  active
                    ? "bg-indigo-600 text-white shadow-sm"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-200/70 dark:hover:bg-slate-700"
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>
      </div>

      {headerExtra}

      {/* Notification Cards */}
      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((idx) => (
            <Skeleton key={idx} className="h-28 w-full rounded-2xl" />
          ))}
        </div>
      ) : filteredNotifications.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center shadow-sm">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 dark:bg-slate-800 text-indigo-600 dark:text-indigo-400">
            <Bell className="h-6 w-6" />
          </div>
          <h3 className="mt-3 text-base font-bold text-slate-900">
            No notifications found
          </h3>
          <p className="mt-1 text-sm text-slate-500">
            {activeFilter === "unread"
              ? "You have read all your notifications."
              : "Updates for outpasses, complaints, gate scans, and announcements will appear here."}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredNotifications.map((notif) => {
            const cat = classifyCategory(notif);
            const meta = getCategoryMeta(cat);
            const { icon: VisualIcon, iconColor, bgClass } = getNotificationVisual(notif);
            const { title: safeTitle, message: safeMsg } = getSafeNotificationContent(notif);
            const isUnread = !notif.read;

            return (
              <div
                key={notif.id}
                onClick={() => handleOpenNotification(notif)}
                className={`rounded-2xl border p-4 sm:p-5 transition cursor-pointer shadow-sm ${
                  isUnread
                    ? "border-indigo-200 dark:border-indigo-800/60 border-l-4 border-l-indigo-600 bg-indigo-50/40 dark:bg-indigo-950/20 hover:bg-indigo-50/70 dark:hover:bg-indigo-950/30"
                    : "border-slate-200 bg-white hover:bg-slate-50/70"
                }`}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex items-start gap-3.5 min-w-0">
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${bgClass}`}
                    >
                      <VisualIcon className={`h-5 w-5 ${iconColor}`} />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${meta.badgeCls}`}
                        >
                          <meta.Icon className="h-3 w-3" />
                          {meta.label}
                        </span>
                        {isUnread && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-bold text-white">
                            New
                          </span>
                        )}
                      </div>

                      <h3
                        className={`mt-1.5 text-sm sm:text-base break-words ${
                          isUnread ? "font-bold text-slate-900" : "font-semibold text-slate-800"
                        }`}
                      >
                        {safeTitle}
                      </h3>

                      <p className="mt-1 text-sm text-slate-600 leading-relaxed break-words">
                        {safeMsg}
                      </p>

                      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <UserCheck className="h-3.5 w-3.5 text-[#3446a5]" />
                          {notif.senderName || "Hostel System"}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5 text-slate-400" />
                          {timeAgo(notif.date || notif.createdAt)} ·{" "}
                          {formatDateTime(notif.date || notif.createdAt)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {isUnread && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        markRead.mutate(notif.id);
                      }}
                      className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-xl border border-[#3446a5]/25 bg-white px-3 py-1.5 text-xs font-semibold text-[#3446a5] transition hover:bg-indigo-600 hover:text-white cursor-pointer"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Mark as Read
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default NotificationCenter;
