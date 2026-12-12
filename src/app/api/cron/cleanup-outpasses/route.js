import { NextResponse } from "next/server";
import { processPushOutboxBatch } from "@/lib/server/webPush.js";

async function runCronTasks() {
  const pushOutbox = await processPushOutboxBatch(25);
  return { ok: true, retentionDisabled: true, pushOutbox };
}

export async function GET() {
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

export async function POST() {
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
