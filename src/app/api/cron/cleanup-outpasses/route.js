import crypto from "crypto";
import { NextResponse } from "next/server";
import { processPushOutboxBatch } from "@/lib/server/webPush.js";
import { expireUnusedOutpasses } from "@/lib/server/outpassExpiry.js";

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

async function runCronTasks() {
  const [expiredUnusedCount, pushOutbox] = await Promise.all([
    expireUnusedOutpasses(),
    processPushOutboxBatch(25),
  ]);
  return { ok: true, retentionDisabled: true, expiredUnusedCount, pushOutbox };
}

export async function GET(request) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ ok: false, message: "Unauthorized" }, { status: 401 });
  }
  try {
    const result = await runCronTasks();
    return NextResponse.json(result);
  } catch (err) {
    console.error("[API cron cleanup-outpasses] Error:", err);
    return NextResponse.json(
      { ok: false, message: err.message || "Failed to execute cron task." },
      { status: 500 }
    );
  }
}

export async function POST(request) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ ok: false, message: "Unauthorized" }, { status: 401 });
  }
  try {
    const result = await runCronTasks();
    return NextResponse.json(result);
  } catch (err) {
    console.error("[API cron cleanup-outpasses] Error:", err);
    return NextResponse.json(
      { ok: false, message: err.message || "Failed to execute cron task." },
      { status: 500 }
    );
  }
}
