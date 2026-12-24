import { createMCPClient } from "@ai-sdk/mcp";
import type { ToolSet } from "ai";
import { handleMcp } from "@/lib/mcp-handler";

/**
 * Genie's tools come from our own MCP server, signed in as the user, exactly like Claude or Cursor.
 * Requests go through the real MCP protocol and token check. They skip the network because the
 * server runs in the same app.
 */
export async function connectTools(
  token: string,
  confirmationId: string | null,
  { swapped = [], newRequest = false }: { swapped?: string[]; newRequest?: boolean } = {},
) {
  const client = await createMCPClient({
    transport: {
      type: "http",
      url: "http://twiggy.internal/mcp",
      headers: { Authorization: `Bearer ${token}` },
      fetch: (url, init) => handleMcp(new Request(url, init)),
    },
  });
  const { place_order, ...tools } = (await client.tools()) as ToolSet;

  // Two things the model kept getting wrong, whatever the instructions said:
  // a swap must leave out the old dish, and a new request must not search only the old cart's restaurant.
  if (newRequest) delete tools.get_menu;
  if (swapped.length || newRequest) {
    const search = tools.search_restaurants;
    tools.search_restaurants = {
      ...search,
      execute: (input: object, options: Parameters<NonNullable<typeof search.execute>>[1]) =>
        search.execute!(
          { ...input, ...(newRequest && { restaurant_id: undefined }), ...(swapped.length && { exclude_words: swapped.slice(0, 5) }) },
          options,
        ),
    } as ToolSet[string];
  }

  // Without a clear yes the model has no way to order. With one, it can only order what was shown,
  // once per message: a repeated call gets the first answer again.
  if (confirmationId) {
    let result: unknown;
    tools.place_order = {
      ...place_order,
      execute: (_input: unknown, options: Parameters<NonNullable<typeof place_order.execute>>[1]) =>
        (result ??= place_order.execute!({ confirmation_id: confirmationId }, options)),
    } as ToolSet[string];
  }
  return { tools, close: () => client.close() };
}
