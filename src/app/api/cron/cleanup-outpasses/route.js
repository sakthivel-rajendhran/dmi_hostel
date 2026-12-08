import { NextResponse } from "next/server";
import { runRetentionCleanup } from "@/lib/services/retentionService.js";
import { processPushOutboxBatch } from "@/lib/server/webPush.js";

async function runCronTasks() {
  const [retention, pushOutbox] = await Promise.all([
    runRetentionCleanup(),
    processPushOutboxBatch(25),
  ]);
  return { ...retention, pushOutbox };
}

export async function GET() {
  try {
    const result = await runCronTasks();
    return NextResponse.json(result);
  } catch (err) {
    console.error("[API cron cleanup-outpasses] Error:", err);
    return NextResponse.json(
      { ok: false, message: err.message || "Failed to execute outpass retention cleanup." },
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
      { ok: false, message: err.message || "Failed to execute outpass retention cleanup." },
      { status: 500 }
    );
  }
}
