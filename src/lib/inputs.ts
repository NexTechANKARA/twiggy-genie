// Input shapes shared by the MCP tools and the REST API.
import { z } from "zod";
import { MAX_QUANTITY } from "@/services/cart";
import { CITIES, DIETS, normalizeAllergens } from "@/services/rules";
import { AREAS } from "./areas";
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
    .describe(
      "Only when the user names one: South Indian, North Indian, Chinese, Street Food, Healthy, Seafood, Biryani or " +
        "Desserts. Words like Jain, veg or light are not cuisines, so leave this out for them.",
    ),
  restaurant_id: id.optional().describe("Search inside one restaurant, for example to swap a dish"),
  exclude_words: z
    .array(z.string().max(40))
    .max(5)
    .optional()
    .describe("Words the dish name must not have, such as the dish being swapped out"),
  course: z.enum(COURSES).optional().describe("Use 'main' for lunch or dinner"),
  veg_only: z.boolean().optional(),
  jain_only: z.boolean().optional().describe("When they ask for Jain food, whatever their saved diet is"),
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
    .describe("Empties the cart first, so only this dish is left. Only when the user agrees, or says 'instead'."),
  exclude_allergens: allergens,
});

export const PlaceOrderInput = z.object({ confirmation_id: id.describe("From preview_order") });
export const TrackOrderInput = z.object({ order_id: id.optional().describe("Leave out for the latest order") });
export const CancelOrderInput = z.object({ order_id: id });

const profileFields = {
  name: z.string().trim().min(1, "Enter your name").max(60),
  diet: z.enum(DIETS, "Choose a diet"),
  allergens: z.array(z.string().max(40)).max(20).transform(normalizeAllergens),
  city: z.enum(CITIES, "Choose a city"),
  area: z.string(),
  street: z.string().trim().min(3, "Enter your flat and street").max(120),
  default_budget: z.number("Enter an amount in rupees").int().min(50, "Use ₹50 or more").max(100_000).nullable(),
};
const areaIsInCity = (value: { city: keyof typeof AREAS; area: string }) => Object.hasOwn(AREAS[value.city], value.area);
const badArea = { path: ["area"], message: "Choose an area in your city" };

const email = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email")).pipe(z.string().max(200));

export const ProfileInput = z.object(profileFields).refine(areaIsInCity, badArea);
export const SignUpInput = z
  .object({ email, password: z.string().min(8, "Use at least 8 characters").max(200), ...profileFields })
  .refine(areaIsInCity, badArea);
export const LogInInput = z.object({ email, password: z.string().min(1, "Enter your password").max(200) });
