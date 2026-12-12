"use client";

import React from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { NotificationCenter } from "@/components/notifications/NotificationCenter.jsx";
import { PushNotificationCard } from "@/components/student/PushNotificationCard.jsx";

export default function StudentNotificationsPage() {
  return (
    <div className="max-w-4xl mx-auto space-y-5 pb-8">
      <div className="flex items-center justify-between">
        <Link
          href="/student/dashboard"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#3446a5] hover:underline"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Dashboard
        </Link>
      </div>

      <NotificationCenter
        title="Student Notifications"
        subtitle="Outpass approvals, college circulars, complaints, and gate alerts."
        headerExtra={<PushNotificationCard compact />}
      />
    </div>
  );
}
