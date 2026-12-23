import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as assistantToken } from "@/app/api/assistant-token/route";
import { POST as guest } from "@/app/api/auth/guest/route";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as logout } from "@/app/api/auth/logout/route";
import { POST as signup } from "@/app/api/auth/signup/route";
import { GET as cart, POST as addToCart } from "@/app/api/cart/route";
import { PUT as saveProfile } from "@/app/api/profile/route";
import { AREAS } from "@/lib/areas";
import { db } from "@/lib/db";
import { findUserByToken } from "@/services/users";
import restaurants from "../data/restaurants.json";

// Stands in for the browser's cookies.
const jar = vi.hoisted(() => new Map<string, { value: string; options?: object }>());
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => jar.get(name),
    set: (name: string, value: string, options: object) => jar.set(name, { value, options }),
    delete: (name: string) => jar.delete(name),
  }),
}));

afterAll(() => db.end());
beforeEach(() => jar.clear());

const ask = (body: unknown = {}, headers: Record<string, string> = {}) =>
  new Request("http://test", {
    method: "POST",
    headers: { "x-forwarded-for": `test-${Math.random()}`, ...headers },
    body: JSON.stringify(body),
  });
const getCart = (headers = {}) => cart(new Request("http://test/api/cart", { headers }));
const session = () => jar.get("twiggy_session");

const profile = {
  name: "Test",
  diet: "veg",
  allergens: ["Peanuts", "fish"],
  city: "Pune",
  area: "Kothrud",
  street: "Flat 4, MG Road",
  default_budget: 400,
};
const account = () => ({ ...profile, email: `T${Math.random()}@Example.com`, password: "long enough" });

describe("sign up and log in", () => {
  it("creates an account, signs in, and stores no plain password or token", async () => {
    const mine = account();
    expect((await signup(ask(mine))).status).toBe(200);
    expect(session()?.options).toMatchObject({ httpOnly: true, sameSite: "lax" });

    const { user } = (await findUserByToken(session()!.value))!;
    expect(user).toMatchObject({ allergens: ["peanut", "fish"], address: "Flat 4, MG Road, Kothrud, Pune", lat: 18.5074 });
    const { rows } = await db.query("select u::text || t::text dump from users u join api_tokens t on t.user_id = u.id where u.id = $1", [user.id]);
    expect(rows[0].dump).not.toContain(mine.password);
    expect(rows[0].dump).not.toContain(session()!.value);
  });

  it("logs in with any letter case and refuses wrong details with the same message", async () => {
    const mine = account();
    await signup(ask(mine));
    jar.clear();
    const wrong = await login(ask({ email: mine.email, password: "not this one" }));
    const nobody = await login(ask({ email: "nobody@example.com", password: "not this one" }));
    expect(wrong.status).toBe(409);
    expect(await wrong.json()).toEqual(await nobody.json());
    expect(session()).toBeUndefined();
    expect((await login(ask({ email: mine.email.toUpperCase(), password: mine.password }))).status).toBe(200);
    expect(session()).toBeDefined();
  });

  it("refuses a second account with the same email", async () => {
    const mine = account();
    await signup(ask(mine));
    expect((await (await signup(ask(mine))).json()).error.code).toBe("EMAIL_TAKEN");
  });

  it.each([
    ["email", { email: "nope" }],
    ["password", { password: "short" }],
    ["diet", { diet: "keto" }],
    ["area", { area: "Adyar" }], // Chennai, not Pune
    ["street", { street: "" }],
    ["default_budget", { default_budget: -5 }],
  ])("says which field is wrong: %s", async (field, change) => {
    const response = await signup(ask({ ...account(), ...change }));
    expect(response.status).toBe(400);
    expect(Object.keys((await response.json()).error.fields)).toEqual([field]);
  });

  it("slows down password guessing", async () => {
    const attempt = () => login(ask({ email: "a@example.com", password: "x" }, { "x-forwarded-for": "guesser" }));
    const statuses = [];
    for (let i = 0; i < 11; i++) statuses.push((await attempt()).status);
    expect(statuses.at(-1)).toBe(429);
  });
});

describe("session", () => {
  it("opens the REST API until logout, and the old cookie is useless after", async () => {
    expect((await getCart()).status).toBe(401);
    await guest(ask());
    expect((await getCart()).status).toBe(200);
    const old = session()!;
    await logout(ask());
    expect(session()).toBeUndefined();
    jar.set("twiggy_session", old);
    expect((await getCart()).status).toBe(401);
  });

  it("gives every guest their own cart", async () => {
    await guest(ask());
    await addToCart(ask({ dish_id: "D0001" }));
    expect((await (await getCart()).json()).total).toBe(343);
    jar.clear();
    await guest(ask());
    expect((await (await getCart()).json()).total).toBe(0);
  });
});

it("a profile change applies at once to a connected assistant", async () => {
  await signup(ask({ ...account(), city: "Bengaluru", area: "Indiranagar" }));
  const { token } = await (await assistantToken(ask())).json();
  const asAssistant = { Authorization: `Bearer ${token}` };
  expect((await addToCart(ask({ dish_id: "D0001" }, asAssistant))).status).toBe(200);

  await saveProfile(ask({ ...profile, diet: "jain", city: "Bengaluru", area: "Indiranagar" }));
  const refused = await addToCart(ask({ dish_id: "D0001" }, asAssistant)); // not Jain-friendly
  expect((await refused.json()).error.code).toBe("DIET_BLOCKED");

  await assistantToken(ask());
  expect((await getCart(asAssistant)).status).toBe(401); // a new token switches off the old one
});

it("every area is close to its city's restaurants", () => {
  for (const [city, areas] of Object.entries(AREAS)) {
    const here = restaurants.filter((r) => r.city === city);
    const middle = (key: "lat" | "lng") => here.reduce((sum, r) => sum + r[key], 0) / here.length;
    for (const [lat, lng] of Object.values(areas)) {
      expect(Math.abs(lat - middle("lat"))).toBeLessThan(0.15);
      expect(Math.abs(lng - middle("lng"))).toBeLessThan(0.15);
    }
  }
});
