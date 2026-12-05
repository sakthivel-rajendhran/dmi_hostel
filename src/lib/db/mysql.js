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
    process.env.DB_PASSWORD ?? (parsed ? decodeURIComponent(parsed.password) : "Sakthi@2004");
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
    connectionLimit: process.env.VERCEL ? 3 : 10,
    maxIdle: process.env.VERCEL ? 2 : 10,
    idleTimeout: 60000,
    queueLimit: 0,
    connectTimeout: 10000,
    enableKeepAlive: true,
    keepAliveInitialDelay: 0,
    ...(forceSsl
      ? {
          ssl: {
            minVersion: "TLSv1.2",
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

/**
 * Execute a query with parameters using connection pool
 */
export async function query(sql, params = []) {
  const p = getPool();
  const [results] = await p.execute(sql, params);
  return results;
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
