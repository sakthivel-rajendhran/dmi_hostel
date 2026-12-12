"use client";

import React from "react";
import { NotificationCenter } from "@/components/notifications/NotificationCenter.jsx";

export default function WardenNotificationsPage() {
  return (
    <div className="max-w-5xl mx-auto pb-8">
      <NotificationCenter
        title="Warden Notifications"
        subtitle="New outpass requests, student registrations, complaints, and gate alerts."
      />
    </div>
  );
}
