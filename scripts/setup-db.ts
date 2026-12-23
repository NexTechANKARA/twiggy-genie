// Creates the tables and loads the dataset. Runs before every Vercel build; safe to repeat.
import { readFileSync } from "node:fs";
import { courseOf } from "../src/lib/course";
import { db } from "../src/lib/db";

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
