-- =============================================================
-- Migration 002: finance core
--
-- This file owns:
--   public.accounts
--   public.categories (global defaults + user custom categories)
--   public.transactions (required title, merchant, items jsonb)
--   validate_transaction_items trigger
--   `expense-photos` Storage bucket (private, owner-only)
--   public.transaction_photos (multiple photos per transaction)
-- =============================================================

-- ---------- accounts ----------
create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid (),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  account_type text not null
    check (account_type in ('cash', 'ewallet', 'bank')),
  opening_balance numeric(12, 2) not null default 0,
  created_at timestamptz not null default now ()
);

alter table public.accounts enable row level security;

drop policy if exists "Owner full access to own accounts" on public.accounts;
create policy "Owner full access to own accounts"
  on public.accounts
  for all
  using (auth.uid () = user_id)
  with check (auth.uid () = user_id);

-- ---------- categories ----------
-- user_id is null → global default (read-only); user_id set → that
-- user's custom category.
create table if not exists public.categories (
  id bigint generated always as identity primary key,
  name text not null,
  icon text,                          -- Lucide icon name
  transaction_type text not null
    check (transaction_type in ('expense', 'income')),
  user_id uuid references auth.users (id) on delete cascade
);

alter table public.categories enable row level security;

-- One custom category per user per (name, type); the same name is
-- still allowed across different users and across custom/global.
create unique index if not exists categories_user_name_type_unique_idx
  on public.categories (user_id, name, transaction_type)
  where user_id is not null;

-- One global default per (name, type) — makes the seed insert's
-- `on conflict do nothing` truly idempotent on re-run.
create unique index if not exists categories_global_name_type_unique_idx
  on public.categories (name, transaction_type)
  where user_id is null;

drop policy if exists "Logged-in users can read categories" on public.categories;
drop policy if exists "Logged-in users can read global and own categories" on public.categories;
create policy "Logged-in users can read global and own categories"
  on public.categories
  for select
  using (
    user_id is null or auth.uid () = user_id
  );

drop policy if exists "Users can create own categories" on public.categories;
create policy "Users can create own categories"
  on public.categories
  for insert
  with check (
    auth.uid () = user_id
    and transaction_type in ('expense', 'income')
  );

drop policy if exists "Users can update own categories" on public.categories;
create policy "Users can update own categories"
  on public.categories
  for update
  using (auth.uid () = user_id)
  with check (auth.uid () = user_id);

drop policy if exists "Users can delete own categories" on public.categories;
create policy "Users can delete own categories"
  on public.categories
  for delete
  using (auth.uid () = user_id);

-- Seed the default categories the UI expects
insert into public.categories (name, icon, transaction_type) values
  ('Food & Drinks', 'utensils', 'expense'),
  ('Transport', 'bus', 'expense'),
  ('Shopping', 'shopping-bag', 'expense'),
  ('Education', 'graduation-cap', 'expense'),
  ('Entertainment', 'gamepad-2', 'expense'),
  ('Bills', 'receipt', 'expense'),
  ('Health', 'heart-pulse', 'expense'),
  ('Others', 'circle-ellipsis', 'expense'),
  ('Salary', 'banknote', 'income'),
  ('Allowance', 'piggy-bank', 'income'),
  ('Side Income', 'briefcase', 'income')
on conflict do nothing;

-- ---------- transactions ----------
-- `title` is the required short label; `description` is the optional
-- user comment; `merchant` is the shop paid; `items` is an optional
-- JSONB line-item list.
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid (),
  user_id uuid not null references auth.users (id) on delete cascade,
  transaction_type text not null
    check (transaction_type in ('expense', 'income', 'transfer')),
  title text not null,
  amount numeric(12, 2) not null check (amount > 0),
  -- set null: deleting a custom category must not fail even when
  -- (voided) transactions still reference it; the shape check below
  -- already allows category_id to be null on expenses/income.
  category_id bigint references public.categories (id) on delete set null,
  account_id uuid not null references public.accounts (id) on delete cascade,
  -- cascade: a transfer's destination account must disappear with the
  -- account itself, matching account_id's behavior.
  to_account_id uuid references public.accounts (id) on delete cascade,
  description text,
  merchant text,
  items jsonb not null default '[]'::jsonb,
  -- Optional tax on expenses: `tax_rate_pct` is what the user typed
  -- (16 = 16%); `tax_amount` is the resolved RM tax included in
  -- `amount` (pre-tax subtotal = amount - tax_amount). NULL = no tax.
  tax_rate_pct numeric(5, 2),
  tax_amount numeric(12, 2) check (tax_amount is null or tax_amount >= 0),
  transaction_date timestamptz not null default now (),
  -- How the transaction was created: manual entry, receipt scan, or
  -- confirmed auto-capture (migration 006). Powers "auto-recorded"
  -- provenance display/filtering.
  source text not null default 'manual'
    check (source in ('manual', 'scan', 'auto')),
  receipt_url text,                   -- Supabase Storage path, never inline blobs
  status text not null default 'active'
    check (status in ('active', 'voided')),
  created_at timestamptz not null default now (),

  -- Transfer rules: no category, needs a different destination account.
  -- Expense/income rules: no destination account, needs a category.
  constraint transaction_shape_check check (
    (
      transaction_type = 'transfer'
      and category_id is null
      and to_account_id is not null
      and to_account_id <> account_id
    )
    or (
      transaction_type in ('expense', 'income')
      and to_account_id is null
    )
  )
);

