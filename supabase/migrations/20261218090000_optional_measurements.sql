-- Owner decision 18.12.2026: a player may apply without height, weight and
-- shooting hand. Existing rows do not change and the range checks stay.
-- Repeats the first step of 20261118120000, which never reached this database.
alter table public.applications alter column height_cm drop not null;
alter table public.applications alter column weight_kg drop not null;
alter table public.applications alter column stick_hand drop not null;
