"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AuthGuard } from "@/components/auth/AuthGuard.jsx";
import { DevelopmentTeamSection } from "@/components/common/DevelopmentTeamSection.jsx";
import { useAuth } from "@/hooks/use-auth.js";
import { ROLES, getHomeRoute } from "@/config/roles.js";

function DeveloperCredentialsContent() {
  const router = useRouter();
  const { role } = useAuth();

  const handleBack = () => {
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
    } else {
      router.push(getHomeRoute(role));
    }
  };

  return (
    <div className="min-h-screen bg-[#faf6eb] text-slate-900 py-6 sm:py-10 px-4 sm:px-6 overflow-x-hidden flex flex-col justify-center">
      <div className="max-w-5xl w-full mx-auto space-y-5">
        {/* Back Navigation */}
        <div>
          <button
            type="button"
            onClick={handleBack}
            data-testid="developer-credentials-back-btn"
            className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs sm:text-sm font-semibold text-[#0f2b7a] bg-white border border-[#1e3a8a]/15 shadow-xs hover:bg-[#eef3ff] hover:border-[#1e3a8a]/35 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f2b7a]"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Back</span>
          </button>
        </div>

        {/* Single Outer Container with Three Borderless Developer Profiles */}
        <DevelopmentTeamSection />
      </div>
    </div>
  );
}

export default function DeveloperCredentialsPage() {
  return (
    <AuthGuard
      allowedRoles={[
        ROLES.STUDENT,
        ROLES.WARDEN,
        ROLES.STAFF,
        ROLES.HOD,
        ROLES.CORRESPONDENT,
      ]}
    >
      <DeveloperCredentialsContent />
    </AuthGuard>
  );
}