comment on column public.transactions.title is
  'Short required label for the transaction, e.g. "Lunch at mamak"';
comment on column public.transactions.description is
  'Optional longer user comment/notes about the transaction';
comment on column public.transactions.merchant is
  'The shop/merchant paid (e.g. "Restoran Nasi Kandar Pulau"); powers merchant-based spending history';
comment on column public.transactions.items is
  'Purchased line items (from receipt OCR or manual entry): [{"name": "...", "price": 0.00}]';
comment on column public.transactions.tax_rate_pct is
  'Optional tax rate in percent the user entered (16 = 16%). NULL = no tax.';
comment on column public.transactions.tax_amount is
  'Optional resolved tax amount in RM included in `amount`. NULL = no tax.';
comment on column public.transactions.source is
  'How the transaction was created: manual, scan, or auto (confirmed auto-capture).';

create index if not exists transactions_user_date_idx
  on public.transactions (user_id, transaction_date desc);

create index if not exists transactions_user_date_title_idx
  on public.transactions (user_id, transaction_date desc, title);

create index if not exists transactions_user_merchant_idx
  on public.transactions (user_id, merchant);

create index if not exists transactions_source_idx
  on public.transactions (user_id, source);

alter table public.transactions enable row level security;

drop policy if exists "Owner full access to own transactions" on public.transactions;
create policy "Owner full access to own transactions"
  on public.transactions
  for all
  using (auth.uid () = user_id)
  with check (auth.uid () = user_id);

-- ---------- items validation trigger ----------
-- CHECK constraints cannot contain subqueries/loops in Postgres, so the
-- per-element validation of `items` runs in this BEFORE trigger.
create or replace function public.validate_transaction_items ()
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

drop trigger if exists validate_transaction_items_check on public.transactions;
create trigger validate_transaction_items_check
  before insert or update of items on public.transactions
  for each row
  execute function public.validate_transaction_items ();

-- ---------- expense-photos Storage bucket ----------
-- PRIVATE bucket: photos are displayed via short-lived signed URLs so
-- only the owner can ever view them. 10 MB per image, image MIME types
-- only (HEIC accepted for iPhone camera picks).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'expense-photos',
  'expense-photos',
  false,
  10485760,
  array['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/heic', 'image/heif']
)
on conflict (id) do nothing;

drop policy if exists "Owner can view own expense photos" on storage.objects;
create policy "Owner can view own expense photos"
  on storage.objects
  for select
  using (
    bucket_id = 'expense-photos'
    and (storage.foldername (name))[1] = auth.uid ()::text
  );

drop policy if exists "Owner can upload own expense photos" on storage.objects;
create policy "Owner can upload own expense photos"
  on storage.objects
  for insert
  with check (
    bucket_id = 'expense-photos'
    and auth.role () = 'authenticated'
    and (storage.foldername (name))[1] = auth.uid ()::text
  );

drop policy if exists "Owner can delete own expense photos" on storage.objects;
create policy "Owner can delete own expense photos"
  on storage.objects
  for delete
  using (
    bucket_id = 'expense-photos'
    and (storage.foldername (name))[1] = auth.uid ()::text
  );

-- ---------- transaction_photos ----------
-- A transaction can carry any number of photos (paths inside the
-- expense-photos bucket). Owner-only access — photos are private.
create table if not exists public.transaction_photos (
  id uuid primary key default gen_random_uuid (),
  transaction_id uuid not null references public.transactions (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  storage_path text not null,
  created_at timestamptz not null default now ()
);

create index if not exists transaction_photos_tx_idx
  on public.transaction_photos (transaction_id, created_at);

alter table public.transaction_photos enable row level security;

drop policy if exists "Owner can view own transaction photos" on public.transaction_photos;
create policy "Owner can view own transaction photos"
  on public.transaction_photos
  for select
  using (auth.uid () = user_id);

drop policy if exists "Owner can add photos to own transactions" on public.transaction_photos;
create policy "Owner can add photos to own transactions"
  on public.transaction_photos
  for insert
  with check (
    auth.uid () = user_id
    and exists (
      select 1 from public.transactions t
      where t.id = transaction_id and t.user_id = auth.uid ()
    )
  );

drop policy if exists "Owner can delete own transaction photos" on public.transaction_photos;
create policy "Owner can delete own transaction photos"
  on public.transaction_photos
  for delete
  using (auth.uid () = user_id);
