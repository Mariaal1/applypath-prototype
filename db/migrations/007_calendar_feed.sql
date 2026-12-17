-- Secret token for the user's calendar subscription (Google / Apple Calendar fetch /api/calendar?t=…).
alter table users add column if not exists calendar_token text unique;
