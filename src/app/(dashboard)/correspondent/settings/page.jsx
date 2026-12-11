"use client";

import React from "react";
import { Settings } from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader.jsx";
import { PwaInstallCard } from "@/components/common/PwaInstallCard.jsx";
import { PushNotificationCard } from "@/components/student/PushNotificationCard.jsx";

export default function CorrespondentSettingsPage() {
  return (
    <div className="space-y-5">
      <PageHeader title="Settings" icon={Settings} />
      <PwaInstallCard compact />
      <PushNotificationCard compact />
    </div>
  );
}
