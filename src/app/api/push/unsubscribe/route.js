import { NextResponse } from "next/server";
import { verifyServerSession } from "@/lib/auth/session.js";
import { getPushSubscriptionStatus, removePushSubscription } from "@/lib/server/webPush.js";

export const dynamic = "force-dynamic";

async function handleUnsubscribe(request) {
  try {
    const verification = await verifyServerSession(request);
    if (!verification.ok) {
      return NextResponse.json(
        { ok: false, code: verification.code, message: verification.message },
        { status: verification.status }
      );
    }
    const sessionUser = verification.session;

    let endpoint = "";
    let disablePreference = false;
    try {
      const body = await request.json();
      endpoint = body?.endpoint ? String(body.endpoint).trim() : "";
      disablePreference = Boolean(body?.disablePreference);
    } catch {
      // Optional body on DELETE
    }

    await removePushSubscription({
      userId: sessionUser.id,
      studentId: sessionUser.studentId || sessionUser.id,
      endpoint,
      disablePreference,
    });

    const status = await getPushSubscriptionStatus({
      userId: sessionUser.id,
      studentId: sessionUser.studentId || sessionUser.id,
    });

    return NextResponse.json({
      ok: true,
      message: "Push notifications disabled on this device.",
      data: status,
    });
  } catch (err) {
    console.error("[API push/unsubscribe] Error:", err);
    return NextResponse.json(
      { ok: false, message: err.message || "Failed to remove push subscription." },
      { status: 500 }
    );
  }
}

export async function POST(request) {
  return handleUnsubscribe(request);
}

export async function DELETE(request) {
  return handleUnsubscribe(request);
}
