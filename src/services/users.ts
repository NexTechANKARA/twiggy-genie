import { createHash, randomBytes } from "node:crypto";
import { AREAS } from "@/lib/areas";
import { db, transaction, type Db } from "@/lib/db";
import { hashPassword, passwordMatches } from "@/lib/password";
import { RuleError } from "./errors";
import type { City, Diet } from "./rules";

export type User = {
  id: string;
  name: string | null;
  email: string | null;
  diet: Diet;
  allergens: string[];
  city: City;
  area: string | null;
  street: string | null;
  address: string;
  lat: number;
  lng: number;
  default_budget: number | null;
};

export type Profile = {
  name: string;
  diet: Diet;
  allergens: string[];
  city: City;
  area: string;
  street: string;
  default_budget: number | null;
};

const EVAL_TOKENS_EXPIRE = new Date("2027-02-01T00:00:00+05:30"); // judging needs them until 31 Jan
export const SESSION_DAYS = 30;
const ASSISTANT_DAYS = 60;

const daysFromNow = (days: number) => new Date(Date.now() + days * 86_400_000);
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** Creates a token for a user. Only its hash is stored, so it can't be shown again. */
async function issueToken(tx: Db, userId: string, kind: "eval" | "session" | "assistant", expiresAt: Date) {
  const token = `twg_${randomBytes(32).toString("base64url")}`;
  await tx.query("insert into api_tokens (token_hash, user_id, kind, expires_at) values ($1, $2, $3, $4)", [
    hashToken(token),
    userId,
    kind,
    expiresAt,
  ]);
  return token;
}

/** A new user with no login, delivered to the city centre. For automated tests and the guest button. */
export function createTemporaryUser(
  profile: { diet: Diet; allergens: string[]; city: City; budget: number | null },
  kind: "eval" | "session",
): Promise<string> {
  return transaction(async (tx) => {
    const { rows } = await tx.query(
      `insert into users (diet, allergens, city, address, lat, lng, default_budget)
       select $1, $2, $3, $3 || ' city centre', avg(lat), avg(lng), $4 from restaurants where city = $3
       returning id`,
      [profile.diet, profile.allergens, profile.city, profile.budget],
    );
    return issueToken(tx, rows[0].id, kind, kind === "eval" ? EVAL_TOKENS_EXPIRE : daysFromNow(SESSION_DAYS));
  });
}

export async function findUserByToken(token: string): Promise<{ user: User; expiresAt: Date } | null> {
  const { rows } = await db.query(
    `select u.id, u.name, u.email, u.diet, u.allergens, u.city, u.area, u.street, u.address, u.lat, u.lng,
            u.default_budget, t.expires_at
     from api_tokens t join users u on u.id = t.user_id
     where t.token_hash = $1 and t.expires_at > now()`,
    [hashToken(token)],
  );
  if (!rows[0]) return null;
  const { expires_at, ...user } = rows[0];
  return { user, expiresAt: expires_at };
}

const PROFILE_COLUMNS = "name, diet, allergens, city, area, street, address, lat, lng, default_budget";

/** The area must belong to the city; the input schema checks that. */
function profileValues(profile: Profile) {
  const [lat, lng] = AREAS[profile.city][profile.area];
  return [
    profile.name,
    profile.diet,
    profile.allergens,
    profile.city,
    profile.area,
    profile.street,
    `${profile.street}, ${profile.area}, ${profile.city}`,
    lat,
    lng,
    profile.default_budget,
  ];
}

/** Creates the account and signs it in. Returns the session token. */
export async function signUp(account: { email: string; password: string } & Profile): Promise<string> {
  const passwordHash = await hashPassword(account.password);
  return transaction(async (tx) => {
    const { rows } = await tx.query(
      `insert into users (${PROFILE_COLUMNS}, email, password_hash)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       on conflict (email) do nothing returning id`,
      [...profileValues(account), account.email, passwordHash],
    );
    if (!rows[0]) {
      throw new RuleError("EMAIL_TAKEN", "This email already has an account.", "Log in instead.");
    }
    return issueToken(tx, rows[0].id, "session", daysFromNow(SESSION_DAYS));
  });
}

// Checked when the email is unknown, so both cases take the same time and don't reveal who has an account.
const DUMMY_HASH = hashPassword(randomBytes(16).toString("hex"));

export async function logIn(email: string, password: string): Promise<string> {
  const { rows } = await db.query("select id, password_hash from users where email = $1", [email]);
  const matches = await passwordMatches(password, rows[0]?.password_hash ?? (await DUMMY_HASH));
  if (!rows[0] || !matches) {
    throw new RuleError("WRONG_LOGIN", "Wrong email or password.", "Check both and try again.");
  }
  return issueToken(db, rows[0].id, "session", daysFromNow(SESSION_DAYS));
}

export async function logOut(token: string) {
  await db.query("delete from api_tokens where token_hash = $1 and kind = 'session'", [hashToken(token)]);
}

export async function updateProfile(user: User, profile: Profile) {
  await db.query(`update users set (${PROFILE_COLUMNS}) = ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) where id = $11`, [
    ...profileValues(profile),
    user.id,
  ]);
}

/** A token for Claude, Cursor and others. Making a new one switches off the old one. */
export function createAssistantToken(user: User): Promise<string> {
  return transaction(async (tx) => {
    await tx.query("select 1 from users where id = $1 for update", [user.id]); // one at a time per user
    await tx.query("delete from api_tokens where user_id = $1 and kind = 'assistant'", [user.id]);
    return issueToken(tx, user.id, "assistant", daysFromNow(ASSISTANT_DAYS));
  });
}
