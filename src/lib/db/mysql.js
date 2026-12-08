import mysql from "mysql2/promise";

function buildDbConfig() {
  const urlString = process.env.DATABASE_URL || process.env.MYSQL_URL || "";
  let parsed = null;

  if (urlString && !process.env.DB_HOST) {
    try {
      parsed = new URL(urlString);
    } catch {
      parsed = null;
    }
  }

  const host = process.env.DB_HOST || parsed?.hostname || "127.0.0.1";
  const port = Number(process.env.DB_PORT || parsed?.port || 3306);
  const user = process.env.DB_USER || (parsed ? decodeURIComponent(parsed.username) : "root");
  const password =
    process.env.DB_PASSWORD ?? (parsed ? decodeURIComponent(parsed.password) : "");
  const database =
    process.env.DB_NAME || (parsed?.pathname ? parsed.pathname.replace(/^\//, "") : "hostel_management");

  const isLocalHost = host === "127.0.0.1" || host === "localhost";
  const sslParam = parsed?.searchParams?.get("ssl") || parsed?.searchParams?.get("sslmode") || "";
  const forceSsl =
    process.env.DB_SSL === "true" ||
    sslParam.toLowerCase() === "true" ||
    sslParam.toLowerCase().includes("require") ||
    (!isLocalHost && process.env.DB_SSL !== "false");

  return {
    host,
    port,
    user,
    password,
    database,
    waitForConnections: true,
    connectionLimit: process.env.VERCEL ? 5 : 8,
    maxIdle: process.env.VERCEL ? 3 : 4,
    idleTimeout: 15000,
    queueLimit: 0,
    connectTimeout: 10000,
    enableKeepAlive: true,
    keepAliveInitialDelay: 5000,
    ...(forceSsl
      ? {
          ssl: {
            minVersion: "TLSv1.2",
            ...(isLocalHost ? {} : { servername: host }),
            rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED === "true",
          },
        }
      : {}),
  };
}

export function getPool() {
  if (!globalThis.__dmiMysqlPool) {
    globalThis.__dmiMysqlPool = mysql.createPool(buildDbConfig());
  }
  return globalThis.__dmiMysqlPool;
}

const TRANSIENT_DB_ERRORS = new Set([
  "HANDSHAKE_SSL_ERROR",
  "ECONNRESET",
  "ETIMEDOUT",
  "PROTOCOL_CONNECTION_LOST",
  "PROTOCOL_ENQUEUE_AFTER_FATAL_ERROR",
  "EPIPE",
  "ECONNREFUSED",
  "ER_NET_READ_INTERRUPTED",
  "ER_NET_WRITE_INTERRUPTED",
]);

function isReadOnlySql(sql) {
  const normalized = String(sql || "")
    .replace(/^\s*(?:\/\*[\s\S]*?\*\/\s*|--[^\n]*\n\s*)*/g, "")
    .trimStart()
    .toUpperCase();
  return (
    normalized.startsWith("SELECT ") ||
    normalized.startsWith("SHOW ") ||
    normalized.startsWith("EXPLAIN ") ||
    normalized.startsWith("DESCRIBE ")
  );
}

const MAX_READ_RETRIES = 3;

/**
 * Execute a parameterized SQL query using the connection pool.
 * Retries up to 2 times with short backoff ONLY for read-only queries on transient socket/connect drops.
 * Never retries non-idempotent mutations (INSERT/UPDATE/DELETE) to prevent duplicate writes.
 */
export async function query(sql, params = []) {
  const p = getPool();
  const canRetry = isReadOnlySql(sql);
  let attempt = 0;

  while (true) {
    try {
      const [results] = await p.execute(sql, params);
      return results;
    } catch (err) {
      if (canRetry && TRANSIENT_DB_ERRORS.has(err?.code) && attempt < MAX_READ_RETRIES) {
        attempt += 1;
        await new Promise((r) => setTimeout(r, attempt * 150));
        continue;
      }
      throw err;
    }
  }
}

/**
 * Warm up the MySQL connection pool during server startup so first-login requests
 * do not pay cold TLS handshake latency or initial connection timeouts.
 */
export async function warmupPool() {
  if (globalThis.__dmiMysqlWarmed) return { ok: true, cached: true };
  try {
    await query("SELECT 1 AS ok");
    globalThis.__dmiMysqlWarmed = true;
    return { ok: true };
  } catch (err) {
    return { ok: false, code: err?.code || "WARMUP_ERROR", message: err?.message };
  }
}

/**
 * Run a callback inside a MySQL transaction with guaranteed connection release.
 * If beginTransaction() fails on a stale pooled socket before any SQL executes,
 * discards the dead socket and opens a fresh connection once.
 */
export async function withTransaction(fn) {
  const p = getPool();
  let conn = await p.getConnection();
  try {
    try {
      await conn.beginTransaction();
    } catch (beginErr) {
      if (TRANSIENT_DB_ERRORS.has(beginErr?.code)) {
        try {
          conn.destroy();
        } catch {}
        conn = await p.getConnection();
        await conn.beginTransaction();
      } else {
        throw beginErr;
      }
    }
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    try {
      await conn.rollback();
    } catch {
      // Ignore rollback errors after failed transaction
    }
    throw err;
  } finally {
    conn.release();
  }
}

/**
 * Test database connectivity
 */
export async function testConnection() {
  try {
    const p = getPool();
    const [rows] = await p.query("SELECT 1 AS connected");
    return { ok: true, connected: rows[0]?.connected === 1 };
  } catch (error) {
    return {
      ok: false,
      code: error.code || "DB_CONNECTION_ERROR",
      message: error.message,
    };
  }
}

const mysqlDb = {
  getPool,
  query,
  testConnection,
};

export default mysqlDb;
