import { NextResponse } from "next/server";
import {
  parseSessionCookie,
  revokeSessionById,
  clearSessionCookies,
} from "@/lib/auth/session.js";

export async function POST(request) {
  try {
    const parsed = parseSessionCookie(request);
    if (parsed?.sid) {
      await revokeSessionById(parsed.sid);
    }

    const response = NextResponse.json({
      ok: true,
      message: "Signed out successfully.",
    });
    clearSessionCookies(response, request);
    return response;
  } catch (err) {
    console.error("[API POST /api/auth/logout] Error:", err?.code, err?.message);
    const response = NextResponse.json({ ok: true, message: "Signed out." });
    clearSessionCookies(response, request);
    return response;
  }
}
