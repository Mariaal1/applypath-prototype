-- 003 — confirm email addresses with a 6-digit code at sign-up.
alter table users add column if not exists email_verified boolean not null default false;
-- accounts created before this migration (demo users) are treated as confirmed
update users set email_verified = true where created_at < now();

create table if not exists email_codes (
  id          serial primary key,
  user_id     int not null references users(id) on delete cascade,
  code_hash   text not null,
  purpose     text not null default 'verify' check (purpose in ('verify','reset')),
  expires_at  timestamptz not null,
  attempts    int not null default 0,
  used_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists email_codes_user on email_codes (user_id, purpose);
