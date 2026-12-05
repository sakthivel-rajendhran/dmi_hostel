"use client";

import React, { useState } from "react";
import { Download, Share2, PlusSquare, X } from "lucide-react";
import { Button } from "@/components/ui/Button.jsx";
import { Modal } from "@/components/ui/Modal.jsx";
import { usePwa } from "@/hooks/usePwa.js";

export function PwaInstallPrompt() {
  const { isInstallable, isInstalled, isIOS, isDismissed, promptInstall, dismissInstall } = usePwa();
  const [isIosModalOpen, setIsIosModalOpen] = useState(false);

  // Do not render if already installed, dismissed this session, or unsupported
  if (isInstalled || isDismissed || (!isInstallable && !isIOS)) {
    return null;
  }

  return (
    <>
      <div
        role="region"
        aria-label="Install DMI Hostel App"
        className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-5 sm:w-96 z-50 rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200 dark:border-slate-700/80 shadow-xl p-3.5 flex items-center justify-between gap-3"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-sm">
            <Download className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold text-slate-900 dark:text-white leading-snug">
              Install DMI Hostel App for quick access.
            </p>
            {isIOS && !isInstallable && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Tap Share, then Add to Home Screen.
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isInstallable ? (
            <Button
              size="sm"
              variant="primary"
              onClick={promptInstall}
              className="text-xs font-bold px-3 py-1.5 h-8"
            >
              Install
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setIsIosModalOpen(true)}
              className="text-xs font-semibold px-2.5 py-1.5 h-8"
            >
              How to Add
            </Button>
          )}
          <button
            type="button"
            onClick={dismissInstall}
            aria-label="Dismiss install notification"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* iOS Add to Home Screen Instructions Modal */}
      {isIOS && (
        <Modal
          isOpen={isIosModalOpen}
          onClose={() => setIsIosModalOpen(false)}
          title="Add DMI Hostel to Home Screen"
        >
          <div className="space-y-4 pt-1 text-xs">
            <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
              Install DMI Hostel on your iPhone or iPad for quick access from your Home Screen:
            </p>

            <div className="space-y-3 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-white/10">
              <div className="flex items-start gap-3">
                <div className="w-6 h-6 rounded-full bg-indigo-100 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-400 font-bold flex items-center justify-center shrink-0">
                  1
                </div>
                <div className="text-slate-700 dark:text-slate-200">
                  Tap the <strong className="inline-flex items-center gap-1"><Share2 className="w-3.5 h-3.5 inline" /> Share</strong> icon at the bottom of Safari.
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-6 h-6 rounded-full bg-indigo-100 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-400 font-bold flex items-center justify-center shrink-0">
                  2
                </div>
                <div className="text-slate-700 dark:text-slate-200">
                  Scroll and tap <strong className="inline-flex items-center gap-1"><PlusSquare className="w-3.5 h-3.5 inline" /> Add to Home Screen</strong>.
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-6 h-6 rounded-full bg-indigo-100 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-400 font-bold flex items-center justify-center shrink-0">
                  3
                </div>
                <div className="text-slate-700 dark:text-slate-200">
                  Tap <strong>Add</strong> in the top right corner.
                </div>
              </div>
            </div>

            <Button
              variant="primary"
              size="md"
              onClick={() => setIsIosModalOpen(false)}
              className="w-full font-bold"
            >
              Got it
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}

export default PwaInstallPrompt;
