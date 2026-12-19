import crypto from "crypto";
import { NextResponse } from "next/server";
import { processPushOutboxBatch } from "@/lib/server/webPush.js";

export const dynamic = "force-dynamic";

function isAuthorizedCronRequest(request) {
  const secret = (process.env.CRON_SECRET || "").trim();
  if (!secret) {
    return process.env.NODE_ENV !== "production";
  }
  const authHeader = request.headers.get("authorization") || "";
  const expected = `Bearer ${secret}`;
  const a = Buffer.from(authHeader);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function handleOutboxRun() {
  const result = await processPushOutboxBatch(50);
  return { ok: true, ...result };
}

export async function GET(request) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ ok: false, message: "Unauthorized" }, { status: 401 });
  }
  try {
    return NextResponse.json(await handleOutboxRun());
  } catch (err) {
    console.error("[API cron process-push-outbox] Error:", err);
    return NextResponse.json(
      { ok: false, message: err?.message || "Failed to process push delivery outbox." },
      { status: 500 }
    );
  }
}

export async function POST(request) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ ok: false, message: "Unauthorized" }, { status: 401 });
  }
  try {
    return NextResponse.json(await handleOutboxRun());
  } catch (err) {
    console.error("[API cron process-push-outbox] Error:", err);
    return NextResponse.json(
      { ok: false, message: err?.message || "Failed to process push delivery outbox." },
      { status: 500 }
    );
  }
}
