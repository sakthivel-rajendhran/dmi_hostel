"use client";

import React from "react";
import { NotificationCenter } from "@/components/notifications/NotificationCenter.jsx";

export default function CorrespondentNotificationsPage() {
  return (
    <div className="max-w-5xl mx-auto pb-8">
      <NotificationCenter
        title="Correspondent Notifications"
        subtitle="Institutional alerts, security logs, and official hostel circulars."
      />
    </div>
  );
}
