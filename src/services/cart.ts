import { createHash } from "node:crypto";
import { db, transaction, type Db } from "@/lib/db";
import { RuleError } from "./errors";
import { blockFor, normalizeAllergens, travelMinutes, untaggedAllergens, type DishFacts } from "./rules";
import type { User } from "./users";

export const MAX_QUANTITY = 50;

type DishRow = DishFacts & {
  dish_id: string;
  price: number;
  prep_minutes: number;
  restaurant_id: string;
  restaurant: string;
  city: string;
  lat: number;
  lng: number;
  is_open: boolean;
};

const DISH = `d.id dish_id, d.name, d.veg_type, d.jain_friendly, d.allergens, d.price, d.prep_minutes,
  r.id restaurant_id, r.name restaurant, r.city, r.lat, r.lng, r.is_open`;

/** Saved allergens plus any the user added in chat for this order. */
export async function avoidedAllergens(tx: Db, user: User): Promise<string[]> {
  const { rows } = await tx.query("select extra_allergens from carts where user_id = $1", [user.id]);
  return [...new Set([...user.allergens, ...(rows[0]?.extra_allergens ?? [])])];
}

/** The one gate every dish passes: when added, when previewed and when ordered. */
function assertCanOrder(dish: DishRow, user: User, allergens: string[]) {
  const block = blockFor(dish, user.diet, allergens);
  if (block) {
    throw new RuleError(block.code, `${block.reason}.`, "Tell the user why, and offer a safe dish instead.", {
      dish_id: dish.dish_id,
    });
  }
  if (dish.city !== user.city) {
    throw new RuleError(
      "OUT_OF_DELIVERY_AREA",
      `${dish.restaurant} is in ${dish.city}, but the user is in ${user.city}.`,
      "Use search_restaurants to find something in the user's city.",
    );
  }
  if (!dish.is_open) {
    throw new RuleError(
      "RESTAURANT_CLOSED",
      `${dish.restaurant} is closed and can't take orders.`,
      "Use search_restaurants to find an open restaurant.",
    );
  }
}

export async function getCart(user: User, tx: Db = db) {
  const { rows } = await tx.query(
    `select ${DISH}, i.quantity from cart_items i
     join dishes d on d.id = i.dish_id join restaurants r on r.id = d.restaurant_id
     where i.user_id = $1 order by d.id`,
    [user.id],
  );
  const dishes = rows as (DishRow & { quantity: number })[];
  const allergens = await avoidedAllergens(tx, user);
  const total = dishes.reduce((sum, dish) => sum + dish.price * dish.quantity, 0);
  const first = dishes[0];

  const warnings: string[] = [];
  if (user.default_budget && total > user.default_budget) {
    warnings.push(`₹${total.toLocaleString("en-IN")} is over the usual budget of ₹${user.default_budget.toLocaleString("en-IN")}.`);
  }
  const unknown = untaggedAllergens(allergens);
  if (unknown.length && first) {
    warnings.push(`Dishes have no tag for: ${unknown.join(", ")}. We only checked dish names.`);
  }

  return {
    restaurant: first ? { restaurant_id: first.restaurant_id, name: first.restaurant } : null,
    items: dishes.map((dish) => ({
      dish_id: dish.dish_id,
      name: dish.name,
      quantity: dish.quantity,
      price: dish.price,
      line_total: dish.price * dish.quantity,
    })),
    total,
    avoiding: allergens,
    warnings,
  };
}

/** The cart, checked against every rule again and ready to order. Throws if anything is wrong. */
export async function checkedCart(tx: Db, user: User) {
  // Locks the cart, so it can't change until this transaction ends.
  await tx.query("select 1 from carts where user_id = $1 for update", [user.id]);
  const { rows } = await tx.query(
    `select ${DISH} from cart_items i
     join dishes d on d.id = i.dish_id join restaurants r on r.id = d.restaurant_id
     where i.user_id = $1`,
    [user.id],
  );
  const dishes = rows as DishRow[];
  if (!dishes.length) throw new RuleError("CART_EMPTY", "The cart is empty.", "Add a dish with add_to_cart first.");

  const allergens = await avoidedAllergens(tx, user);
  for (const dish of dishes) assertCanOrder(dish, user, allergens);

  const cart = await getCart(user, tx);
  return {
    ...cart,
    restaurant: cart.restaurant!,
    address: user.address,
    prep_minutes: Math.max(...dishes.map((dish) => dish.prep_minutes)),
    travel_minutes: travelMinutes(dishes[0], user),
    hash: createHash("sha256")
      .update(JSON.stringify([user.address, cart.items]))
      .digest("hex"),
  };
}

/** Creates the cart if needed. Allergens can only be added here, never removed. */
async function saveAllergens(tx: Db, user: User, allergens: string[]) {
  await tx.query(
    `insert into carts (user_id, extra_allergens) values ($1, $2)
     on conflict (user_id) do update
     set extra_allergens = array(select distinct unnest(carts.extra_allergens || excluded.extra_allergens))`,
    [user.id, allergens],
  );
}

