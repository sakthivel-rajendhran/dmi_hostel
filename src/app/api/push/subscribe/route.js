import { NextResponse } from "next/server";
import { verifyServerSession } from "@/lib/auth/session.js";
import {
  getPushSubscriptionStatus,
  getVapidPublicKey,
  isValidPushEndpoint,
  savePushSubscription,
} from "@/lib/server/webPush.js";

export const dynamic = "force-dynamic";

export async function GET(request) {
  try {
    const verification = await verifyServerSession(request);
    if (!verification.ok) {
      return NextResponse.json(
        { ok: false, code: verification.code, message: verification.message },
        { status: verification.status }
      );
    }
    const sessionUser = verification.session;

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
    const verification = await verifyServerSession(request);
    if (!verification.ok) {
      return NextResponse.json(
        { ok: false, code: verification.code, message: "You must be logged in to enable notifications." },
        { status: verification.status }
      );
    }
    const sessionUser = verification.session;

    const body = await request.json();
    const subscription = body?.subscription || body;

    if (
      !subscription?.endpoint ||
      !isValidPushEndpoint(subscription.endpoint) ||
      !subscription?.keys?.p256dh ||
      !subscription?.keys?.auth
    ) {
      return NextResponse.json(
        { ok: false, code: "INVALID_SUBSCRIPTION", message: "Invalid browser push subscription payload (HTTPS endpoint required)." },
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
