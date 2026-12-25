# Twiggy Genie

Order food from any AI assistant, over MCP. Built for India AI Open, Round 2 (AI Engineer, Build).

**Live: https://twiggy-genie-neon-pi.vercel.app** (MCP endpoint: `/mcp`)

Say "order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian" in Twiggy's own chat, or in
Claude Code, Cursor or any app that speaks MCP. The AI suggests. Code decides: allergies, diet, budget and the final yes are
checked in the database, not in a prompt. How it works is in [ARCHITECTURE.md](ARCHITECTURE.md).

## Try it

Open the live link and choose **Continue as guest**, or log in with a test account:

| Email | Password | Profile |
|---|---|---|
| `asha@example.com` | `genie-demo-2026` | Veg, peanut allergy, Bengaluru |
| `rahul@example.com` | `genie-demo-2026` | Non-veg, shellfish allergy, Chennai |

Things to try:

- `order something spicy under 300 that arrives in 30 minutes, no peanuts`
- `make it two`, then `swap the dosa for something less spicy`
- `kuch meetha chahiye`, `menu batao`, `haan kar do`
- Tap the microphone and say "kuch teekha chahiye, moongfali nahi"
- Above ₹2,000: ask for 10 of something, and it asks twice

To order from Claude Code, Cursor or another MCP app, open **Profile** and choose **Link an app**.

Genie runs on free AI plans. If their daily limit runs out, the chat says so. `/mcp` and the REST API use no AI, so they
keep working.

## What is built

| Brief | Feature | Status |
|---|---|---|
| M1 | Sign up, log in, guest; profile with address, diet, allergens, budget; every cart and order belongs to one user | Done |
| M2 | Search filters, ETA, menus, carts, order lifecycle, closed restaurants | Done |
| M3 | MCP server with 8 typed tools, a token per user, checked with MCP Inspector | Done |
| M4 | Genie: orders from plain language, edits, one question when unclear, always waits for a yes | Done |
| M5 | Guardrails in code: allergens, diet, second yes above ₹2,000, injected text never reaches a model | Done |
| M6 | Evals: all 40 sample intents and 29 of our own | Done |
| G1 | Streaming replies with a readable list of tool calls | Done |
| G2 | "My usual", from past orders | Done |
| G3 | Live order tracking in the chat, over server-sent events | Done |
| Bonus | Hinglish: understands it and replies in it | Done |
| Bonus | Voice: tap the microphone, speak in English or Hinglish, and hear the reply | Done |
| Bonus | Group orders, time or weather suggestions | Not built |

## Evals

`npm run eval` chats with the live site and says yes, like a user. Code then grades the final cart and order against the raw
dataset. No AI judges another AI.

| | 23 December, first run | 24 December, latest full run |
|---|---|---|
| Official intents passed | 36 of 40 | **40 of 40** |
| Our extra cases passed | not run in full | 22 of 24 |
| Constraint violations | 0 | 0 |
| Tool calls per task | 2.3 | 2.6 |
| Reply time, median | 6.4 s | 5.9 s |
| Reply time, 95th percentile | 22.7 s | 14.9 s |
| Cost per task at list price | $0.0033 | $0.0033 to $0.01; $0 on the free plans |

The latest full run was answered mostly by our backup models, because the first one had reached its free daily limit. The
app has changed since then, and we have run only the affected cases again. Every run, including what failed and what we
changed, is in [evals/results](evals/results). You can also start one from the repo's Actions tab.

`npm test` runs 190 more tests on the rules, the MCP server, ordering and the chat, with a real database and no AI. GitHub
runs them on every push.

## Get a test token

```bash
curl -X POST "$APP_URL/api/eval/token" -H "Content-Type: application/json" \
  -d '{"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500}'
```

Send the returned token to `$APP_URL/mcp` as `Authorization: Bearer <token>`. For example, in Claude Code:

```bash
claude mcp add --transport http twiggy "$APP_URL/mcp" --header "Authorization: Bearer <token>"
```

### Check the MCP server

This places and cancels one order with the official MCP Inspector. It uses no AI. It can also be run from the Actions tab.

```bash
scripts/check-mcp.sh https://twiggy-genie-neon-pi.vercel.app
```

## Run it locally

You need Node 22 and a Postgres database.

```bash
npm install
cp .env.example .env    # set DATABASE_URL and an AI key; the file says where to get free ones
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
- **Genie can't order without a yes.** The model never holds `place_order` on its own. Code calls it, and only when the
  user's message is a clear yes to the ticket they were just shown (`src/genie/confirm.ts`). "Haan, but make it two" is an
  edit. A plain yes to "shall I add a Mutton Biryani instead?" doesn't order either.
- **Above ₹2,000** the first `place_order` orders nothing and returns a new id for a second yes.
- **Diet, allergens and closed restaurants** are checked when adding, previewing and ordering.
- **Order status** follows a demo clock: accepted after 30 seconds, cooking after 90, then 1 minute of prep or travel
  takes 3 seconds. Orders can be cancelled until cooking starts.
- **ETA** = prep time + straight-line distance x 1.3 at 25 km/h. Eval users are placed at the city centre.
- **Closed** means `is_open: false`. `open_hours` is display only.
- **Prices** have no extra fees.
- **Restaurant descriptions** are never sent to a model, because some contain prompt injections.
- **Allergens without a tag** in the dataset (such as fish) are matched against dish names.

## AI usage log

AI wrote most of this code. Parth Pawar chose what to build, tested the live site and decided what was not good enough.

| Tool | Used for |
|---|---|
| Claude (Anthropic) | Planning, writing the code, tests and these documents, finding causes in logs, running the evals |
| Context7 | Current documentation for the MCP SDK, Next.js and the AI SDK |
| [Ponytail](https://github.com/DietrichGebert/ponytail) (MIT) | Coding rules: the smallest complete change, nothing unrequested. We read them; none of its code is here |
| Neon and Vercel connectors | Creating the database, deploying, reading logs |

The app itself uses Gemini 3.5 Flash-Lite, with Gemini 3.1 Flash-Lite, gpt-oss-120b and gpt-oss-20b as backups. Whisper large v3
on Groq turns speech into text.

What people caught that AI had missed:

- Genie dodged "show me the menu". It now shows the complete list.
- "Something sweet" returned a Veg Thali, because a restaurant is called Sweet Point 80.
- The ticket looked like a finished order. Looking into that uncovered a yes that ordered the wrong dish.
