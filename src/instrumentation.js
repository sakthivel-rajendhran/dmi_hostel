/**
 * Next.js Server Instrumentation
 * Runs server-side initialization tasks when the Next.js process starts.
 */

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    console.log("[Instrumentation] Initializing server-side background tasks...");

    // Pre-warm MySQL/TiDB Cloud connection pool and notification schema
    import("@/lib/db/mysql.js")
      .then(({ warmupPool }) => warmupPool())
      .then((res) => {
        if (!res?.ok) {
          console.warn("[Instrumentation] MySQL pool warmup warning:", res?.code || res?.message);
        }
      })
      .catch(() => {});

    import("@/lib/server/notificationSchema.js")
      .then(({ ensureNotificationSchema }) => ensureNotificationSchema())
      .catch(() => {});

    const TWO_MINUTES = 2 * 60 * 1000;
    setInterval(async () => {
      try {
        const { processPushOutboxBatch } = await import("@/lib/server/webPush.js");
        await processPushOutboxBatch(25);
      } catch {
        // non-fatal background retry tick
      }
    }, TWO_MINUTES);
  }
}
