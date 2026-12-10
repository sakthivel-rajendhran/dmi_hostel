"use client";

import React from "react";
import { Code2 } from "lucide-react";
import { DeveloperCard } from "@/components/common/DeveloperCard.jsx";
import { DEVELOPERS } from "@/config/developers.js";

/**
 * Development Team section rendering three individual DeveloperCard components
 * in a responsive grid (3 columns on desktop, 2 on tablet, 1 on mobile).
 */
export function DevelopmentTeamSection({ developers = DEVELOPERS }) {
  return (
    <section
      aria-labelledby="development-team-heading"
      data-testid="development-team-section"
      className="w-full space-y-8"
    >
      {/* Section Heading & Subtitle */}
      <div className="text-center space-y-2.5">
        <div className="inline-flex items-center gap-2.5 px-5 py-2 rounded-full bg-[#0f2b7a] text-white shadow-md">
          <Code2 className="w-4 h-4 sm:w-5 sm:h-5 text-blue-200 shrink-0" aria-hidden="true" />
          <h1
            id="development-team-heading"
            className="text-base sm:text-xl font-extrabold tracking-tight"
          >
            Our Development Team
          </h1>
        </div>
        <p className="text-xs sm:text-sm font-medium italic tracking-wide text-[#334155]">
          DMI College Hostel Management System
        </p>
      </div>

      {/* Three Individual Developer Cards */}
      <div className="relative z-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 items-stretch">
        {developers.map((developer, index) => (
          <DeveloperCard key={developer.id} developer={developer} index={index} />
        ))}
      </div>
    </section>
  );
}

export default DevelopmentTeamSection;
