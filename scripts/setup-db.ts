// Creates the tables and loads the dataset. Runs before every Vercel build; safe to repeat.
import { readFileSync } from "node:fs";
import { courseOf } from "../src/lib/course";
import { db } from "../src/lib/db";
import { hashPassword } from "../src/lib/password";

// The README lists these, so the password is public on purpose. Each deploy resets their profiles.
const DEMO_PASSWORD = "genie-demo-2026";
const DEMO_USERS = [
  ["Asha", "asha@example.com", "veg", ["peanut"], "Bengaluru", "Indiranagar", 12.9784, 77.6408],
  ["Rahul", "rahul@example.com", "nonveg", ["shellfish"], "Chennai", "Adyar", 13.0067, 80.257],
];

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

async function main() {
  const client = await db.connect();
  try {
    await client.query("begin");
    // Two builds can run at once; the lock makes the second one wait.
    await client.query("select pg_advisory_xact_lock(20261223)");
    await client.query(read("db/schema.sql"));

    await client.query(
      `insert into restaurants
       select * from jsonb_populate_recordset(null::restaurants, $1::jsonb)
       on conflict (id) do nothing`,
      [read("data/restaurants.json")],
    );

    const dishes = JSON.parse(read("data/dishes.json")) as { name: string }[];
    await client.query(
      `insert into dishes
       select * from jsonb_populate_recordset(null::dishes, $1::jsonb)
       on conflict (id) do nothing`,
      [JSON.stringify(dishes.map((d) => ({ ...d, course: courseOf(d.name) })))],
    );

    for (const demo of DEMO_USERS) {
      await client.query(
        `insert into users (name, email, diet, allergens, city, area, lat, lng, street, address, default_budget, password_hash)
         values ($1, $2, $3, $4, $5, $6, $7, $8, '12 Demo Street', '12 Demo Street, ' || $6 || ', ' || $5, 500, $9)
         on conflict (email) do update set
           (name, diet, allergens, city, area, lat, lng, street, address, default_budget, password_hash) =
           (excluded.name, excluded.diet, excluded.allergens, excluded.city, excluded.area, excluded.lat, excluded.lng,
            excluded.street, excluded.address, excluded.default_budget, excluded.password_hash)`,
        [...demo, await hashPassword(DEMO_PASSWORD)],
      );
    }
    // Old rows nobody needs any more.
    await client.query("delete from rate_limits where window_start < now() - interval '2 days'");
    await client.query("delete from api_tokens where expires_at < now()");
    await client.query("commit");

    const { rows } = await client.query(
      "select (select count(*)::int from restaurants) restaurants, (select count(*)::int from dishes) dishes",
    );
    console.log("Database ready:", rows[0]);
  } finally {
    client.release(true); // drops the connection, which also rolls back after an error
    await db.end();
  }
}

main().catch((error) => {
  console.error("Database setup failed:", error);
  process.exit(1);
});
