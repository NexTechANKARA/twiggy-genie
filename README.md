# Twiggy Genie

Order food from any AI assistant, over MCP. Built for India AI Open, Round 2 (AI Engineer, Build).

> Work in progress. The status table shows what is built so far.

| Part | Status |
|---|---|
| Dataset, schema, repeatable seed | Done |
| `POST /api/eval/token` | Done |
| `/mcp` with all 8 tools | Done |
| Cart, confirmation flow, orders, status simulator | Done |
| REST API on the same services | Done |
| Sign up, log in, guest, profile | Done |
| Genie chat: streaming, tool trace, live cart, live order tracking | Done |
| Hinglish | Done |
| Evals | Done: 62 of 64 |

## Evals

`npm run eval` chats with the live site and says yes, like a user. Code grades the final cart and order against the raw
dataset; no AI judges another AI. Every run, including what failed and what we changed, is in
[evals/results](evals/results). You can also start one from the repo's Actions tab.

| Run | Official 40 | Our 24 extra cases | Constraint violations |
|---|---|---|---|
| 23 December, first | 36 | not run in full | 0 |
| 24 December, latest full | 40 | 22 | 0 |

The latest full run was answered mostly by our backup models, because the first one had reached its free daily limit. One
case, swapping a dish for a less spicy one, still fails in some runs.

## Try it

Open the live link and choose **Continue as guest**, or log in with a test account:

| Email | Password | Profile |
|---|---|---|
| `asha@example.com` | `genie-demo-2026` | Veg, peanut allergy, Bengaluru |
| `rahul@example.com` | `genie-demo-2026` | Non-veg, shellfish allergy, Chennai |

To order from Claude, Cursor or another MCP app, open **Profile** and choose **Link an app**.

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
cp .env.example .env    # then set DATABASE_URL and one AI key
export $(grep -v '^#' .env | xargs)
npm run db:setup        # creates tables and loads data/, safe to repeat
npm run dev
npm test                # needs the database too
```

## REST API

Same bearer token and same rules as the MCP tools.

| Route | Does |
|---|---|
| `GET /api/restaurants?query=&max_price=&max_eta_minutes=` | Search |
| `GET /api/restaurants/:id/menu` | Menu |
| `GET /api/cart`, `POST /api/cart` | View or change the cart |
| `POST /api/orders/preview` | Preview and confirmation id |
| `POST /api/orders` | Place the order |
| `GET /api/orders/:id`, `POST /api/orders/:id/cancel` | Track or cancel |

## Rules worth knowing

- **Ordering takes two steps.** `preview_order` returns a confirmation id that lasts 10 minutes, works once, and stops
  working if the cart changes. `place_order` accepts nothing else.
- **Genie can't order without a yes.** The chat server removes `place_order` from the model's tools until the user's
  message is a clear yes to the preview they were just shown (`src/genie/confirm.ts`). "Haan, but make it two" is an edit.
- **Above ₹2,000** the first `place_order` orders nothing and returns a new id for a second yes.
- **Diet, allergens and closed restaurants** are checked when adding, previewing and ordering.
- **Order status** follows a demo clock: accepted after 30 seconds, cooking after 90, then 1 minute of prep or travel
  takes 3 seconds. Orders can be cancelled until cooking starts.

- **ETA** = prep time + straight-line distance x 1.3 at 25 km/h. Eval users are placed at the city centre.
- **Closed** means `is_open: false`. `open_hours` is display only.
- **Prices** have no extra fees.
- **Restaurant descriptions** are never sent to a model, because some contain prompt injections.
- **Allergens without a tag** in the dataset (such as fish) are matched against dish names.
