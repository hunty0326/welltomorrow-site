// Shared Azure SQL connection pool, reused across warm function invocations.
import sql from "mssql";

let poolPromise;

export function getPool() {
  if (!poolPromise) {
    const { AZURE_SQL_SERVER, AZURE_SQL_DATABASE, AZURE_SQL_USER, AZURE_SQL_PASSWORD } = process.env;
    if (!AZURE_SQL_SERVER || !AZURE_SQL_DATABASE || !AZURE_SQL_USER || !AZURE_SQL_PASSWORD) {
      throw new Error("Database environment variables are not set");
    }
    poolPromise = new sql.ConnectionPool({
      server: AZURE_SQL_SERVER,
      database: AZURE_SQL_DATABASE,
      user: AZURE_SQL_USER,
      password: AZURE_SQL_PASSWORD,
      options: { encrypt: true, trustServerCertificate: false },
      pool: { max: 5, min: 0, idleTimeoutMillis: 30000 },
      connectionTimeout: 15000,
      requestTimeout: 10000,
    })
      .connect()
      .catch((err) => {
        poolPromise = undefined; // retry on next request
        throw err;
      });
  }
  return poolPromise;
}

export { sql };

// Same normalisation the site uses everywhere: "da29-00020b" -> "DA2900020B"
export const normKey = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

export function json(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...extra },
  });
}
