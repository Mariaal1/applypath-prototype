-- The plan is decided by the server: Plus is switched on only by the upgrade action and lasts one admission cycle (12 months).
alter table users add column if not exists plan_until date;
update users set plan_until = current_date + interval '12 months' where plan = 'plus' and plan_until is null;
