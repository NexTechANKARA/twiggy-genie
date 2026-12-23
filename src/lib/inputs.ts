// Input shapes shared by the MCP tools and the REST API.
import { z } from "zod";
import { MAX_QUANTITY } from "@/services/cart";
import { COURSES } from "./course";

const id = z.string().min(1).max(64);
const allergens = z
  .array(z.string().max(40))
  .max(20)
  .optional()
  .describe("Allergens the user mentions now. This can only add to the saved ones.");

export const SearchInput = z.object({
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
  exclude_allergens: allergens,
  limit: z.number().int().min(1).max(20).optional().describe("How many restaurants, default 5"),
});

export const MenuInput = z.object({
  restaurant_id: id.describe("For example R001"),
  safe_only: z.boolean().optional().describe("Leave out dishes this user can't have"),
});

export const AddToCartInput = z.object({
  dish_id: id.describe("For example D0001"),
  quantity: z.number().int().min(0).max(MAX_QUANTITY).optional().describe("Default 1"),
  mode: z
    .enum(["add", "set"])
    .optional()
    .describe("'add' (default) adds to what is there. 'set' makes the quantity exactly this; 0 removes the dish."),
  replace_cart: z
    .boolean()
    .optional()
    .describe("Drops a cart from another restaurant. Only after the user agrees."),
  exclude_allergens: allergens,
});

export const PlaceOrderInput = z.object({ confirmation_id: id.describe("From preview_order") });
export const TrackOrderInput = z.object({ order_id: id.optional().describe("Leave out for the latest order") });
export const CancelOrderInput = z.object({ order_id: id });
