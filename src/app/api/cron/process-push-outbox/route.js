import { NextResponse } from "next/server";
import { processPushOutboxBatch } from "@/lib/server/webPush.js";

export const dynamic = "force-dynamic";

async function handleOutboxRun() {
  const result = await processPushOutboxBatch(50);
  return { ok: true, ...result };
}

export async function GET() {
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

export async function POST() {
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
