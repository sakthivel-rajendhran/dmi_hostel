"use client";

import React, { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { Code2, GraduationCap, Calendar } from "lucide-react";
import { cn } from "@/lib/utils/cn.js";

/**
 * Reusable individual developer profile card with staggered viewport entrance,
 * golden ring reveal, letter-by-letter name reveal, badge shine, and hover/touch feedback.
 */
export function DeveloperCard({ developer, index = 0 }) {
  const cardRef = useRef(null);
  const [imgFailed, setImgFailed] = useState(false);
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const prefersReduced =
      window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
    if (prefersReduced || typeof IntersectionObserver === "undefined") {
      const t = setTimeout(() => setIsVisible(true), 0);
      return () => clearTimeout(t);
    }

    const node = cardRef.current;
    if (!node) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setIsVisible(true);
            observer.disconnect();
            break;
          }
        }
      },
      { threshold: 0.12, rootMargin: "0px 0px -20px 0px" }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const baseDelay = index * 140;
  const nameChars = Array.from(developer.name || "");

  return (
    <article
      ref={cardRef}
      data-testid={`developer-card-${developer.id}`}
      style={isVisible ? { animationDelay: `${baseDelay}ms` } : undefined}
      className={cn(
        "group relative h-full flex flex-col items-center text-center rounded-2xl sm:rounded-3xl bg-gradient-to-b from-[#fdfaf2] via-[#fffdf8] to-[#edf2ff] border border-[#1e3a8a]/8 shadow-[0_14px_36px_rgba(15,43,122,0.12)] hover:shadow-[0_24px_52px_rgba(15,43,122,0.22)] hover:-translate-y-1.5 hover:scale-[1.015] active:scale-[0.985] transition-all duration-300 ease-out px-6 py-7 sm:py-8 overflow-hidden select-none",
        isVisible ? "dev-card-enter" : "opacity-0 translate-y-5"
      )}
    >
      {/* Top Blue & Gold Decorative Accent Bar */}
      <div
        style={isVisible ? { animationDelay: `${baseDelay + 480}ms` } : undefined}
        className={cn(
          "absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-[#1e3a8a] via-[#d97706] to-[#1e3a8a] group-hover:brightness-110 transition-all duration-300",
          isVisible ? "dev-accent-reveal" : "opacity-0"
        )}
        aria-hidden="true"
      />

      {/* 1 & 2. Circular Profile Photograph + Golden Ring Reveal + Subtle Post-Entrance Float */}
      <div
        style={isVisible ? { animationDelay: `${baseDelay + 620}ms` } : undefined}
        className={cn("relative shrink-0 mt-1", isVisible && "dev-photo-float-settle")}
      >
        {/* Golden Ring Reveal */}
        <div
          style={isVisible ? { animationDelay: `${baseDelay + 170}ms` } : undefined}
          className={cn(
            "relative w-28 h-28 sm:w-32 sm:h-32 rounded-full p-[3px] bg-gradient-to-br from-[#f59e0b] via-[#1e3a8a] to-[#0f2b7a] shadow-[0_10px_24px_rgba(15,43,122,0.18)] group-hover:shadow-[0_12px_28px_rgba(217,119,6,0.3)] transition-shadow duration-300",
            isVisible ? "dev-gold-ring-reveal" : "opacity-0 scale-90"
          )}
        >
          <div
            style={isVisible ? { animationDelay: `${baseDelay + 110}ms` } : undefined}
            className={cn(
              "relative w-full h-full rounded-full overflow-hidden border-[3px] border-[#fdfaf2] bg-[#eef2ff]",
              isVisible ? "dev-photo-zoom" : "opacity-0 scale-90"
            )}
          >
            {!developer.imageSrc || imgFailed ? (
              <div
                className="w-full h-full flex items-center justify-center bg-[#e0e7ff] text-[#0f2b7a] font-extrabold text-2xl select-none"
                aria-hidden="true"
              >
                {developer.initials}
              </div>
            ) : (
              <Image
                src={developer.imageSrc}
                alt={developer.name}
                fill
                sizes="(max-width: 640px) 112px, 128px"
                onError={() => setImgFailed(true)}
                className="object-cover object-top transition-transform duration-300 ease-out group-hover:scale-105"
              />
            )}
          </div>
        </div>
      </div>

      {/* 3. Developer Name with Staggered Letter-by-Letter Reveal */}
      <h2
        aria-label={developer.name}
        className="mt-5 text-lg sm:text-xl font-extrabold tracking-wide text-[#0f1f4b]"
      >
        <span aria-hidden="true">
          {nameChars.map((char, charIdx) => (
            <span
              key={`${developer.id}-c-${charIdx}`}
              style={
                isVisible
                  ? { animationDelay: `${baseDelay + 220 + charIdx * 22}ms` }
                  : undefined
              }
              className={isVisible ? "dev-char-reveal" : "opacity-0"}
            >
              {char === " " ? "\u00A0" : char}
            </span>
          ))}
        </span>
      </h2>

      {/* 4. Role Badge with Scale & Single Entrance Shine */}
      <div
        style={isVisible ? { animationDelay: `${baseDelay + 310}ms` } : undefined}
        className={cn(
          "relative overflow-hidden mt-2.5 inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-gradient-to-r from-[#0f2b7a] to-[#1e3a8a] text-white text-xs font-semibold shadow-sm",
          isVisible ? "dev-badge-reveal" : "opacity-0 scale-95"
        )}
      >
        {isVisible && (
          <span
            style={{ animationDelay: `${baseDelay + 420}ms` }}
            className="dev-badge-shine pointer-events-none absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-transparent via-amber-200/45 to-transparent"
            aria-hidden="true"
          />
        )}
        <Code2 className="w-3.5 h-3.5 text-amber-300 shrink-0 relative z-10" aria-hidden="true" />
        <span className="relative z-10">{developer.role}</span>
      </div>

      {/* 5. Department (slide from left), Separator (fade), Year (slide from right) */}
      <div className="mt-6 w-full pt-4 border-t border-[#1e3a8a]/10 flex items-center justify-center gap-5 text-left mt-auto">
        <div
          style={isVisible ? { animationDelay: `${baseDelay + 380}ms` } : undefined}
          className={cn(
            "flex items-center gap-2",
            isVisible ? "dev-slide-left" : "opacity-0"
          )}
        >
          <GraduationCap className="w-4 h-4 text-[#1e3a8a] shrink-0" aria-hidden="true" />
          <div>
            <p className="text-[10px] font-medium uppercase tracking-wider text-slate-500 leading-none">
              Department
            </p>
            <p className="text-xs sm:text-sm font-bold text-[#0f1f4b] mt-0.5">
              {developer.department}
            </p>
          </div>
        </div>

        <span
          style={isVisible ? { animationDelay: `${baseDelay + 420}ms` } : undefined}
          className={cn(
            "h-7 w-px bg-gradient-to-b from-transparent via-[#d97706]/45 to-transparent shrink-0",
            isVisible ? "dev-fade-in" : "opacity-0"
          )}
          aria-hidden="true"
        />

        <div
          style={isVisible ? { animationDelay: `${baseDelay + 440}ms` } : undefined}
          className={cn(
            "flex items-center gap-2",
            isVisible ? "dev-slide-right" : "opacity-0"
          )}
        >
          <Calendar className="w-4 h-4 text-[#1e3a8a] shrink-0" aria-hidden="true" />
          <div>
            <p className="text-[10px] font-medium uppercase tracking-wider text-slate-500 leading-none">
              Year
            </p>
            <p className="text-xs sm:text-sm font-bold text-[#0f1f4b] mt-0.5">
              {developer.academicYear}
            </p>
          </div>
        </div>
      </div>

      {/* Bottom Subtle Gold Accent Line */}
      <div
        style={isVisible ? { animationDelay: `${baseDelay + 500}ms` } : undefined}
        className={cn(
          "mt-4 h-0.5 w-14 rounded-full bg-gradient-to-r from-[#1e3a8a]/30 via-[#d97706]/70 to-[#1e3a8a]/30 group-hover:w-20 transition-all duration-300",
          isVisible ? "dev-accent-reveal" : "opacity-0"
        )}
        aria-hidden="true"
      />
    </article>
  );
}

export default DeveloperCard;
