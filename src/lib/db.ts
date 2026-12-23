import { Pool, type PoolClient } from "pg";

// One pool per server instance. Kept on globalThis so dev reloads don't open more.
const globalDb = globalThis as { pool?: Pool };

export const db = (globalDb.pool ??= new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 5,
  connectionTimeoutMillis: 10_000,
}));

export type Db = Pick<PoolClient, "query">;

/** Runs `work` in one transaction. Any error undoes everything it did. */
export async function transaction<T>(work: (tx: Db) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query("begin");
    const result = await work(client);
    await client.query("commit");
    client.release();
    return result;
  } catch (error) {
    client.release(true); // closes the connection, so Postgres rolls back
    throw error;
  }
}
