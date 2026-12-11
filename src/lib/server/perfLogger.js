import crypto from "crypto";

/**
 * Lightweight, secret-free API performance tracker.
 * Records endpoint, HTTP status, total duration, DB duration, and correlation ID.
 * Never logs passwords, tokens, session cookies, or sensitive student data.
 */
export function createPerfTracker(endpoint) {
  const correlationId = `REQ-${crypto.randomBytes(4).toString("hex")}`;
  const startedAt = performance.now();
  let dbDurationMs = 0;

  return {
    correlationId,
    async trackDb(fn) {
      const t0 = performance.now();
      try {
        return await fn();
      } finally {
        dbDurationMs += performance.now() - t0;
      }
    },
    finish(response, extra = {}) {
      const totalMs = Math.round(performance.now() - startedAt);
      const dbMs = Math.round(dbDurationMs);
      const status = response?.status || 200;

      if (response?.headers) {
        response.headers.set("X-Request-Id", correlationId);
        response.headers.set("X-Response-Time", `${totalMs}ms`);
        response.headers.set("X-DB-Time", `${dbMs}ms`);
      }

      if (totalMs > 1500 || process.env.PERF_LOG_ALL === "true") {
        console.info(
          `[Perf] ${endpoint} status=${status} totalMs=${totalMs} dbMs=${dbMs} id=${correlationId}`,
          extra
        );
      }

      return response;
    },
  };
}
