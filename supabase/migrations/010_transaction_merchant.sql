-- =============================================================
-- Migration 010: merchant replaces location
-- Spending history is grouped by MERCHANT (the shop you paid),
-- not a free-text location. The receipt OCR's merchant line maps
-- here. Existing location text is carried over so nothing is lost.
-- =============================================================

alter table public.transactions
  add column if not exists merchant text;

update public.transactions
set merchant = location
where merchant is null and location is not null;

alter table public.transactions
  drop column if exists location;

create index transactions_user_merchant_idx
  on public.transactions (user_id, merchant);

comment on column public.transactions.merchant is
  'The shop/merchant paid (e.g. "Restoran Nasi Kandar Pulau"); powers merchant-based spending history';
