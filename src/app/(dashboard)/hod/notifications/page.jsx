"use client";

import React from "react";
import { NotificationCenter } from "@/components/notifications/NotificationCenter.jsx";

export default function HodNotificationsPage() {
  return (
    <div className="max-w-5xl mx-auto pb-8">
      <NotificationCenter
        title="HOD Notifications"
        subtitle="Department Home Outpass approvals and official hostel announcements."
      />
    </div>
  );
}
