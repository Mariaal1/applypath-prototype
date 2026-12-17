-- 001 — accounts and the raw planner snapshot (kept from the first version).
create table if not exists users (
  id          serial primary key,
  email       text not null unique,
  name        text not null default '',
  pass_hash   text not null,
  plan        text not null default 'free',
  created_at  timestamptz not null default now(),
  last_login  timestamptz
);

-- Full client snapshot (every applypath.* key). Source for restoring the app on a new device.
create table if not exists user_state (
  user_id     int primary key references users(id) on delete cascade,
  data        jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now()
);

create table if not exists meta (key text primary key, value text not null);
