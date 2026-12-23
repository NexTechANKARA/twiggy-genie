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
