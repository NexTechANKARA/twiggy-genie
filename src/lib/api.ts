import { z } from "zod";
import { RuleError } from "@/services/errors";
import { findUserByToken, type User } from "@/services/users";

/** Wraps a REST route: signs the user in and turns errors into clear JSON answers. */
export async function api(request: Request, run: (user: User) => Promise<object>): Promise<Response> {
  const token = request.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
  const found = token ? await findUserByToken(token) : null;
  if (!found) return Response.json({ error: { code: "UNAUTHORIZED", message: "Sign in first." } }, { status: 401 });

  try {
    return Response.json(await run(found.user));
  } catch (error) {
    if (error instanceof RuleError) {
      return Response.json({ error }, { status: error.code === "NOT_FOUND" ? 404 : 409 });
    }
    if (error instanceof z.ZodError) {
      return Response.json({ error: { code: "BAD_REQUEST", message: z.prettifyError(error) } }, { status: 400 });
    }
    console.error(`${request.method} ${new URL(request.url).pathname} failed`, error);
    return Response.json({ error: { code: "INTERNAL", message: "Something went wrong. Try again." } }, { status: 500 });
  }
}

/** The JSON body, or null when it is missing or broken, which the schema then rejects. */
export const body = (request: Request): Promise<unknown> => request.json().catch(() => null);
