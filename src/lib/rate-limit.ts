import { db } from "./db";

/** True while `key` has been used at most `max` times in the current minute or day. */
export async function underLimit(key: string, max: number, window: "minute" | "day" = "minute"): Promise<boolean> {
  const { rows } = await db.query(
    `insert into rate_limits (key, window_start, hits) values ($1, date_trunc($2, now()), 1)
     on conflict (key, window_start) do update set hits = rate_limits.hits + 1
     returning hits`,
    [`${window}:${key}`, window],
  );
  return rows[0].hits <= max;
}

/** Vercel sets this header itself, so callers can't fake it. */
export const callerIp = (request: Request) =>
  request.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "local";
