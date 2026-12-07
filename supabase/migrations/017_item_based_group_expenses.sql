-- =============================================================
-- Migration 017: item-based group expenses
-- Redesign: each member of a group expense has their OWN items,
-- payment-method reference and description (stored on their split
-- row); the expense gains a title and category like personal ones.
-- The payer fronts the whole bill; each member's amount = the sum of
-- their own items, so the balances view math is unchanged.
-- =============================================================

-- Per-member data on the split row
alter table public.expense_splits
  add column if not exists items jsonb not null default '[]'::jsonb,
  add column if not exists account_id uuid references public.accounts (id) on delete set null,
  add column if not exists description text;

comment on column public.expense_splits.items is
  'This member''s own items: [{"name": "...", "price": 0.00}]';
comment on column public.expense_splits.account_id is
  'The payment method this member used/uses (only settable by the member themselves — accounts are private)';
comment on column public.expense_splits.description is
  'This member''s own note about their share';

-- Expense-level shared metadata
alter table public.group_expenses
  add column if not exists title text,
  add column if not exists category_id bigint references public.categories (id);

-- Backfill titles from old descriptions
update public.group_expenses
set title = description
where title is null and description is not null;

-- split_mode: allow 'items'
do $$
declare
  cname text;
begin
  select conname into cname
  from pg_constraint
  where conrelid = 'public.group_expenses'::regclass
    and contype = 'c'
    and pg_get_constraintdef(oid) like '%split_mode%';
  if cname is not null then
    execute format('alter table public.group_expenses drop constraint %I', cname);
  end if;
end $$;

alter table public.group_expenses
  add constraint group_expenses_split_mode_check
  check (split_mode in ('equal', 'custom', 'items'));

-- Split items validation (same shape rule as transactions.items, 008)
create function public.validate_expense_split_items ()
returns trigger
language plpgsql
as $$
declare
  el jsonb;
begin
  if jsonb_typeof (new.items) <> 'array' then
    raise exception 'items must be a JSON array';
  end if;
  for el in select * from jsonb_array_elements (new.items)
  loop
    if jsonb_typeof (el) <> 'object'
      or coalesce (el ->> 'name', '') = ''
      or coalesce ((el ->> 'price')::numeric, 0) <= 0
    then
      raise exception 'each item must have a non-empty name and a positive price';
    end if;
  end loop;
  return new;
end;
$$;

drop trigger if exists validate_expense_split_items_check
  on public.expense_splits;
create trigger validate_expense_split_items_check
  before insert or update of items on public.expense_splits
  for each row
  execute function public.validate_expense_split_items ();
