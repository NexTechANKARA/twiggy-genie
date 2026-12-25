# Architecture

Twiggy Genie has three parts in one Next.js app: a commerce API, an MCP server, and Genie, a web agent that orders
through that same MCP server.

One idea shapes everything: **the AI suggests, the code decides.** A prompt can be talked out of a rule. A database check
cannot. So every rule that protects a user lives in code, and the prompt only shapes how Genie talks and searches.

```mermaid
flowchart TD
    Web["Website: chat, cart, tracker"] --> Chat["/api/chat (Genie)"]
    Chat --> LLM["Gemini, with Groq as backup"]
    Chat -->|"MCP client, user's own token"| MCP["/mcp (8 tools)"]
    Apps["Claude, Cursor, MCP Inspector, judges' tests"] -->|bearer token| MCP
    Web --> REST["/api/* (REST)"]
    MCP --> Services["src/services: every rule"]
    REST --> Services
    Services --> DB[("Postgres on Neon")]
```

Genie has no private route to the data. It calls `/mcp` with the user's token, like any other client. The MCP server uses
no AI, so an AI outage or used-up quota cannot break ordering from other apps.

| Folder | What is in it |
|---|---|
| `src/services` | The rules: search, cart, confirmation, orders, order status, users |
| `src/genie` | The agent: instructions, yes check, allergy check, language, models, history |
| `src/lib` | Plumbing: database, MCP tool definitions, input shapes, sessions, rate limits |
| `src/app`, `src/components` | Routes and pages |
| `evals`, `tests` | Real-AI evals and automated tests |

## How an order happens

```mermaid
sequenceDiagram
    actor U as User
    participant G as Genie (code)
    participant A as AI model
    participant T as Twiggy MCP tools
    U->>G: "something spicy under ₹300, no peanuts"
    G->>T: save the peanut allergy, before the AI runs
    G->>A: message, and every tool except place_order
    A->>T: search, add_to_cart, preview_order
    T-->>U: order ticket, confirmation id valid for 10 minutes
    U->>G: "haan kar do"
    G->>G: is this a clear yes to the ticket just shown?
    G->>T: place_order with that id (code calls it, not the AI)
    T->>T: use up the id, re-check cart and rules, save the order
    T-->>U: order placed, live tracking
```

## Guardrails

| Risk | What stops it | Where |
|---|---|---|
| Unsafe dish | Diet and allergens are checked when adding, previewing and ordering | `assertCanOrder` in `services/cart.ts` |
| Allergy mentioned mid-chat | Code finds it before the AI runs, saves it, and takes unsafe dishes out of the cart | `genie/allergies.ts` |
| A yes to another question | A plain "yes" counts only if Genie's last message asked one thing: whether to place the order | `genie/confirm.ts` |
| Ordering without a yes | `place_order` is not among the AI's tools until the user clearly says yes to the ticket just shown | `genie/confirm.ts` |
| AI picks another confirmation id | The AI is not involved: after a yes, code calls `place_order` with the id the user saw | `genie/tools.ts` |
| Fake, old or reused id | The id is random, tied to one user and one exact cart, lasts 10 minutes and works once | `services/orders.ts` |
| Double click | One SQL `update … where used_at is null` lets only one call through; the database also allows one order per id | `services/orders.ts` |
| Large order | Above ₹2,000 the first yes orders nothing and returns a new id for a second yes | `services/orders.ts` |
| Injected text in restaurant data | Descriptions are never selected for a model, so there is nothing to detect | `services/search.ts`, `menu.ts` |
| Reading someone else's data | Every query is limited to the signed-in user; other people's orders look like "not found" | `services` |

A chat message can only add restrictions. Loosening a diet or allergy needs the profile page.

### Why the confirmation id lives in code

The user's yes must belong to exactly what they saw. The id stores a hash of the dishes, quantities, prices and address. If
anything changes, the hash no longer matches and the order is refused. An AI could forget to compare, or be persuaded not
to. The database can't.

### Ask or act

| The user says | Genie |
|---|---|
| A food, taste, diet, meal, budget or restaurant | Acts: searches, picks, previews |
| Nothing to search with ("something nice") | Asks one question |
| Something that isn't there ("make it two", empty cart) | Says the cart is empty, then asks |
| "Show me the menu" | Looks only. The app draws the complete list, so the AI can't cut it short |
| Something unsafe or not sold | Says why, and offers a real alternative that the search returned |

This choice is mostly the AI's, guided by the instructions and measured by the evals. It can be wrong, but it can't be
dangerous: the guardrails above hold either way.

### What code took over from the AI

Each of these began as an instruction that some model ignored in an eval or a real chat:

