# Twiggy Genie

Order food from any AI assistant, over MCP. Built for India AI Open, Round 2 (AI Engineer, Build).

> Work in progress. The status table shows what works today.

| Part | Status |
|---|---|
| Dataset, schema, repeatable seed | Done |
| `POST /api/eval/token` | Done |
| `/mcp` with `search_restaurants` | Done |
| Other 7 MCP tools, cart, orders, confirmation flow | Next |
| Sign up, log in, profile | Next |
| Genie chat | Next |
| Evals | Next |

## Get a test token

```bash
curl -X POST "$APP_URL/api/eval/token" -H "Content-Type: application/json" \
  -d '{"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500}'
```

Send the returned token to `$APP_URL/mcp` as `Authorization: Bearer <token>`. For example, in Claude Code:

```bash
claude mcp add --transport http twiggy "$APP_URL/mcp" --header "Authorization: Bearer <token>"
```

## Run it locally

You need Node 22 and a Postgres database.

```bash
npm install
cp .env.example .env    # then set DATABASE_URL
export $(grep -v '^#' .env | xargs)
npm run db:setup        # creates tables and loads data/, safe to repeat
npm run dev
npm test                # needs the database too
```

## Rules worth knowing

- **ETA** = prep time + straight-line distance x 1.3 at 25 km/h. Eval users are placed at the city centre.
- **Closed** means `is_open: false`. `open_hours` is display only.
- **Prices** have no extra fees.
- **Restaurant descriptions** are never sent to a model, because some contain prompt injections.
- **Allergens without a tag** in the dataset (such as fish) are matched against dish names.
