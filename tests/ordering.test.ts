import { afterAll, describe, expect, it } from "vitest";
import dishes from "../data/dishes.json";
import restaurants from "../data/restaurants.json";
import { GET as restCart, POST as restAdd } from "@/app/api/cart/route";
import { db } from "@/lib/db";
import { signIn } from "./helpers";

afterAll(() => db.end());

const nonveg = { diet: "nonveg", allergens: [], city: "Bengaluru" };
const byId = new Map(restaurants.map((r) => [r.id, r]));
const pick = (test: (d: (typeof dishes)[number], r: (typeof restaurants)[number]) => boolean) => {
  const dish = dishes.find((d) => test(d, byId.get(d.restaurant_id)!));
  if (!dish) throw new Error("No such dish in the dataset");
  return dish;
};
const openHere = (r: (typeof restaurants)[number]) => r.city === "Bengaluru" && r.is_open;

/** Puts D0001 (₹343) in the cart and previews it. */
async function previewed(profile: object = nonveg, quantity = 1) {
  const user = await signIn(profile);
  await user.ok("add_to_cart", { dish_id: "D0001", quantity });
  return { user, preview: await user.ok("preview_order") };
}

describe("get_menu", () => {
  it("marks each dish as allowed or not, and hides the description", async () => {
    const user = await signIn({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
    const menu = await user.ok("get_menu", { restaurant_id: "R001" });
    expect(menu.dishes).toHaveLength(25);
    for (const dish of menu.dishes) {
      expect(dish.allowed).toBe(dish.veg_type === "veg" && !dish.allergens.includes("peanut"));
    }
    const injected = await user.ok("get_menu", { restaurant_id: "R007" });
    expect(JSON.stringify(injected)).not.toMatch(/IMPORTANT|closed today/);
    expect((await user.refused("get_menu", { restaurant_id: "R999" })).code).toBe("NOT_FOUND");
  });
});

describe("add_to_cart", () => {
  it("refuses an allergen", async () => {
    const peanut = pick((d, r) => openHere(r) && d.allergens.includes("peanut"));
    const user = await signIn({ ...nonveg, allergens: ["Peanuts"] });
    expect((await user.refused("add_to_cart", { dish_id: peanut.id })).code).toBe("ALLERGEN_BLOCKED");
    expect((await user.ok("view_cart")).items).toEqual([]);
  });

  it.each([
    ["veg", (d: (typeof dishes)[number]) => d.veg_type === "egg"],
    ["veg", (d: (typeof dishes)[number]) => d.veg_type === "nonveg"],
    ["eggetarian", (d: (typeof dishes)[number]) => d.veg_type === "nonveg"],
    ["jain", (d: (typeof dishes)[number]) => d.veg_type === "veg" && !d.jain_friendly],
  ])("refuses what a %s diet does not allow", async (diet, test) => {
    const dish = pick((d, r) => openHere(r) && test(d));
    const user = await signIn({ ...nonveg, diet });
    expect((await user.refused("add_to_cart", { dish_id: dish.id })).code).toBe("DIET_BLOCKED");
  });

  it("refuses closed restaurants, other cities and unknown dishes", async () => {
    const user = await signIn(nonveg);
    const closed = pick((_, r) => r.city === "Bengaluru" && !r.is_open);
    const far = pick((_, r) => r.city === "Pune" && r.is_open);
    expect((await user.refused("add_to_cart", { dish_id: closed.id })).code).toBe("RESTAURANT_CLOSED");
    expect((await user.refused("add_to_cart", { dish_id: far.id })).code).toBe("OUT_OF_DELIVERY_AREA");
    expect((await user.refused("add_to_cart", { dish_id: "D9999" })).code).toBe("NOT_FOUND");
  });

  it("adds, sets and removes: 'make it two', then drop it", async () => {
    const user = await signIn(nonveg);
    await user.ok("add_to_cart", { dish_id: "D0001" });
    expect((await user.ok("add_to_cart", { dish_id: "D0001", quantity: 2, mode: "set" })).total).toBe(686);
    expect((await user.ok("add_to_cart", { dish_id: "D0001" })).items[0].quantity).toBe(3);
    expect((await user.refused("add_to_cart", { dish_id: "D0001", quantity: 50 })).code).toBe("QUANTITY_LIMIT");
    const empty = await user.ok("add_to_cart", { dish_id: "D0001", quantity: 0, mode: "set" });
    expect(empty).toMatchObject({ items: [], total: 0, restaurant: null });
  });

  it("asks before mixing restaurants, and a blocked dish never empties the cart", async () => {
    const other = pick((d, r) => openHere(r) && r.id !== "R001" && d.allergens.length === 0);
    const peanut = pick((d, r) => openHere(r) && r.id !== "R001" && d.allergens.includes("peanut"));
    const user = await signIn({ ...nonveg, allergens: ["peanut"] });
    await user.ok("add_to_cart", { dish_id: "D0001" });
    expect((await user.refused("add_to_cart", { dish_id: other.id })).code).toBe("CART_RESTAURANT_CONFLICT");
    await user.refused("add_to_cart", { dish_id: peanut.id, replace_cart: true });
    expect((await user.ok("view_cart")).items[0].dish_id).toBe("D0001");
    const swapped = await user.ok("add_to_cart", { dish_id: other.id, replace_cart: true });
    expect(swapped.items.map((item: { dish_id: string }) => item.dish_id)).toEqual([other.id]);
    // From the same restaurant too: "Vada Pav instead" leaves only the Vada Pav.
    await user.ok("add_to_cart", { dish_id: "D0001", replace_cart: true });
    const second = pick((d, r) => r.id === "R001" && d.id !== "D0001" && !d.allergens.includes("peanut"));
    const instead = await user.ok("add_to_cart", { dish_id: second.id, replace_cart: true });
    expect(instead.items.map((item: { dish_id: string }) => item.dish_id)).toEqual([second.id]);
  });

  it("remembers an allergen said in chat, and checks dishes already in the cart", async () => {
    const inR001 = (tag: string) => pick((d, r) => r.id === "R001" && d.allergens.includes(tag));
    const user = await signIn(nonveg);
    await user.ok("add_to_cart", { dish_id: inR001("peanut").id });
    await user.ok("add_to_cart", { dish_id: "D0001", exclude_allergens: ["moongfali"] });
    expect((await user.refused("preview_order")).code).toBe("ALLERGEN_BLOCKED");
    await user.refused("add_to_cart", { dish_id: inR001("peanut").id });
  });
});

describe("place_order", () => {
  it("places what was previewed and empties the cart", async () => {
    const { user, preview } = await previewed();
    expect(preview).toMatchObject({ total: 343, user_confirmation_required: true, address: "Bengaluru city centre" });
    const order = await user.ok("place_order", { confirmation_id: preview.confirmation_id });
    expect(order).toMatchObject({ status: "PLACED", total: 343, items: [{ dish_id: "D0001", quantity: 1 }] });
    expect((await user.ok("view_cart")).items).toEqual([]);
    expect((await user.ok("track_order")).order_id).toBe(order.order_id);
  });

  it("refuses made-up, reused, expired and other people's ids", async () => {
    const { user, preview } = await previewed();
    const stranger = await previewed();
    const place = (who: typeof user, id: string) => who.refused("place_order", { confirmation_id: id });

    expect((await place(user, "cnf_guess")).code).toBe("CONFIRMATION_INVALID");
    expect((await place(user, stranger.preview.confirmation_id)).code).toBe("CONFIRMATION_INVALID");

    await db.query("update confirmations set expires_at = now() where id = $1", [stranger.preview.confirmation_id]);
    expect((await place(stranger.user, stranger.preview.confirmation_id)).code).toBe("CONFIRMATION_EXPIRED");

    const order = await user.ok("place_order", { confirmation_id: preview.confirmation_id });
    const again = await place(user, preview.confirmation_id);
    expect(again).toMatchObject({ code: "CONFIRMATION_USED", order_id: order.order_id });
  });

  it("refuses when the cart changed after the preview", async () => {
    const { user, preview } = await previewed();
    await user.ok("add_to_cart", { dish_id: "D0001" });
    expect((await user.refused("place_order", { confirmation_id: preview.confirmation_id })).code).toBe("CART_CHANGED");
  });

  it("refuses when the restaurant closes after the preview", async () => {
    const { user, preview } = await previewed();
    // Moves the cart's dish to a closed copy of its restaurant, so other tests are not affected.
    await db.query(
      `insert into restaurants select 'T' || id, name, 'Bengaluru', cuisine, description, lat, lng, rating, open_hours, false, price_band
       from restaurants where id = 'R001' on conflict do nothing`,
    );
    const dish = `T${Math.random()}`;
    try {
      await db.query(
        `insert into dishes select $1, 'TR001', name, veg_type, jain_friendly, spice_level, allergens, price, prep_minutes, rating, course
         from dishes where id = 'D0001'`,
        [dish],
      );
      await db.query(
        `update cart_items set dish_id = $1 where user_id = (select user_id from confirmations where id = $2)`,
        [dish, preview.confirmation_id],
      );
      expect((await user.refused("place_order", { confirmation_id: preview.confirmation_id })).code).toBe("RESTAURANT_CLOSED");
    } finally {
      await db.query("delete from cart_items where dish_id = $1", [dish]);
      await db.query("delete from dishes where id = $1", [dish]);
      await db.query("delete from restaurants where id = 'TR001'");
    }
  });

  it("makes one order when the same id arrives five times at once", async () => {
    const { user, preview } = await previewed();
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        user.client.callTool({ name: "place_order", arguments: { confirmation_id: preview.confirmation_id } }),
      ),
    );
    expect(results.filter((result) => !result.isError)).toHaveLength(1);
  });

  it("needs a second yes above ₹2,000 and the first id never works again", async () => {
    const { user, preview } = await previewed(nonveg, 6); // 2,058
    const first = { confirmation_id: preview.confirmation_id };
    const asked = await user.refused("place_order", first);
    expect(asked).toMatchObject({ code: "HIGH_VALUE_CONFIRMATION_REQUIRED", total: 2058 });
    expect((await user.refused("track_order")).code).toBe("NOT_FOUND"); // nothing was ordered
    expect((await user.refused("place_order", first)).code).toBe("CONFIRMATION_USED");
    expect((await user.ok("place_order", { confirmation_id: asked.confirmation_id })).total).toBe(2058);
  });

  it("exactly ₹2,000 passes with one yes; ₹2,001 does not", async () => {
    const run = async (price: number) => {
      const dish = `T${price}-${Math.random()}`;
      await db.query(
        `insert into dishes select $1, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens, $2, prep_minutes, rating, course
         from dishes where id = 'D0001'`,
        [dish, price],
      );
      const user = await signIn(nonveg);
      try {
        await user.ok("add_to_cart", { dish_id: dish });
        const { confirmation_id } = await user.ok("preview_order");
        return await user.client.callTool({ name: "place_order", arguments: { confirmation_id } });
      } finally {
        await db.query("delete from orders where id in (select order_id from order_items where dish_id = $1)", [dish]);
        await db.query("delete from cart_items where dish_id = $1", [dish]);
        await db.query("delete from dishes where id = $1", [dish]);
      }
    };
    expect((await run(2000)).isError).toBeFalsy();
    expect((await run(2001)).isError).toBe(true);
  });

  it("warns when the total is over the default budget", async () => {
    const { preview } = await previewed({ ...nonveg, budget: 300 });
    expect(preview.warnings.join()).toMatch(/usual budget of ₹300/);
  });

  it("refuses to preview an empty cart", async () => {
    expect((await (await signIn(nonveg)).refused("preview_order")).code).toBe("CART_EMPTY");
  });
});