| Moment | What code does |
|---|---|
| After a clear yes | Calls `place_order` and writes the confirmation. One model had written pages of dots |
| Search found something and the user made a request | The next step must add it. A model had said "I picked this" with an empty cart |
| A new request while the cart is full | Searches the whole city, not only the cart's restaurant |
| "Swap the paneer" | Leaves the old dish out of the search |
| "With a dessert", and the restaurant has none | Says so, shows the ticket again and asks one question |
| Nobody in the city sells it | Says so and names the cities that do |
| A reply fails halfway | Puts the cart back, so trying again doesn't add a dish twice |

## Data model

```mermaid
erDiagram
    users ||--o{ api_tokens : "signs in with"
    users ||--o| carts : has
    carts ||--o{ cart_items : holds
    users ||--o{ confirmations : previews
    confirmations ||--o| orders : "becomes at most one"
    users ||--o{ orders : places
    orders ||--|{ order_items : contains
    users ||--o{ messages : "chats with Genie"
    restaurants ||--o{ dishes : sells
    dishes ||--o{ cart_items : "is in"
    dishes ||--o{ order_items : "was ordered"
```

- `users` holds the login and the profile: diet, allergens, address, map point, budget.
- `api_tokens` stores only a SHA-256 hash of each token. Website sessions, linked apps and test users all use it.
- `carts.extra_allergens` holds allergies said in chat, until an order is placed.
- `order_items` copies names and prices, so old orders stay correct if the menu changes.
- `dishes.course` (main, side, snack, dessert) is ours. The dataset has no meal type, so "dinner" could return a dessert.

The full schema is in [db/schema.sql](db/schema.sql).

## Order status without a background job

Status is worked out from the time since the order was placed (`services/order-status.ts`). Nothing runs in the
background, so nothing can crash or fall behind. The demo clock makes a minute of cooking or riding last 3 seconds. The
website gets each change pushed over server-sent events.

## AI models

Gemini 3.5 Flash-Lite answers. If it fails or takes over 10 seconds to start, Gemini 3.1 Flash-Lite is tried, then
gpt-oss-120b and gpt-oss-20b on Groq. All four are on free tiers, each with its own daily limit. To keep
requests small, only the last two replies are sent with their tool results; older ones are sent as plain text.

## Voice

The browser records a clip of up to 20 seconds, and `/api/speech` turns it into text with Whisper on Groq. We didn't use the
browser's own speech recognition because it doesn't work in Brave or Firefox. Replies to spoken messages are read aloud
with the phone's own voice.

**Voice alone can't place an order.** Whisper can hear a "yes" in noise. So while a ticket is waiting, spoken words go in the
box for the user to check and send. The same happens when they
leave something out that we can't make out: "moongfali nahi" was once heard as "मुंखवली नहीं", and a missed allergy is
dangerous. Clips that are mostly noise are refused. Clips are not stored by Twiggy.

## Evals

The evals chat with the live site and say yes, like a user. Code then checks the final cart and order against the raw
dataset, without using the app's own rules, and no AI judges another AI. Results and every change they led to are in
[evals/results](evals/results).

## Trade-offs

| Choice | Gain | Cost |
|---|---|---|
| One app instead of three services | One deploy, one set of rules, less to go wrong | The parts can't scale separately |
| Plain SQL instead of an ORM | The locking and one-time ids are visible in the code | Column types are written by hand |
| Search loads the dishes and filters in code | One definition of "safe", and an exact reason when nothing matches | Reads all 3,000 rows per search, to also know which cities sell a dish; a bigger menu would need filters in SQL |
| Stateless MCP server | Works on serverless, nothing to keep in memory | Can't push messages to older clients |
| A strict list of yes words | Never mistakes an edit for a yes | An unusual yes gets asked again |
| Free AI tiers | Costs nothing | Slower at busy times, daily limits |

## Known limits

- **Other AI apps.** Our server can't prove that Claude or Cursor really asked its user. The two-step confirmation and the
  second yes above ₹2,000 make a mistake harder, not impossible. MCP's built-in user prompt would help, but clients on
  the 2025 protocol can't use it with a stateless server. In Genie itself, the yes is checked in code.
- **Allergens without a tag**, such as fish, can only be matched against dish names. The user is warned.
- **Allergies in chat** are found by a word list in English and Hinglish. The profile is the reliable place for them.
- **Distance** is a straight line times 1.3 from the centre of the chosen area, not a real route.
- **Default budget** gives a warning, not a block. Only ₹2,000 stops an order.
- **No password reset**, because that needs an email service.

## With more time

Real map routes, MCP's user prompt for newer clients, filters in SQL for a larger menu, and password reset by email.
