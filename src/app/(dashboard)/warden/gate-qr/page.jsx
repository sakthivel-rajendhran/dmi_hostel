"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import Image from "next/image";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import {
  Printer,
  ExternalLink,
  Download,
  ShieldCheck,
  MapPin,
} from "lucide-react";
import { WORKFLOW_CONFIG } from "@/config/workflow.js";
import { gateService } from "@/lib/services/gateService.js";
import { Button } from "@/components/ui/Button.jsx";
import { PageHeader } from "@/components/ui/PageHeader.jsx";
import { Card } from "@/components/ui/Card.jsx";

export default function WardenGateQrPage() {
  const gates = WORKFLOW_CONFIG.gates || [
    { id: "MAIN", name: "Main Campus Gate", lat: 12.845, lng: 79.95 },
  ];
  const [selectedGateId] = useState(gates[0]?.id || "MAIN");
  const [gateQrData, setGateQrData] = useState(null);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);

  const selectedGate = gates.find((g) => g.id === selectedGateId) || gates[0];

  useEffect(() => {
    let mounted = true;
    gateService
      .getGateQr(selectedGateId)
      .then((res) => {
        if (!mounted) return;
        if (res.ok) {
          setGateQrData(res.data);
        } else {
          toast.error("Failed to load gate QR code.");
        }
      })
      .catch(() => {
        if (mounted) toast.error("Error loading gate QR code.");
      });
    return () => {
      mounted = false;
    };
  }, [selectedGateId]);

  const handleDownloadPdf = async () => {
    if (isDownloadingPdf) return;
    setIsDownloadingPdf(true);
    const toastId = toast.loading("Generating Gate QR Poster PDF...");
    try {
      const res = await fetch(
        `/api/warden/gate-qr/pdf?gate=${encodeURIComponent(selectedGateId)}`,
        {
          method: "GET",
          credentials: "include",
        }
      );

      if (res.status === 401 || res.status === 403) {
        toast.error("Authentication failed. Please sign in as an authorized Warden.", {
          id: toastId,
        });
        return;
      }

      const contentType = String(res.headers.get("content-type") || "").toLowerCase();
      if (!res.ok || !contentType.includes("application/pdf")) {
        const errJson = contentType.includes("application/json")
          ? await res.json().catch(() => ({}))
          : {};
        toast.error(errJson?.message || "Failed to generate PDF.", { id: toastId });
        return;
      }

      const blob = await res.blob();
      if (!blob || blob.size === 0) {
        toast.error("PDF generation returned an empty file.", { id: toastId });
        return;
      }

      const pdfBlob = new Blob([blob], { type: "application/pdf" });
      const disposition = res.headers.get("content-disposition") || "";
      const match = disposition.match(/filename="?([^"]+)"?/i);
      const filename = match?.[1] || "DMI_College_Gate_QR_Poster.pdf";

      const url = window.URL.createObjectURL(pdfBlob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => window.URL.revokeObjectURL(url), 1500);

      toast.success("Gate QR Poster PDF downloaded.", { id: toastId });
    } catch {
      toast.error("Failed to download Gate QR Poster PDF.", { id: toastId });
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <>
      <style jsx global>{`
        @page {
          size: A4 landscape;
          margin: 0;
        }

        @media print {
          html,
          body {
            margin: 0 !important;
            padding: 0 !important;
            width: 297mm !important;
            height: 210mm !important;
            max-width: 297mm !important;
            max-height: 210mm !important;
            background: #ffffff !important;
            color: #000000 !important;
            overflow: hidden !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }

          header,
          aside,
          nav,
          footer,
          .print\\:hidden {
            display: none !important;
          }

          main,
          #__next,
          body > div {
            margin: 0 !important;
            padding: 0 !important;
            width: 297mm !important;
            height: 210mm !important;
            max-width: 297mm !important;
            max-height: 210mm !important;
            overflow: hidden !important;
            border: none !important;
            box-shadow: none !important;
            background: #ffffff !important;
          }

          .gate-qr-print-wrapper {
            position: fixed !important;
            top: 0 !important;
            left: 0 !important;
            width: 297mm !important;
            height: 210mm !important;
            max-width: 297mm !important;
            max-height: 210mm !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            box-shadow: none !important;
            border: none !important;
            display: flex !important;
            align-items: center !important;
            justify-content: center !important;
            page-break-before: avoid !important;
            page-break-after: avoid !important;
            page-break-inside: avoid !important;
            break-before: avoid !important;
            break-after: avoid !important;
            break-inside: avoid !important;
            overflow: hidden !important;
            z-index: 999999 !important;
          }

          .gate-qr-poster {
            width: 297mm !important;
            height: 210mm !important;
            max-width: 297mm !important;
            max-height: 210mm !important;
            margin: 0 !important;
            padding: 16mm 20mm !important;
            box-sizing: border-box !important;
            border: none !important;
            border-radius: 0 !important;
            box-shadow: none !important;
            background: #ffffff !important;
            display: flex !important;
            flex-direction: column !important;
            align-items: center !important;
            justify-content: center !important;
            page-break-inside: avoid !important;
            page-break-after: avoid !important;
            break-inside: avoid !important;
            break-after: avoid !important;
            overflow: hidden !important;
          }

          .gate-qr-poster h1 {
            color: #000000 !important;
            font-size: 26pt !important;
            margin-bottom: 8mm !important;
          }

          .gate-qr-poster img {
            max-width: 80px !important;
            max-height: 80px !important;
          }

          .gate-qr-poster svg {
            width: 105mm !important;
            height: 105mm !important;
            max-width: 105mm !important;
            max-height: 105mm !important;
          }
        }
      `}</style>

      <div className="space-y-6 pb-8">
        <div className="print:hidden">
          <PageHeader
            title="Gate QR Poster Management"
            description="Permanent campus gate QR poster for student check-in and check-out."
            action={
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
                <Link
                  href={`/gate?gate=${selectedGateId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex w-full sm:w-auto"
                >
                  <Button
                    variant="outline"
                    size="sm"
                    leftIcon={ExternalLink}
                    className="w-full sm:w-auto justify-center"
                  >
                    Live Gate Display
                  </Button>
                </Link>

                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  leftIcon={Download}
                  isLoading={isDownloadingPdf}
                  disabled={isDownloadingPdf || !gateQrData?.payload}
                  onClick={handleDownloadPdf}
                  className="w-full sm:w-auto justify-center"
                >
                  Download PDF
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  leftIcon={Printer}
                  onClick={handlePrint}
                  className="w-full sm:w-auto justify-center"
                >
                  Print Poster
                </Button>
              </div>
            }
          />
        </div>

        <div className="print:hidden flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 dark:bg-slate-800 px-3 py-1 font-semibold text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700">
            <MapPin className="h-3.5 w-3.5" />
            {selectedGate?.name || "Main Campus Gate"}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 px-3 py-1 font-semibold text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60">
            <ShieldCheck className="h-3.5 w-3.5" />
            {gateQrData?.payload ? "Permanent Gate QR Active" : "Loading QR..."}
          </span>
        </div>

        {/* Printable / Preview Gate QR Poster Card */}
        <div className="gate-qr-print-wrapper">
          <Card className="gate-qr-poster max-w-2xl mx-auto p-6 sm:p-10 flex flex-col items-center justify-center text-center">
            <div className="relative w-16 h-16 sm:w-20 sm:h-20 mb-3 shrink-0">
              <Image
                src="/images/dmi-foundations-logo.png"
                alt="DMI College Logo"
                fill
                className="object-contain"
                priority
              />
            </div>

            <h1 className="text-xl sm:text-2xl lg:text-3xl font-black uppercase tracking-tight text-slate-900 dark:text-slate-100 leading-tight mb-2">
              DMI COLLEGE OF ENGINEERING
            </h1>

            <p className="text-xs font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400 mb-6 print:hidden">
              {selectedGate?.name || "Main Campus Gate"}
            </p>

            <div className="bg-white p-3 rounded-2xl border border-slate-200 inline-block max-w-full overflow-hidden">
              {gateQrData?.payload ? (
                <QRCodeSVG
                  value={gateQrData.payload}
                  size={320}
                  level="H"
                  marginSize={2}
                  className="mx-auto max-w-full h-auto w-auto aspect-square max-h-[320px]"
                />
              ) : (
                <div className="w-[240px] sm:w-[320px] h-[240px] sm:h-[320px] flex items-center justify-center text-slate-400 text-sm font-semibold">
                  Loading Gate QR Code...
                </div>
              )}
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
