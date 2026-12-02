import { Pool, PoolClient, QueryResult, QueryResultRow } from "pg";

declare global {
  var __triagesyncPool: Pool | undefined;
}

function createPool(): Pool {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL environment variable is not configured.");
  }

  const p = new Pool({
    connectionString,
    max: 15,
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 25_000,
    keepAlive: true,
    ssl: connectionString.includes("localhost")
      ? false
      : { rejectUnauthorized: false },
  });

  p.on("error", (err) => {
    console.error("PostgreSQL pool idle client error:", err.message);
  });

  return p;
}

export const pool: Pool = globalThis.__triagesyncPool ?? createPool();

if (process.env.NODE_ENV !== "production") {
  globalThis.__triagesyncPool = pool;
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[]
): Promise<QueryResult<T>> {
  return pool.query<T>(text, params);
}

export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
