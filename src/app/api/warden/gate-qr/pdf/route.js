import { NextResponse } from "next/server";
import { getAuthenticatedWarden } from "@/lib/auth/wardenSession.js";
import { generateDynamicGateQr } from "@/lib/server/gateTokenEngine.js";
import { buildGateQrPosterPdf } from "@/lib/server/gatePosterPdf.js";

export const dynamic = "force-dynamic";

export async function GET(request) {
  try {
    const auth = await getAuthenticatedWarden(request);
    if (auth.error) return auth.error;

    const { searchParams } = new URL(request.url);
    const gateId = (searchParams.get("gate") || "MAIN").toUpperCase();

    // Never rotate on PDF download — reuse the persistent active token
    const qrData = await generateDynamicGateQr(gateId, false);
    if (!qrData?.token) {
      return NextResponse.json(
        { ok: false, message: "Permanent Gate QR token unavailable." },
        { status: 500 }
      );
    }

    const pdfBuffer = buildGateQrPosterPdf({
      token: qrData.token,
      collegeName: "DMI COLLEGE OF ENGINEERING",
    });

    return new NextResponse(pdfBuffer, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="DMI_College_Gate_QR_Poster.pdf"',
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("[API GET /api/warden/gate-qr/pdf] Error:", err?.code, err?.message);
    return NextResponse.json(
      { ok: false, message: "Failed to generate Gate QR Poster PDF." },
      { status: 500 }
    );
  }
}
