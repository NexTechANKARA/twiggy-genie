import { cookies } from "next/headers";
import { findUserByToken, SESSION_DAYS, type User } from "@/services/users";

const COOKIE = "twiggy_session";

export const sessionToken = async () => (await cookies()).get(COOKIE)?.value;

export async function currentUser(): Promise<User | null> {
  const token = await sessionToken();
  return token ? ((await findUserByToken(token))?.user ?? null) : null;
}

/** httpOnly keeps scripts from reading it; lax stops other sites from sending it with a POST. */
export async function startSession(token: string) {
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: SESSION_DAYS * 86_400,
  });
}

export const endSession = async () => (await cookies()).delete(COOKIE);
