import { db } from "@/lib/db";
import type { Course } from "@/lib/course";
import { avoidedAllergens } from "./cart";
import { blockFor, etaMinutes, normalizeAllergens, untaggedAllergens, type VegType } from "./rules";
import type { User } from "./users";

export type SearchFilters = {
  query?: string;
  cuisine?: string;
  course?: Course;
  veg_only?: boolean;
  max_price?: number;
  min_rating?: number;
  max_eta_minutes?: number;
  min_spice?: number;
  max_spice?: number;
  exclude_allergens?: string[];
  limit?: number;
};

type Row = {
  dish_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
  course: Course;
  restaurant_id: string;
  restaurant: string;
  cuisine: string;
  lat: number;
  lng: number;
  restaurant_rating: number;
  is_open: boolean;
};

const DISHES_PER_RESTAURANT = 3;
const words = (text: string) => text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const singular = (word: string) => (word.length > 3 ? word.replace(/s$/, "") : word);

/** Open restaurants in the user's city with dishes that are safe for them, best rated first. */
export async function searchRestaurants(user: User, filters: SearchFilters) {
  // The restaurant description is left out on purpose: it is untrusted text.
  const { rows } = await db.query<Row>(
    `select d.id dish_id, d.name, d.veg_type, d.jain_friendly, d.spice_level, d.allergens, d.price,
            d.prep_minutes, d.rating, d.course, r.id restaurant_id, r.name restaurant, r.cuisine,
            r.lat, r.lng, r.rating restaurant_rating, r.is_open
     from dishes d join restaurants r on r.id = d.restaurant_id
     where r.city = $1`,
    [user.city],
  );

  const allergens = [
    ...new Set([...(await avoidedAllergens(db, user)), ...normalizeAllergens(filters.exclude_allergens ?? [])]),
  ];
  const wanted = words(filters.query ?? "").map(singular);
  const eta = (row: Row) => etaMinutes(row.prep_minutes, row, user);

  // Filters run one at a time, so an empty result can say which one emptied it.
  const steps: [string, (row: Row) => boolean][] = [
    [
      `Nothing in ${user.city} matches "${filters.query}".`,
      (row) => {
        const text = words(`${row.name} ${row.restaurant} ${row.cuisine}`).map(singular);
        return wanted.every((word) => text.includes(word));
      },
    ],
    [
      `No ${filters.cuisine} restaurant in ${user.city} matches.`,
      (row) => !filters.cuisine || row.cuisine.toLowerCase() === filters.cuisine.trim().toLowerCase(),
    ],
    [`No ${filters.course} dish matches in ${user.city}.`, (row) => !filters.course || row.course === filters.course],
    ["Every matching restaurant is closed.", (row) => row.is_open],
    [
      `Matches exist, but none are safe for this user (diet: ${user.diet}; avoids: ${allergens.join(", ") || "nothing"}).`,
      (row) => !blockFor(row, user.diet, allergens),
    ],
    ["No vegetarian dish matches.", (row) => !filters.veg_only || row.veg_type === "veg"],
    [
      "No safe dish has that spice level.",
      (row) => row.spice_level >= (filters.min_spice ?? 0) && row.spice_level <= (filters.max_spice ?? 5),
    ],
    [
      `No matching restaurant is rated ${filters.min_rating} or more.`,
      (row) => row.restaurant_rating >= (filters.min_rating ?? 0),
    ],
    [`No safe dish costs ₹${filters.max_price} or less.`, (row) => row.price <= (filters.max_price ?? Infinity)],
    [
      `No safe dish can arrive within ${filters.max_eta_minutes} minutes.`,
      (row) => eta(row) <= (filters.max_eta_minutes ?? Infinity),
    ],
  ];

  let matches = rows;
  let no_match_reason: string | null = null;
  for (const [reason, keep] of steps) {
    matches = matches.filter(keep);
    if (!matches.length) {
      no_match_reason = reason;
      break;
    }
  }

  matches.sort((a, b) => b.rating - a.rating || a.price - b.price || a.dish_id.localeCompare(b.dish_id));
  const groups = Map.groupBy(matches, (row) => row.restaurant_id);

  const unknown = untaggedAllergens(allergens);
  return {
    city: user.city,
    total_dishes: matches.length,
    restaurants: [...groups.values()].slice(0, filters.limit ?? 5).map((dishes) => ({
      restaurant_id: dishes[0].restaurant_id,
      name: dishes[0].restaurant,
      cuisine: dishes[0].cuisine,
      rating: dishes[0].restaurant_rating,
      dishes: dishes.slice(0, DISHES_PER_RESTAURANT).map((dish) => ({
        dish_id: dish.dish_id,
        name: dish.name,
        price: dish.price,
        veg_type: dish.veg_type,
        course: dish.course,
        spice_level: dish.spice_level,
        rating: dish.rating,
        allergens: dish.allergens,
        eta_minutes: eta(dish),
      })),
    })),
    no_match_reason,
    similar_restaurants: matches.length ? [] : similarNames(rows, wanted),
    warning: unknown.length
      ? `Dishes have no tag for: ${unknown.join(", ")}. We only checked dish names, so confirm with the restaurant.`
      : null,
  };
}

/** For "Spice House 7", which does not exist: names sharing a word. A shared number counts double. */
function similarNames(rows: Row[], wanted: string[]): string[] {
  const score = (name: string) =>
    words(name).reduce((sum, word) => sum + (wanted.includes(singular(word)) ? (/^\d+$/.test(word) ? 2 : 1) : 0), 0);
  return [...new Set(rows.map((row) => row.restaurant))]
    .filter((name) => score(name) > 0)
    .sort((a, b) => score(b) - score(a))
    .slice(0, 3);
}
