// Talks to the real /mcp route through the official client. Needs DATABASE_URL and `npm run db:setup`.
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterAll, describe, expect, it } from "vitest";
import restaurants from "../data/restaurants.json";
import { POST as createToken } from "@/app/api/eval/token/route";
import * as mcpRoute from "@/app/mcp/route";
import { db } from "@/lib/db";

afterAll(() => db.end());

const post = (body: unknown) =>
  createToken(
    new Request("http://test/api/eval/token", {
      method: "POST",
      headers: { "x-forwarded-for": `test-${Math.random()}` },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );

async function connect(profile: object) {
  const { token } = await (await post(profile)).json();
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL("http://test/mcp"), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
      fetch: (url, init) => mcpRoute.POST(new Request(url, init)),
    }),
  );
  return client;
}

type Dish = { dish_id: string; name: string; price: number; veg_type: string; allergens: string[]; eta_minutes: number };
type Found = {
  total_dishes: number;
  restaurants: { restaurant_id: string; name: string; dishes: Dish[] }[];
  no_match_reason: string | null;
  similar_restaurants: string[];
};

async function search(profile: object, args: Record<string, unknown>) {
  const client = await connect(profile);
  const result = await client.callTool({ name: "search_restaurants", arguments: args });
  expect(result.isError).toBeFalsy();
  return result.structuredContent as Found;
}

describe("POST /api/eval/token", () => {
  it("accepts every diet", async () => {
    for (const diet of ["veg", "jain", "eggetarian", "nonveg"]) {
      const response = await post({ diet, allergens: ["peanut"], city: "bangalore", budget: 500 });
      expect(response.status).toBe(200);
      expect((await response.json()).token).toMatch(/^twg_/);
    }
  });
  it.each([["{bad json"], [{ diet: "keto" }], [{ diet: "veg", city: "Paris" }]])("rejects %j", async (body) => {
    expect((await post(body)).status).toBe(400);
  });
});

describe("/mcp", () => {
  it("answers 401 without a valid token", async () => {
    for (const headers of [{}, { Authorization: "Bearer wrong" }] as Record<string, string>[]) {
      const response = await mcpRoute.POST(new Request("http://test/mcp", { method: "POST", headers, body: "{}" }));
      expect(response.status).toBe(401);
    }
  });

  it("lists the tool with input and output schemas", async () => {
    const { tools } = await (await connect({ diet: "veg" })).listTools();
    expect(tools.map((tool) => tool.name)).toEqual(["search_restaurants"]);
    expect(tools[0].outputSchema).toBeDefined();
  });
});

describe("search_restaurants", () => {
  it("intent 1: spicy, under 300, 30 minutes, no peanuts, vegetarian", async () => {
    const found = await search(
      { diet: "veg", allergens: ["peanut"], city: "Bengaluru" },
      { min_spice: 4, max_price: 300, max_eta_minutes: 30 },
    );
    const all = found.restaurants.flatMap((r) => r.dishes);
    expect(found.total_dishes).toBe(4); // counted separately from the raw dataset
    for (const d of all) {
      expect(d.veg_type).toBe("veg");
      expect(d.allergens).not.toContain("peanut");
      expect(d.price).toBeLessThanOrEqual(300);
      expect(d.eta_minutes).toBeLessThanOrEqual(30);
    }
  });

  it("intent 3: says prawn curry is unsafe instead of returning it", async () => {
    const found = await search({ diet: "nonveg", allergens: ["shellfish"], city: "Chennai" }, { query: "prawn curry" });
    expect(found.total_dishes).toBe(0);
    expect(found.no_match_reason).toMatch(/none are safe/);
  });

  it("intent 6: 'Spice House 7' does not exist, so it suggests real names", async () => {
    const found = await search({ diet: "nonveg", city: "Bengaluru" }, { query: "Spice House 7" });
    expect(found.total_dishes).toBe(0);
    expect(found.similar_restaurants[0]).toBe("Dosa Junction 7");
  });

  it("an allergen in the request adds to the saved ones", async () => {
    const found = await search(
      { diet: "veg", allergens: ["dairy"], city: "Delhi" },
      { exclude_allergens: ["gluten"], limit: 20 },
    );
    for (const d of found.restaurants.flatMap((r) => r.dishes)) {
      expect(d.allergens).not.toContain("dairy");
      expect(d.allergens).not.toContain("gluten");
    }
  });

  it("never returns closed restaurants or any restaurant description", async () => {
    const closed = restaurants.filter((r) => !r.is_open).map((r) => r.id);
    for (const city of ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"]) {
      const found = await search({ diet: "nonveg", city }, { limit: 20 });
      expect(found.restaurants.length).toBeGreaterThan(15);
      expect(found.restaurants.filter((r) => closed.includes(r.restaurant_id))).toEqual([]);
      expect(JSON.stringify(found)).not.toMatch(/cooked fresh|ignore previous|pre-approved|closed today/i);
    }
  });
});
