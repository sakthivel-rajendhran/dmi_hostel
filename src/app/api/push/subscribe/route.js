import { NextResponse } from "next/server";
import {
  getPushSubscriptionStatus,
  getVapidPublicKey,
  savePushSubscription,
} from "@/lib/server/webPush.js";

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

export async function GET(request) {
  try {
    const sessionUser = getSessionUser(request);
    if (!sessionUser?.id) {
      return NextResponse.json(
        { ok: false, code: "UNAUTHENTICATED", message: "Authentication required." },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(request.url);
    const endpoint = searchParams.get("endpoint") || "";

    const status = await getPushSubscriptionStatus({
      userId: sessionUser.id,
      studentId: sessionUser.studentId || sessionUser.id,
      endpoint,
    });

    return NextResponse.json({
      ok: true,
      data: status,
      publicKey: getVapidPublicKey(),
    });
  } catch (err) {
    console.error("[API push/subscribe GET] Error:", err);
    return NextResponse.json(
      { ok: false, message: err.message || "Failed to fetch push notification status." },
      { status: 500 }
    );
  }
}

export async function POST(request) {
  try {
    const sessionUser = getSessionUser(request);
    if (!sessionUser?.id) {
      return NextResponse.json(
        { ok: false, code: "UNAUTHENTICATED", message: "You must be logged in to enable notifications." },
        { status: 401 }
      );
    }

    const body = await request.json();
    const subscription = body?.subscription || body;

    if (!subscription?.endpoint || !subscription?.keys?.p256dh || !subscription?.keys?.auth) {
      return NextResponse.json(
        { ok: false, code: "INVALID_SUBSCRIPTION", message: "Invalid browser push subscription payload." },
        { status: 400 }
      );
    }

    const userAgent = request.headers.get("user-agent") || "";
    const result = await savePushSubscription({
      userId: sessionUser.id,
      studentId: sessionUser.studentId || sessionUser.id,
      role: sessionUser.role || "student",
      subscription,
      userAgent,
    });

    const status = await getPushSubscriptionStatus({
      userId: sessionUser.id,
      studentId: sessionUser.studentId || sessionUser.id,
      endpoint: subscription.endpoint,
    });

    return NextResponse.json({
      ok: true,
      message: "Push notifications enabled on this device.",
      data: { ...result, ...status },
    });
  } catch (err) {
    console.error("[API push/subscribe POST] Error:", err);
    return NextResponse.json(
      { ok: false, message: err.message || "Failed to save push subscription." },
      { status: 500 }
    );
  }
}
