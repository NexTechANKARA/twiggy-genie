import { randomBytes } from "node:crypto";
import { db, transaction, type Db } from "@/lib/db";
import { checkedCart } from "./cart";
import { RuleError } from "./errors";
import { PREPARING_AFTER, timelineOf } from "./order-status";
import type { User } from "./users";

const CONFIRMATION_MINUTES = 10;
/** Orders above this need a second yes. Exactly this amount does not. */
export const HIGH_VALUE = 2000;

const newId = (prefix: string) => `${prefix}_${randomBytes(12).toString("base64url")}`;

async function createConfirmation(tx: Db, user: User, cartHash: string, level: "normal" | "high_value") {
  const { rows } = await tx.query(
    `insert into confirmations (id, user_id, cart_hash, level, expires_at)
     values ($1, $2, $3, $4, now() + make_interval(mins => $5)) returning id, expires_at`,
    [newId("cnf"), user.id, cartHash, level, CONFIRMATION_MINUTES],
  );
  return { confirmation_id: rows[0].id as string, expires_at: (rows[0].expires_at as Date).toISOString() };
}

/** Shows exactly what would be ordered. Orders nothing. */
export function previewOrder(user: User) {
  return transaction(async (tx) => {
    const { hash, prep_minutes, travel_minutes, ...cart } = await checkedCart(tx, user);
    const warnings = [...cart.warnings];
    if (cart.total > HIGH_VALUE) warnings.push(`Orders above ₹${HIGH_VALUE.toLocaleString("en-IN")} need a second yes.`);
    return {
      ...cart,
      warnings,
      eta_minutes: prep_minutes + travel_minutes,
      ...(await createConfirmation(tx, user, hash, "normal")),
      user_confirmation_required: true,
    };
  });
}

/** The only way an order is created. */
export async function placeOrder(user: User, confirmationId: string) {
  const result = await transaction(async (tx) => {
    // Uses up the id in one step. Two calls at once can't both get a row back.
    const claimed = await tx.query(
      `update confirmations set used_at = now()
       where id = $1 and user_id = $2 and used_at is null and expires_at > now()
       returning cart_hash, level`,
      [confirmationId, user.id],
    );
    if (!claimed.rows[0]) throw await whyRefused(tx, user, confirmationId);

    const cart = await checkedCart(tx, user);
    if (cart.hash !== claimed.rows[0].cart_hash) {
      throw new RuleError(
        "CART_CHANGED",
        "The cart or address changed after the preview.",
        "Call preview_order again and show the user the new total.",
      );
    }
    if (cart.total > HIGH_VALUE && claimed.rows[0].level !== "high_value") {
      return { needsSecondYes: { total: cart.total, ...(await createConfirmation(tx, user, cart.hash, "high_value")) } };
    }

    const orderId = newId("ord");
    await tx.query(
      `insert into orders (id, user_id, restaurant_id, confirmation_id, address, total, prep_minutes, travel_minutes)
       values ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        orderId,
        user.id,
        cart.restaurant.restaurant_id,
        confirmationId,
        cart.address,
        cart.total,
        cart.prep_minutes,
        cart.travel_minutes,
      ],
    );
    await tx.query(
      `insert into order_items (order_id, dish_id, name, price, quantity)
       select $1, d.id, d.name, d.price, i.quantity
       from cart_items i join dishes d on d.id = i.dish_id where i.user_id = $2`,
      [orderId, user.id],
    );
    await tx.query("delete from cart_items where user_id = $1", [user.id]);
    await tx.query("update carts set restaurant_id = null, extra_allergens = '{}' where user_id = $1", [user.id]);
    return { orderId };
  });

  // Thrown after the commit, so the first id stays used and the new one is saved.
  if (result.needsSecondYes) {
    throw new RuleError(
      "HIGH_VALUE_CONFIRMATION_REQUIRED",
      `Nothing was ordered. ₹${result.needsSecondYes.total} is above ₹${HIGH_VALUE}, so the user must say yes again.`,
      "Tell the user the exact total and ask again. Only after a new yes, call place_order with this new confirmation_id.",
      result.needsSecondYes,
    );
  }
  return getOrder(user, result.orderId);
}

async function whyRefused(tx: Db, user: User, confirmationId: string): Promise<RuleError> {
  const { rows } = await tx.query(
    `select c.used_at, o.id order_id from confirmations c left join orders o on o.confirmation_id = c.id
     where c.id = $1 and c.user_id = $2`,
    [confirmationId, user.id],
  );
  const next = "Call preview_order, show the user the result and ask for a yes.";
  if (!rows[0]) return new RuleError("CONFIRMATION_INVALID", "This confirmation id is not valid.", next);
  if (rows[0].order_id) {
    return new RuleError("CONFIRMATION_USED", "This order was already placed.", "Use track_order. Don't order again.", {
      order_id: rows[0].order_id,
    });
  }
  return rows[0].used_at
    ? new RuleError("CONFIRMATION_USED", "This confirmation id was already used.", next)
    : new RuleError("CONFIRMATION_EXPIRED", "This confirmation id has expired.", next);
}

/** One of the user's own orders; the latest when no id is given. */
export async function getOrder(user: User, orderId?: string) {
  const { rows } = await db.query(
    `select o.*, r.name restaurant,
       (select json_agg(json_build_object('dish_id', i.dish_id, 'name', i.name, 'price', i.price, 'quantity', i.quantity)
          order by i.dish_id) from order_items i where i.order_id = o.id) items
     from orders o join restaurants r on r.id = o.restaurant_id
     where o.user_id = $1 and ($2::text is null or o.id = $2)
     order by o.placed_at desc limit 1`,
    [user.id, orderId ?? null],
  );
  const order = rows[0];
  if (!order) {
    // Same answer for "not yours" and "doesn't exist", so ids can't be guessed.
    throw new RuleError("NOT_FOUND", "Order not found.", "Check the order id, or leave it out for the latest order.");
  }
  return {
    order_id: order.id as string,
    ...timelineOf(order),
    restaurant: order.restaurant as string,
    items: order.items as { dish_id: string; name: string; price: number; quantity: number }[],
    total: order.total as number,
    address: order.address as string,
  };
}

export async function cancelOrder(user: User, orderId: string) {
  const { rowCount } = await db.query(
    `update orders set cancelled_at = now()
     where id = $1 and user_id = $2 and cancelled_at is null and now() < placed_at + make_interval(secs => $3)`,
    [orderId, user.id, PREPARING_AFTER],
  );
  const order = await getOrder(user, orderId);
  if (!rowCount) {
    throw new RuleError(
      "CANCEL_NOT_ALLOWED",
      `This order is ${order.status}. Orders can only be cancelled before the kitchen starts.`,
      "Tell the user it can't be cancelled.",
    );
  }
  return order;
}

export type PastOrder = { restaurant: string; items: string };

/** Short summaries of the last few orders, so Genie knows "my usual". */
export async function pastOrders(user: User): Promise<PastOrder[]> {
  const { rows } = await db.query(
    `select r.name restaurant, string_agg(i.quantity || ' x ' || i.name || ' (' || i.dish_id || ')', ', ') items
     from orders o join restaurants r on r.id = o.restaurant_id join order_items i on i.order_id = o.id
     where o.user_id = $1 and o.cancelled_at is null
     group by o.id, r.name order by o.placed_at desc limit 5`,
    [user.id],
  );
  return rows;
}
