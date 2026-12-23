import { db } from "@/lib/db";
import type { Course } from "@/lib/course";
import { avoidedAllergens } from "./cart";
import { differentDishes } from "./dish-list";
import { RuleError } from "./errors";
import { blockFor, etaMinutes, type VegType } from "./rules";
import type { User } from "./users";

type MenuRow = {
  dish_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  course: Course;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
};

export async function getMenu(user: User, restaurantId: string, safeOnly = false) {
  // The description is untrusted text, so it is not selected.
  const found = await db.query(
    "select id, name, city, cuisine, rating, open_hours, is_open, lat, lng from restaurants where id = $1",
    [restaurantId],
  );
  const restaurant = found.rows[0];
  if (!restaurant) {
    throw new RuleError("NOT_FOUND", `There is no restaurant ${restaurantId}.`, "Use an id from search_restaurants.");
  }

  const { rows } = await db.query<MenuRow>(
    `select id dish_id, name, veg_type, jain_friendly, course, spice_level, allergens, price, prep_minutes, rating
     from dishes where restaurant_id = $1 order by rating desc, id`,
    [restaurantId],
  );
  const allergens = await avoidedAllergens(db, user);
  const delivers = restaurant.city === user.city;

  const dishes = rows.map(({ prep_minutes, ...dish }) => {
    const block = blockFor(dish, user.diet, allergens);
    return {
      ...dish,
      eta_minutes: delivers ? etaMinutes(prep_minutes, restaurant, user) : null,
      allowed: !block,
      blocked_reason: block?.reason ?? null,
    };
  });
  return {
    restaurant_id: restaurant.id as string,
    name: restaurant.name as string,
    city: restaurant.city as string,
    cuisine: restaurant.cuisine as string,
    rating: restaurant.rating as number,
    open_hours: restaurant.open_hours as string,
    is_open: restaurant.is_open as boolean,
    delivers_to_user: delivers,
    different_dishes: differentDishes(dishes.filter((dish) => dish.allowed)),
    dishes: safeOnly ? dishes.filter((dish) => dish.allowed) : dishes,
  };
}
