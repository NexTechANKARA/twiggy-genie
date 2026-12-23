import { createHash, randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import type { City, Diet } from "./rules";

export type User = {
  id: string;
  diet: Diet;
  allergens: string[];
  city: City;
  address: string;
  lat: number;
  lng: number;
  default_budget: number | null;
};

const EVAL_TOKENS_EXPIRE = new Date("2027-02-01T00:00:00+05:30"); // judging needs them until 31 Jan

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** A new user for automated tests, delivered to the city centre. Returns their bearer token. */
export async function createEvalUser(profile: {
  diet: Diet;
  allergens: string[];
  city: City;
  budget: number | null;
}): Promise<string> {
  const token = `twg_${randomBytes(32).toString("base64url")}`;
  await db.query(
    `with new_user as (
       insert into users (diet, allergens, city, address, lat, lng, default_budget)
       select $1, $2, $3, $3 || ' city centre', avg(lat), avg(lng), $4
       from restaurants where city = $3
       returning id
     )
     insert into api_tokens (token_hash, user_id, expires_at) select $5, id, $6 from new_user`,
    [profile.diet, profile.allergens, profile.city, profile.budget, hashToken(token), EVAL_TOKENS_EXPIRE],
  );
  return token;
}

export async function findUserByToken(token: string): Promise<{ user: User; expiresAt: Date } | null> {
  const { rows } = await db.query(
    `select u.id, u.diet, u.allergens, u.city, u.address, u.lat, u.lng, u.default_budget, t.expires_at
     from api_tokens t join users u on u.id = t.user_id
     where t.token_hash = $1 and t.expires_at > now()`,
    [hashToken(token)],
  );
  if (!rows[0]) return null;
  const { expires_at, ...user } = rows[0];
  return { user, expiresAt: expires_at };
}
