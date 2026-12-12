"use client";

import React from "react";
import { NotificationCenter } from "@/components/notifications/NotificationCenter.jsx";

export default function StaffNotificationsPage() {
  return (
    <div className="max-w-5xl mx-auto pb-8">
      <NotificationCenter
        title="Staff Notifications"
        subtitle="Department Home Outpass requests and official hostel announcements."
      />
    </div>
  );
}
