// Tests talk to the real routes through the official MCP client. They need DATABASE_URL and `npm run db:setup`.
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { POST as createToken } from "@/app/api/eval/token/route";
import * as mcpRoute from "@/app/mcp/route";

export const postProfile = (body: unknown) =>
  createToken(
    new Request("http://test/api/eval/token", {
      method: "POST",
      headers: { "x-forwarded-for": `test-${Math.random()}` },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );

/* eslint-disable @typescript-eslint/no-explicit-any -- tests read many result shapes */
export async function signIn(profile: object) {
  const { token } = await (await postProfile(profile)).json();
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL("http://test/mcp"), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
      fetch: (url, init) => mcpRoute.POST(new Request(url, init)),
    }),
  );
  const raw = (name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: args });
  return {
    token: token as string,
    client,
    /** Calls a tool that should work. */
    async ok(name: string, args?: Record<string, unknown>): Promise<any> {
      const result = await raw(name, args);
      if (result.isError) throw new Error(`${name} failed: ${JSON.stringify(result.content)}`);
      return result.structuredContent;
    },
    /** Calls a tool that should be refused, and returns the error. */
    async refused(name: string, args?: Record<string, unknown>): Promise<any> {
      const result = await raw(name, args);
      if (!result.isError) throw new Error(`${name} should have been refused`);
      return JSON.parse((result.content as { text: string }[])[0].text).error;
    },
  };
}
