import { Pool } from "pg";

// One pool per server instance. Kept on globalThis so dev reloads don't open more.
const globalDb = globalThis as { pool?: Pool };

export const db = (globalDb.pool ??= new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 5,
  connectionTimeoutMillis: 10_000,
}));
