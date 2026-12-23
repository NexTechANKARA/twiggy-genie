import { z } from "zod";
import { RuleError } from "@/services/errors";
import { findUserByToken, type User } from "@/services/users";
import { currentUser } from "./session";

const fail = (status: number, code: string, message: string, fields?: Record<string, string[] | undefined>) =>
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

/** Like `answer`, for signed-in users only: a bearer token, or the website's session cookie. */
export async function api(request: Request, run: (user: User) => Promise<object>): Promise<Response> {
  const token = request.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
  const user = token ? (await findUserByToken(token))?.user : await currentUser();
  return user ? answer(request, () => run(user)) : fail(401, "UNAUTHORIZED", "Log in first.");
}

export const tooMany = () => fail(429, "TOO_MANY_REQUESTS", "Too many tries. Wait a minute and try again.");

/** The JSON body, or null when it is missing or broken, which the schema then rejects. */
export const body = (request: Request): Promise<unknown> => request.json().catch(() => null);
