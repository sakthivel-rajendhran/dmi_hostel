import { NextResponse } from "next/server";
import { getPushSubscriptionStatus, removePushSubscription } from "@/lib/server/webPush.js";

export const dynamic = "force-dynamic";

function getSessionUser(request) {
  const sessionCookie = request.cookies.get("dmi_session")?.value;
  if (!sessionCookie) return null;
  try {
    return JSON.parse(sessionCookie);
  } catch {
    return null;
  }
}

async function handleUnsubscribe(request) {
  try {
    const sessionUser = getSessionUser(request);
    if (!sessionUser?.id) {
      return NextResponse.json(
        { ok: false, code: "UNAUTHENTICATED", message: "Authentication required." },
        { status: 401 }
      );
    }

    let endpoint = "";
    try {
      const body = await request.json();
      endpoint = body?.endpoint ? String(body.endpoint).trim() : "";
    } catch {
      // Optional body on DELETE
    }

    await removePushSubscription({
      userId: sessionUser.id,
      studentId: sessionUser.studentId || sessionUser.id,
      endpoint,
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
