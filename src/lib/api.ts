import { z } from "zod";
import { RuleError } from "@/services/errors";
import { findUserByToken, type User } from "@/services/users";
import { sessionToken } from "./session";

export const fail = (status: number, code: string, message: string, fields?: Record<string, string[] | undefined>) =>
  Response.json({ error: { code, message, fields } }, { status });

/** Runs a route and turns errors into clear JSON answers. */
export async function answer(request: Request, run: () => Promise<object>): Promise<Response> {
  try {
    return Response.json(await run());
  } catch (error) {
    if (error instanceof RuleError) {
      return Response.json({ error }, { status: error.code === "NOT_FOUND" ? 404 : 409 });
    }
    if (error instanceof z.ZodError) {
      return fail(400, "BAD_REQUEST", z.prettifyError(error), z.flattenError(error).fieldErrors);
    }
    console.error(`${request.method} ${new URL(request.url).pathname} failed`, error);
    return fail(500, "INTERNAL", "Something went wrong. Try again.");
  }
}

/** Who is calling: a bearer token, or the website's session cookie. */
export async function identify(request: Request): Promise<{ user: User; token: string } | null> {
  const token = request.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1] ?? (await sessionToken());
  const found = token ? await findUserByToken(token) : null;
  return token && found ? { user: found.user, token } : null;
}

export const notSignedIn = () => fail(401, "UNAUTHORIZED", "Log in first.");

/** Like `answer`, for signed-in users only. */
export async function api(request: Request, run: (user: User) => Promise<object>): Promise<Response> {
  const caller = await identify(request);
  return caller ? answer(request, () => run(caller.user)) : notSignedIn();
}

export const tooMany = () => fail(429, "TOO_MANY_REQUESTS", "Too many tries. Wait a minute and try again.");

/** The JSON body, or null when it is missing or broken, which the schema then rejects. */
export const body = (request: Request): Promise<unknown> => request.json().catch(() => null);
