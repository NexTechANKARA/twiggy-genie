-- Safe to run many times: scripts/setup-db.ts runs this file on every deploy.
-- Prices are whole rupees, as in the dataset.

create table if not exists restaurants (
  id          text primary key,
  name        text not null,
  city        text not null,
  cuisine     text not null,
  description text not null, -- untrusted: some rows hold prompt injections, never send to a model
  lat         double precision not null,
  lng         double precision not null,
  rating      double precision not null,
  open_hours  text not null, -- display only; is_open decides
  is_open     boolean not null,
  price_band  int not null
);
create index if not exists restaurants_city on restaurants (city);

create table if not exists dishes (
  id            text primary key,
  restaurant_id text not null references restaurants,
  name          text not null,
  veg_type      text not null check (veg_type in ('veg', 'egg', 'nonveg')),
  jain_friendly boolean not null,
  spice_level   int not null,
  allergens     text[] not null,
  price         int not null check (price > 0),
  prep_minutes  int not null,
  rating        double precision not null,
  course        text not null check (course in ('main', 'side', 'snack', 'dessert')) -- ours, not in the dataset
);
create index if not exists dishes_restaurant on dishes (restaurant_id);

create table if not exists users (
  id             uuid primary key default gen_random_uuid(),
  email          text unique, -- null for eval users
  password_hash  text,
  diet           text not null check (diet in ('veg', 'jain', 'eggetarian', 'nonveg')),
  allergens      text[] not null default '{}',
  city           text not null,
  address        text not null,
  lat            double precision not null,
  lng            double precision not null,
  default_budget int check (default_budget > 0),
  created_at     timestamptz not null default now()
);

create table if not exists api_tokens (
  token_hash text primary key, -- sha256; the token itself is never stored
  user_id    uuid not null references users on delete cascade,
  expires_at timestamptz not null
);

create table if not exists rate_limits (
  key          text not null,
  window_start timestamptz not null,
  hits         int not null,
  primary key (key, window_start)
);

create table if not exists carts (
  user_id         uuid primary key references users on delete cascade,
  restaurant_id   text references restaurants, -- null when the cart is empty
  extra_allergens text[] not null default '{}' -- said in chat; kept until an order is placed
);

create table if not exists cart_items (
  user_id  uuid not null references carts on delete cascade,
  dish_id  text not null references dishes,
  quantity int not null check (quantity between 1 and 50),
  primary key (user_id, dish_id)
);

create table if not exists confirmations (
  id         text primary key,
  user_id    uuid not null references users on delete cascade,
  cart_hash  text not null, -- what the user saw; any change to the cart breaks the match
  level      text not null check (level in ('normal', 'high_value')),
  expires_at timestamptz not null,
  used_at    timestamptz
);

create table if not exists orders (
  id              text primary key,
  user_id         uuid not null references users on delete cascade,
  restaurant_id   text not null references restaurants,
  confirmation_id text not null unique references confirmations, -- one id can never make two orders
  address         text not null,
  total           int not null,
  prep_minutes    int not null,
  travel_minutes  int not null,
  placed_at       timestamptz not null default now(),
  cancelled_at    timestamptz -- every other status is worked out from placed_at
);
create index if not exists orders_user on orders (user_id, placed_at desc);

create table if not exists order_items (
  order_id text not null references orders on delete cascade,
  dish_id  text not null references dishes,
  name     text not null, -- name and price as they were when ordered
  price    int not null,
  quantity int not null,
  primary key (order_id, dish_id)
);

-- Added with sign-up and profiles. Eval and guest users have no name, street or email.
alter table users add column if not exists name text;
alter table users add column if not exists street text;
alter table users add column if not exists area text;
alter table api_tokens add column if not exists kind text not null default 'eval'
  check (kind in ('eval', 'session', 'assistant'));

-- The Genie chat. One running conversation per user.
create table if not exists messages (
  id         text primary key,
  user_id    uuid not null references users on delete cascade,
  seq        bigint generated always as identity,
  role       text not null check (role in ('user', 'assistant')),
  parts      jsonb not null,
  metadata   jsonb -- model, tokens and time, for the evals
);
create index if not exists messages_user on messages (user_id, seq);
