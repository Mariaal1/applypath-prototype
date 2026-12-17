-- The programme's own essay question and word limit, and the AI check of the draft against admission criteria.
alter table essays add column if not exists official_prompt text;
alter table essays add column if not exists word_limit int;
alter table essays add column if not exists criteria jsonb;
