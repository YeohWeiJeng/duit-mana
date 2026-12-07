-- =============================================================
-- Migration 008: transaction line items
-- Adds an optional items list to transactions (what was actually
-- bought), separate from the user's free-text description/comment.
-- JSONB — array of { name: string, price: number }.
--
-- Note: CHECK constraints cannot contain subqueries in Postgres, so
-- the per-element validation lives in a trigger instead.
-- =============================================================

alter table public.transactions
  add column if not exists items jsonb not null default '[]'::jsonb;

comment on column public.transactions.items is
  'Purchased line items (from receipt OCR or manual entry): [{"name": "...", "price": 0.00}]';

-- Validate the shape of items on every write. CHECK constraints can't
-- use subqueries, so this runs as a BEFORE trigger.
create function public.validate_transaction_items ()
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

create trigger validate_transaction_items_check
  before insert or update of items on public.transactions
  for each row
  execute function public.validate_transaction_items ();
