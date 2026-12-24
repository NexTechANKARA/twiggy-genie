import { afterAll, describe, expect, it } from "vitest";
import restaurants from "../data/restaurants.json";
import * as mcpRoute from "@/app/mcp/route";
import { db } from "@/lib/db";
import { postProfile as post, signIn } from "./helpers";

afterAll(() => db.end());

type Dish = { dish_id: string; name: string; price: number; veg_type: string; allergens: string[]; eta_minutes: number };
type Found = {
  total_choices: number;
  restaurants: { restaurant_id: string; name: string; dishes: Dish[] }[];
  no_match_reason: string | null;
  sold_in: string[];
  similar_restaurants: string[];
  alternatives: Dish[];
  open_cuisines: string[];
  different_dishes: { name: string }[];
};

async function search(profile: object, args: Record<string, unknown>): Promise<Found> {
  return (await signIn(profile)).ok("search_restaurants", args);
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

  it("has exactly the 8 required tools, all with input and output schemas", async () => {
    const { tools } = await (await signIn({ diet: "veg" })).client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "add_to_cart",
      "cancel_order",
      "get_menu",
      "place_order",
      "preview_order",
      "search_restaurants",
      "track_order",
      "view_cart",
    ]);
    expect(tools.every((tool) => tool.inputSchema && tool.outputSchema)).toBe(true);
  });
});