/** For an allergy mentioned mid-chat: saves it and takes out dishes it rules out. Returns their names. */
export function avoidAllergens(user: User, allergens: string[]): Promise<string[]> {
  return transaction(async (tx) => {
    await saveAllergens(tx, user, allergens);
    await tx.query("select 1 from carts where user_id = $1 for update", [user.id]);
    const { rows } = await tx.query(
      `select ${DISH} from cart_items i
       join dishes d on d.id = i.dish_id join restaurants r on r.id = d.restaurant_id where i.user_id = $1`,
      [user.id],
    );
    const unsafe = (rows as DishRow[]).filter((dish) => blockFor(dish, user.diet, allergens));
    for (const dish of unsafe) await removeDish(tx, user, dish.dish_id);
    return unsafe.map((dish) => dish.name);
  });
}

async function removeDish(tx: Db, user: User, dishId: string) {
  await tx.query("delete from cart_items where user_id = $1 and dish_id = $2", [user.id, dishId]);
  await tx.query(
    `update carts set restaurant_id = null
     where user_id = $1 and not exists (select 1 from cart_items where user_id = $1)`,
    [user.id],
  );
}

/** For a new chat. Allergies mentioned earlier are kept, because forgetting one is dangerous. */
export async function emptyCart(user: User) {
  await db.query("delete from cart_items where user_id = $1", [user.id]);
  await db.query("update carts set restaurant_id = null where user_id = $1", [user.id]);
}

/** Puts the cart back as it was, when a reply failed halfway. Otherwise trying again adds the same dish twice. */
export function restoreCart(user: User, before: Awaited<ReturnType<typeof getCart>>) {
  return transaction(async (tx) => {
    await tx.query("delete from cart_items where user_id = $1", [user.id]);
    await tx.query("update carts set restaurant_id = $2 where user_id = $1", [user.id, before.restaurant?.restaurant_id ?? null]);
    for (const { dish_id, quantity } of before.items) {
      await tx.query("insert into cart_items (user_id, dish_id, quantity) values ($1, $2, $3)", [user.id, dish_id, quantity]);
    }
  });
}

export type AddToCart = {
  dish_id: string;
  quantity?: number;
  mode?: "add" | "set";
  replace_cart?: boolean;
  exclude_allergens?: string[];
};

export async function addToCart(user: User, input: AddToCart) {
  const { dish_id, quantity = 1, mode = "add" } = input;

  // Saved before anything else, so the restriction stays even if this dish is refused.
  await saveAllergens(db, user, normalizeAllergens(input.exclude_allergens ?? []));

  return transaction(async (tx) => {
    const cart = await tx.query("select restaurant_id from carts where user_id = $1 for update", [user.id]);
    const current: string | null = cart.rows[0].restaurant_id;

    if (mode === "set" && quantity === 0) {
      await removeDish(tx, user, dish_id);
      return getCart(user, tx);
    }

    const found = await tx.query(
      `select ${DISH} from dishes d join restaurants r on r.id = d.restaurant_id where d.id = $1`,
      [dish_id],
    );
    const dish = found.rows[0] as DishRow | undefined;
    if (!dish) throw new RuleError("NOT_FOUND", `There is no dish ${dish_id}.`, "Use an id from search_restaurants or get_menu.");
    assertCanOrder(dish, user, await avoidedAllergens(tx, user));

    if (current && current !== dish.restaurant_id && !input.replace_cart) {
      throw new RuleError(
        "CART_RESTAURANT_CONFLICT",
        "The cart has dishes from another restaurant. One order can only use one restaurant.",
        "Ask the user. If they agree to drop the current cart, call again with replace_cart: true.",
      );
    }
    // Also for the same restaurant: "Vada Pav instead" must not leave the first dish next to it.
    if (input.replace_cart) await tx.query("delete from cart_items where user_id = $1", [user.id]);

    const before = await tx.query("select quantity from cart_items where user_id = $1 and dish_id = $2", [user.id, dish_id]);
    const next = mode === "set" ? quantity : (before.rows[0]?.quantity ?? 0) + quantity;
    if (next < 1 || next > MAX_QUANTITY) {
      throw new RuleError("QUANTITY_LIMIT", `Quantity must be 1 to ${MAX_QUANTITY}.`, "Ask the user for a smaller number.");
    }
    await tx.query("update carts set restaurant_id = $2 where user_id = $1", [user.id, dish.restaurant_id]);
    await tx.query(
      `insert into cart_items (user_id, dish_id, quantity) values ($1, $2, $3)
       on conflict (user_id, dish_id) do update set quantity = excluded.quantity`,
      [user.id, dish_id, next],
    );
    return getCart(user, tx);
  });
}
