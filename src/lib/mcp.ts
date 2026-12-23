import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { searchRestaurants } from "@/services/search";
import type { User } from "@/services/users";
import { COURSES } from "./course";

const dishOutput = z.object({
  dish_id: z.string(),
  name: z.string(),
  price: z.number().describe("Rupees. There are no extra fees."),
  veg_type: z.enum(["veg", "egg", "nonveg"]),
  course: z.enum(COURSES),
  spice_level: z.number().describe("0 (none) to 5 (very hot)"),
  rating: z.number(),
  allergens: z.array(z.string()),
  eta_minutes: z.number(),
});

/** The Twiggy tools for one signed-in user. A new server is built for every request. */
export function buildMcpServer(user: User): McpServer {
  const server = new McpServer({ name: "twiggy", version: "1.0.0" });

  server.registerTool(
    "search_restaurants",
    {
      title: "Search restaurants",
      description:
        "Find open restaurants in the user's city with dishes that fit their request. " +
        "The user's saved diet and allergens are always applied. " +
        "When nothing matches, no_match_reason says why: tell the user, and never work around it.",
      inputSchema: z.object({
        query: z.string().max(100).optional().describe("Dish or restaurant words, e.g. 'chicken biryani'"),
        cuisine: z
          .string()
          .max(40)
          .optional()
          .describe("South Indian, North Indian, Chinese, Street Food, Healthy, Seafood, Biryani or Desserts"),
        course: z.enum(COURSES).optional().describe("Use 'main' for lunch or dinner"),
        veg_only: z.boolean().optional(),
        max_price: z.number().positive().optional().describe("Highest price of one dish, in rupees"),
        min_rating: z.number().min(0).max(5).optional().describe("Lowest restaurant rating"),
        max_eta_minutes: z.number().positive().optional(),
        min_spice: z.number().min(0).max(5).optional().describe("Use 4 for 'spicy'"),
        max_spice: z.number().min(0).max(5).optional().describe("Use 2 for 'mild' or 'light'"),
        exclude_allergens: z
          .array(z.string().max(40))
          .max(20)
          .optional()
          .describe("Extra allergens the user mentions now. This can only add to the saved ones."),
        limit: z.number().int().min(1).max(20).optional().describe("How many restaurants, default 5"),
      }),
      outputSchema: z.object({
        city: z.string(),
        total_dishes: z.number(),
        restaurants: z.array(
          z.object({
            restaurant_id: z.string(),
            name: z.string(),
            cuisine: z.string(),
            rating: z.number(),
            dishes: z.array(dishOutput),
          }),
        ),
        no_match_reason: z.string().nullable(),
        similar_restaurants: z.array(z.string()).describe("Close names, when the one asked for does not exist"),
        warning: z.string().nullable(),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (filters) => {
      const result = await searchRestaurants(user, filters);
      return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
    },
  );

  return server;
}
