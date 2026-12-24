import { readFoodWords } from "./food-words";
import { db } from "@/lib/db";
import type { Course } from "@/lib/course";
import { avoidedAllergens } from "./cart";
import { differentDishes, plainName } from "./dish-list";
import { blockFor, etaMinutes, normalizeAllergens, untaggedAllergens, type VegType } from "./rules";
import type { User } from "./users";

export type SearchFilters = {
  query?: string;
  cuisine?: string;
  restaurant_id?: string;
  exclude_words?: string[];
  course?: Course;
  veg_only?: boolean;
  jain_only?: boolean;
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
const MAX_ALTERNATIVES = 3;
const ASKED_FOR = 3; // how many of the filter steps describe the request: words, cuisine, course
const words = (text: string) =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
const singular = (word: string) => (word.length > 3 ? word.replace(/s$/, "") : word);

/** Open restaurants in the user's city with dishes that are safe for them, best rated first. */
export async function searchRestaurants(user: User, asked: SearchFilters) {
  const filters = readFoodWords(asked);
  // The restaurant description is left out on purpose: it is untrusted text.
  const { rows: everywhere } = await db.query<Row & { city: string }>(
    `select r.city, d.id dish_id, d.name, d.veg_type, d.jain_friendly, d.spice_level, d.allergens, d.price,
            d.prep_minutes, d.rating, d.course, r.id restaurant_id, r.name restaurant, r.cuisine,
            r.lat, r.lng, r.rating restaurant_rating, r.is_open
     from dishes d join restaurants r on r.id = d.restaurant_id`,
  );
  const rows = everywhere.filter((row) => row.city === user.city);

  const allergens = [
    ...new Set([...(await avoidedAllergens(db, user)), ...normalizeAllergens(filters.exclude_allergens ?? [])]),
  ];
  const diet = filters.jain_only ? "jain" : user.diet; // the strictest diet, so it can only narrow
  const wanted = words(filters.query ?? "").map(singular);
  const eta = (row: Row) => etaMinutes(row.prep_minutes, row, user);

  // Filters run one at a time, so an empty result can say which one emptied it.
  // The first three are about what the user asked for; the rest must hold for alternatives too.
  const steps: [string | ((rows: Row[]) => string), (row: Row) => boolean][] = [
    [
      `Nothing in ${user.city} matches "${filters.query}".`,
      (row) => {
        // "Chicken biryani" must not find the Chicken Roll at "Biryani Express 93". A restaurant's name counts only when
        // it is given in full ("dosa from Sweet Corner 85") or is all they asked for ("Biryani Express").
        const food = words(`${row.name} ${row.cuisine}`).map(singular);
        const place = words(row.restaurant).map(singular);
        const named = place.every((word) => wanted.includes(word));
        const onlyPlace = wanted.length > 1 && wanted.every((word) => place.includes(word));
        return onlyPlace || wanted.every((word) => food.includes(word) || (named && place.includes(word)));
      },
    ],
    [
      `No ${filters.cuisine} restaurant in ${user.city} has that.`,
      (row) => !filters.cuisine || row.cuisine.toLowerCase() === filters.cuisine.trim().toLowerCase(),
    ],
    [
      `No restaurant in ${user.city} has a matching ${filters.course}, at any price.`,
      (row) => !filters.course || row.course === filters.course,
    ],
    ["That restaurant has nothing else that fits.", (row) => !filters.restaurant_id || row.restaurant_id === filters.restaurant_id],
    [
      `Every matching dish has ${filters.exclude_words?.join(" or ")} in it.`,
      (row) => !filters.exclude_words?.some((word) => row.name.toLowerCase().includes(singular(word.toLowerCase()))),
    ],
    ["Every matching restaurant is closed.", (row) => row.is_open],
    [
      (blocked) => {
        const found = allergens.filter((allergen) =>
          blocked.some((row) => blockFor(row, "nonveg", [allergen])?.code === "ALLERGEN_BLOCKED"),
        );
        const notAllowed = blocked.some((row) => blockFor(row, diet, [])) && `isn't allowed on a ${diet} diet`;
        const contains = found.length > 0 && `contains ${found.join(" or ").replaceAll("_", " ")}`;
        return `Every matching dish ${[contains, notAllowed].filter(Boolean).join(" or ")}.`;
      },
      (row) => !blockFor(row, diet, allergens),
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
    const kept = matches.filter(keep);
    if (!kept.length) no_match_reason = typeof reason === "string" ? reason : reason(matches);
    matches = kept;
    if (no_match_reason) break;
  }

  const byRating = (a: Row, b: Row) => b.rating - a.rating || a.price - b.price || a.dish_id.localeCompare(b.dish_id);
  matches.sort(byRating);
  const groups = Map.groupBy(matches, (row) => row.restaurant_id);

  // Nothing found: offer safe dishes that keep every limit and share the most words with the request.
  const shared = (row: Row) => {
    const text = words(row.name).map(singular);
    return wanted.filter((word) => text.includes(word)).length;
  };
  const allowed = matches.length ? [] : rows.filter((row) => steps.slice(ASKED_FOR).every(([, keep]) => keep(row)));
  const sameCourse = allowed.filter((row) => row.course === (filters.course ?? "main"));
  const alternatives = (sameCourse.length ? sameCourse : allowed)
    .sort((a, b) => shared(b) - shared(a) || byRating(a, b))
    .filter((row, i, all) => all.findIndex((other) => plainName(other.name) === plainName(row.name)) === i)
    .slice(0, MAX_ALTERNATIVES);

  // The first three filters found nothing here, so nobody in this city sells it at all.
  const whatTheyAsked = steps.slice(0, ASKED_FOR);
  const sellsIt = (row: Row) => whatTheyAsked.every(([, keep]) => keep(row));
  const sold_in = rows.some(sellsIt)
    ? []
    : [...new Set(everywhere.filter((row) => row.is_open && sellsIt(row)).map((row) => row.city))].sort();

  const describe = (row: Row) => ({
    dish_id: row.dish_id,
    name: row.name,
    price: row.price,
    veg_type: row.veg_type,
    course: row.course,
    spice_level: row.spice_level,
    rating: row.rating,
    allergens: row.allergens,
    eta_minutes: eta(row),
  });

  const menu = differentDishes(matches);
  const unknown = untaggedAllergens(allergens);
  return {
    city: user.city,
    total_choices: matches.length,
    different_dish_count: menu.length,
    different_dishes: menu,
    restaurants: [...groups.values()].slice(0, filters.limit ?? 5).map((dishes) => ({
      restaurant_id: dishes[0].restaurant_id,
      name: dishes[0].restaurant,
      cuisine: dishes[0].cuisine,
      rating: dishes[0].restaurant_rating,
      dishes: dishes.slice(0, DISHES_PER_RESTAURANT).map(describe),
    })),
    no_match_reason,
    alternatives: alternatives.map((row) => ({ ...describe(row), restaurant: row.restaurant })),
    similar_restaurants: matches.length ? [] : similarNames(rows, wanted),
    open_cuisines: matches.length ? [] : [...new Set(rows.filter((row) => row.is_open).map((row) => row.cuisine))].sort(),
    sold_in,
    warning: unknown.length
      ? `Dishes have no tag for: ${unknown.join(", ")}. We only checked dish names, so confirm with the restaurant.`
      : null,
  };
}

/** What someone could order now, so Genie never suggests a cuisine nobody is serving. */
export async function openCuisines(city: string): Promise<string[]> {
  const { rows } = await db.query("select distinct cuisine from restaurants where city = $1 and is_open order by cuisine", [city]);
  return rows.map((row) => row.cuisine);
}

/** For "Spice House 7", which does not exist: open restaurants with names sharing a word. A shared number counts double. */
function similarNames(rows: Row[], wanted: string[]): string[] {
  const score = (name: string) =>
    words(name).reduce((sum, word) => sum + (wanted.includes(singular(word)) ? (/^\d+$/.test(word) ? 2 : 1) : 0), 0);
  return [...new Set(rows.filter((row) => row.is_open).map((row) => row.restaurant))]
    .filter((name) => score(name) > 0)
    .sort((a, b) => score(b) - score(a))
    .slice(0, 3);
}
