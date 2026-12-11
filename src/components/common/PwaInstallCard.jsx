"use client";

import React, { useState } from "react";
import {
  Download,
  CheckCircle2,
  Smartphone,
  Share2,
  PlusSquare,
  MoreVertical,
  Monitor,
  Loader2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/Button.jsx";
import { Modal } from "@/components/ui/Modal.jsx";
import { usePwa } from "@/hooks/usePwa.js";
import { cn } from "@/lib/utils/cn.js";

function PlatformInstructionsBody({ platform }) {
  if (platform === "ios_safari") {
    return (
      <div className="space-y-4 pt-1 text-xs">
        <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
          Install DMI Hostel on your iPhone or iPad from Safari for quick home screen access:
        </p>
        <ol className="space-y-3 p-3.5 rounded-2xl bg-[#f6f0df]/60 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
          <li className="flex items-start gap-3">
            <span className="w-6 h-6 rounded-full bg-[#3446a5]/10 text-[#3446a5] dark:bg-[#3446a5]/30 dark:text-indigo-200 font-bold flex items-center justify-center shrink-0">
              1
            </span>
            <span className="text-slate-700 dark:text-slate-200 pt-0.5">
              Tap the <strong className="inline-flex items-center gap-1"><Share2 className="w-3.5 h-3.5 inline" aria-hidden="true" /> Share</strong> button in Safari.
            </span>
          </li>
          <li className="flex items-start gap-3">
            <span className="w-6 h-6 rounded-full bg-[#3446a5]/10 text-[#3446a5] dark:bg-[#3446a5]/30 dark:text-indigo-200 font-bold flex items-center justify-center shrink-0">
              2
            </span>
            <span className="text-slate-700 dark:text-slate-200 pt-0.5">
              Select <strong className="inline-flex items-center gap-1"><PlusSquare className="w-3.5 h-3.5 inline" aria-hidden="true" /> &ldquo;Add to Home Screen&rdquo;</strong>.
            </span>
          </li>
          <li className="flex items-start gap-3">
            <span className="w-6 h-6 rounded-full bg-[#3446a5]/10 text-[#3446a5] dark:bg-[#3446a5]/30 dark:text-indigo-200 font-bold flex items-center justify-center shrink-0">
              3
            </span>
            <span className="text-slate-700 dark:text-slate-200 pt-0.5">
              Confirm by tapping <strong>&ldquo;Add&rdquo;</strong>.
            </span>
          </li>
        </ol>
      </div>
    );
  }

  if (platform === "android_chrome") {
    return (
      <div className="space-y-4 pt-1 text-xs">
        <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
          If the automatic install prompt did not appear, install DMI Hostel from Android Chrome:
        </p>
        <ol className="space-y-3 p-3.5 rounded-2xl bg-[#f6f0df]/60 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
          <li className="flex items-start gap-3">
            <span className="w-6 h-6 rounded-full bg-[#3446a5]/10 text-[#3446a5] dark:bg-[#3446a5]/30 dark:text-indigo-200 font-bold flex items-center justify-center shrink-0">
              1
            </span>
            <span className="text-slate-700 dark:text-slate-200 pt-0.5">
              Tap the <strong className="inline-flex items-center gap-0.5"><MoreVertical className="w-3.5 h-3.5 inline" aria-hidden="true" /> More</strong> menu in the top-right corner of Chrome.
            </span>
          </li>
          <li className="flex items-start gap-3">
            <span className="w-6 h-6 rounded-full bg-[#3446a5]/10 text-[#3446a5] dark:bg-[#3446a5]/30 dark:text-indigo-200 font-bold flex items-center justify-center shrink-0">
              2
            </span>
            <span className="text-slate-700 dark:text-slate-200 pt-0.5">
              Select <strong>&ldquo;Add to Home screen&rdquo;</strong> or <strong>&ldquo;Install app&rdquo;</strong>.
            </span>
          </li>
          <li className="flex items-start gap-3">
            <span className="w-6 h-6 rounded-full bg-[#3446a5]/10 text-[#3446a5] dark:bg-[#3446a5]/30 dark:text-indigo-200 font-bold flex items-center justify-center shrink-0">
              3
            </span>
            <span className="text-slate-700 dark:text-slate-200 pt-0.5">
              Tap <strong>&ldquo;Install&rdquo;</strong> to add it to your home screen.
            </span>
          </li>
        </ol>
      </div>
    );
  }

  return (
    <div className="space-y-4 pt-1 text-xs">
      <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
        Install DMI Hostel from your desktop browser for direct home screen or taskbar access:
      </p>
      <ol className="space-y-3 p-3.5 rounded-2xl bg-[#f6f0df]/60 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
        <li className="flex items-start gap-3">
          <span className="w-6 h-6 rounded-full bg-[#3446a5]/10 text-[#3446a5] dark:bg-[#3446a5]/30 dark:text-indigo-200 font-bold flex items-center justify-center shrink-0">
            1
          </span>
          <span className="text-slate-700 dark:text-slate-200 pt-0.5">
            In <strong>Chrome</strong> or <strong>Edge</strong>, click the <strong className="inline-flex items-center gap-1"><Monitor className="w-3.5 h-3.5 inline" aria-hidden="true" /> Install</strong> icon in the address bar.
          </span>
        </li>
        <li className="flex items-start gap-3">
          <span className="w-6 h-6 rounded-full bg-[#3446a5]/10 text-[#3446a5] dark:bg-[#3446a5]/30 dark:text-indigo-200 font-bold flex items-center justify-center shrink-0">
            2
          </span>
          <span className="text-slate-700 dark:text-slate-200 pt-0.5">
            Or open the browser menu and choose <strong>&ldquo;Install DMI Hostel&rdquo;</strong> / <strong>&ldquo;Apps → Install this site as an app&rdquo;</strong>.
          </span>
        </li>
      </ol>
    </div>
  );
}

/**
 * Consistent PWA Install App card rendered inside each portal's Settings or Profile page.
 */
export function PwaInstallCard({ compact = false, className = "" }) {
  const { isInstalled, hasNativePrompt, platform, triggerInstall } = usePwa();
  const [isPrompting, setIsPrompting] = useState(false);
  const [isGuideModalOpen, setIsGuideModalOpen] = useState(false);

  const handleInstallClick = async () => {
    if (isInstalled || isPrompting) return;

    if (hasNativePrompt) {
      setIsPrompting(true);
      try {
        const res = await triggerInstall();
        if (res.outcome === "accepted") {
          toast.success("DMI Hostel App installed successfully.");
        } else if (res.outcome === "dismissed") {
          toast.info("Installation cancelled. You can install the app anytime from here.");
        } else {
          setIsGuideModalOpen(true);
        }
      } finally {
        setIsPrompting(false);
      }
      return;
    }

    setIsGuideModalOpen(true);
  };

  return (
    <>
      <section
        aria-label="Install DMI Hostel App"
        data-testid="pwa-install-card"
        className={cn(
          "bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 transition-shadow duration-200 hover:shadow-md",
          compact ? "p-4 sm:p-5" : "sm:rounded-3xl p-4 sm:p-6",
          className
        )}
      >
        <div className="flex items-start gap-3.5 min-w-0">
          <div
            className={cn(
              "w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border transition-colors",
              isInstalled
                ? "bg-emerald-50 text-emerald-600 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-400 dark:border-emerald-900"
                : "bg-[#f6f0df] text-[#3446a5] border-[#3446a5]/15 dark:bg-[#3446a5]/25 dark:text-indigo-200 dark:border-[#3446a5]/40"
            )}
          >
            {isInstalled ? (
              <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
            ) : (
              <Smartphone className="w-5 h-5" aria-hidden="true" />
            )}
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Install DMI Hostel App
              </h3>
              <span
                className={cn(
                  "inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider",
                  isInstalled
                    ? "bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800"
                    : "bg-[#3446a5]/10 text-[#3446a5] border border-[#3446a5]/15 dark:bg-[#3446a5]/30 dark:text-indigo-200 dark:border-[#3446a5]/40"
                )}
              >
                {isInstalled ? "Installed" : "PWA"}
              </span>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
              Install the DMI Hostel Management System on your device for a faster, convenient app-like experience.
            </p>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-1">
              Access your hostel portal directly from your home screen.
            </p>
          </div>
        </div>

        <div className="flex items-center sm:justify-end shrink-0">
          {isInstalled ? (
            <div
              data-testid="pwa-app-installed-badge"
              role="status"
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-bold w-full sm:w-auto"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>App Installed</span>
            </div>
          ) : (
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={isPrompting}
              loading={isPrompting}
              leftIcon={isPrompting ? Loader2 : Download}
              onClick={handleInstallClick}
              data-testid="pwa-install-app-btn"
              className="bg-[#3446a5] hover:bg-[#2a398a] active:scale-[0.98] text-white font-bold shadow-sm transition-all w-full sm:w-auto"
            >
              Install App
            </Button>
          )}
        </div>
      </section>

      <Modal
        isOpen={isGuideModalOpen}
        onClose={() => setIsGuideModalOpen(false)}
        title="Install DMI Hostel App"
        className="max-w-md w-full"
      >
        <div className="space-y-4">
          <PlatformInstructionsBody platform={platform} />
          <Button
            type="button"
            variant="primary"
            size="md"
            onClick={() => setIsGuideModalOpen(false)}
            className="w-full bg-[#3446a5] hover:bg-[#2a398a] text-white font-bold"
          >
            Got it
          </Button>
        </div>
      </Modal>
    </>
  );
}

export default PwaInstallCard;