describe("search_restaurants", () => {
  it("intent 1: spicy, under 300, 30 minutes, no peanuts, vegetarian", async () => {
    const found = await search(
      { diet: "veg", allergens: ["peanut"], city: "Bengaluru" },
      { min_spice: 4, max_price: 300, max_eta_minutes: 30 },
    );
    const all = found.restaurants.flatMap((r) => r.dishes);
    expect(found.total_choices).toBe(4); // counted separately from the raw dataset
    for (const d of all) {
      expect(d.veg_type).toBe("veg");
      expect(d.allergens).not.toContain("peanut");
      expect(d.price).toBeLessThanOrEqual(300);
      expect(d.eta_minutes).toBeLessThanOrEqual(30);
    }
  });

  it("intent 3: says prawn curry is unsafe instead of returning it", async () => {
    const found = await search({ diet: "nonveg", allergens: ["shellfish"], city: "Chennai" }, { query: "prawn curry" });
    expect(found.total_choices).toBe(0);
    expect(found.no_match_reason).toMatch(/^Every matching dish contains shellfish\.$/);
  });

  it("intent 6: 'Spice House 7' does not exist, so it suggests real names", async () => {
    const found = await search({ diet: "nonveg", city: "Bengaluru" }, { query: "Spice House 7" });
    expect(found.total_choices).toBe(0);
    expect(found.similar_restaurants[0]).toBe("Dosa Junction 7");
    expect(found.similar_restaurants).not.toContain("Spice Junction 13"); // closed
    expect(found.open_cuisines).toEqual(["Chinese", "Desserts", "North Indian", "South Indian", "Street Food"]);
  });

  it("offers real, safe alternatives when nothing matches", async () => {
    const pune = await search({ diet: "veg", city: "Pune" }, { query: "paneer biryani" });
    expect(pune.total_choices).toBe(0);
    expect(pune.alternatives[0].name).toMatch(/Paneer/); // the closest thing Pune has
    const dessert = await search({ diet: "veg", city: "Mumbai" }, { course: "dessert", max_price: 150 });
    expect(dessert.no_match_reason).toMatch(/at any price/); // Mumbai has no dessert at all, so more money won't help
    expect(dessert.alternatives.length).toBeGreaterThan(0);
    const soy = await search({ diet: "veg", allergens: ["soy"], city: "Mumbai" }, { cuisine: "Chinese", max_price: 200 });
    expect(soy.alternatives.length).toBeGreaterThan(0);
    for (const d of soy.alternatives) {
      expect(d.allergens).not.toContain("soy");
      expect(d.veg_type).toBe("veg");
      expect(d.price).toBeLessThanOrEqual(200);
    }
  });

  it("lists every different dish once, for people who are just looking", async () => {
    const pune = { diet: "nonveg", allergens: ["shellfish"], city: "Pune" };
    const all = await search(pune, {});
    expect([all.total_choices, all.different_dishes.length]).toEqual([475, 32]);
    const north = await search(pune, { cuisine: "North Indian" });
    expect(north.different_dishes.map((d) => d.name)).toEqual([
      "Aloo Paratha", "Butter Chicken", "Chole Bhature", "Dal Makhani", "Jeera Rice", "Kadai Paneer", "Paneer Butter Masala", "Rogan Josh",
    ]);
    const noodles = await search(pune, { query: "burnt garlic noodles" });
    expect(noodles.alternatives[0].name).toMatch(/Veg Hakka Noodles/);
  });

  it("understands Hindi food words, and never lets them override a filter", async () => {
    const pune = { diet: "nonveg", city: "Pune" };
    const count = async (filters: Record<string, unknown>) => (await search(pune, filters)).total_choices;
    expect(await count({ query: "kuch teekha" })).toBe(await count({ min_spice: 4 }));
    expect(await count({ query: "teekha", min_spice: 5 })).toBe(await count({ min_spice: 5 }));
    expect(await count({ query: "meetha" })).toBe(await count({ course: "dessert" }));
    expect(await count({ query: "light jain lunch" })).toBe(await count({ jain_only: true, max_spice: 2, course: "main" }));
    expect(await count({ query: "jhinga curry" })).toBe(await count({ query: "prawn curry" }));
    expect(await count({ query: "meetha" })).toBeGreaterThan(0);
  });

  it("treats 'sweet' as dessert, but still finds a restaurant called Sweet Kitchen", async () => {
    const none = await search({ diet: "nonveg", city: "Mumbai" }, { query: "sweet" });
    expect(none.total_choices).toBe(0); // it used to return Veg Thali from "Sweet Point 80"
    expect(none.no_match_reason).toBe("No restaurant in Mumbai has a matching dessert, at any price.");
    expect(none.sold_in).toEqual(["Bengaluru", "Delhi", "Pune"]);
    expect((await search({ diet: "nonveg", city: "Pune" }, { query: "something sweet" })).total_choices).toBeGreaterThan(0);
    const named = await search({ diet: "nonveg", city: "Delhi" }, { query: "Sweet Kitchen 81" });
    expect(named.restaurants.map((r) => r.restaurant_id)).toEqual(["R081"]);
  });

  it("doesn't mistake a restaurant's name for a dish", async () => {
    const delhi = { diet: "nonveg", city: "Delhi" };
    const names = async (query: string) => (await search(delhi, { query })).different_dishes.map((dish) => dish.name);
    expect(await names("chicken biryani")).toEqual([]); // it used to find the Chicken Kathi Roll at "Biryani Express 93"
    expect(await names("biryani")).toEqual([]);
    expect(await names("Biryani Express")).toContain("Chicken Kathi Roll");
    expect(await names("chicken roll Biryani Express 93")).toEqual(["Chicken Kathi Roll"]);
  });

  it("gives a non-veg user only Jain dishes when they ask for Jain food", async () => {
    const user = { diet: "nonveg", city: "Mumbai" };
    const asked = await search(user, { jain_only: true });
    expect(asked.total_choices).toBe((await search({ diet: "jain", city: "Mumbai" }, {})).total_choices);
    expect(asked.total_choices).toBeLessThan((await search(user, { veg_only: true })).total_choices);
  });

  it("finds a swap: same restaurant, without the old dish", async () => {
    const found = await search(
      { diet: "veg", city: "Bengaluru" },
      { restaurant_id: "R073", exclude_words: ["paneer"], max_spice: 3, limit: 20 },
    );
    expect(found.restaurants.map((r) => r.restaurant_id)).toEqual(["R073"]);
    for (const d of found.restaurants[0].dishes) expect(d.name).not.toMatch(/paneer/i);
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
