-- =============================================================
-- Migration 009: transaction title
-- Splits the single free-text field into a required `title`
-- (what the transaction is about) and the existing `description`
-- (the user's optional comment).
-- Backfills existing rows so nothing loses its text.
-- =============================================================

alter table public.transactions
  add column if not exists title text;

-- Existing rows only have description — copy it across as the title.
update public.transactions
set title = description
where title is null and description is not null;

-- New rows must always carry a title. Description stays optional.
alter table public.transactions
  alter column title set not null;

create index transactions_user_date_title_idx
  on public.transactions (user_id, transaction_date desc, title);

comment on column public.transactions.title is
  'Short required label for the transaction, e.g. "Lunch at mamak"';
comment on column public.transactions.description is
  'Optional longer user comment/notes about the transaction';
