import { db } from "./db";

/** True while `key` has been used at most `max` times in the current minute. */
export async function underLimit(key: string, max: number): Promise<boolean> {
  const { rows } = await db.query(
    `insert into rate_limits (key, window_start, hits) values ($1, date_trunc('minute', now()), 1)
     on conflict (key, window_start) do update set hits = rate_limits.hits + 1
     returning hits`,
    [key],
  );
  return rows[0].hits <= max;
}