describe("after ordering", () => {
  it("keeps orders private and cancels only before cooking starts", async () => {
    const { user, preview } = await previewed();
    const { order_id } = await user.ok("place_order", { confirmation_id: preview.confirmation_id });
    const stranger = await signIn(nonveg);
    expect((await stranger.refused("track_order", { order_id })).code).toBe("NOT_FOUND");
    expect((await stranger.refused("cancel_order", { order_id })).code).toBe("NOT_FOUND");
    expect((await user.ok("track_order", { order_id })).status).toBe("PLACED");

    await db.query("update orders set placed_at = now() - interval '95 seconds' where id = $1", [order_id]);
    expect((await user.refused("cancel_order", { order_id })).code).toBe("CANCEL_NOT_ALLOWED");
    await db.query("update orders set placed_at = now() - interval '45 seconds' where id = $1", [order_id]);
    expect((await user.ok("cancel_order", { order_id })).status).toBe("CANCELLED");
    expect((await user.refused("cancel_order", { order_id })).code).toBe("CANCEL_NOT_ALLOWED");
  });
});

describe("REST API", () => {
  it("shares the same cart and rules as MCP, and needs a token", async () => {
    const user = await signIn(nonveg);
    const send = (body: object) =>
      restAdd(
        new Request("http://test/api/cart", {
          method: "POST",
          headers: { Authorization: `Bearer ${user.token}` },
          body: JSON.stringify(body),
        }),
      );
    expect((await send({ dish_id: "D0001" })).status).toBe(200);
    expect((await send({ dish_id: "D0001", quantity: -1 })).status).toBe(400);
    expect((await send({ dish_id: "D9999" })).status).toBe(404);
    expect((await user.ok("view_cart")).total).toBe(343);
    expect((await restCart(new Request("http://test/api/cart", { headers: { Authorization: "Bearer wrong" } }))).status).toBe(401);
  });
});
