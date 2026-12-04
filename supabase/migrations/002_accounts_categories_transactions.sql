-- =============================================================
-- Migration 002: accounts, categories, transactions
-- Personal finance core (Member 1)
-- =============================================================

-- ---------- accounts ----------
create table public.accounts (
  id uuid primary key default gen_random_uuid (),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  account_type text not null
    check (account_type in ('cash', 'ewallet', 'bank')),
  opening_balance numeric(12, 2) not null default 0,
  created_at timestamptz not null default now ()
);

alter table public.accounts enable row level security;

create policy "Owner full access to own accounts"
  on public.accounts
  for all
  using (auth.uid () = user_id)
  with check (auth.uid () = user_id);

-- ---------- categories ----------
-- Global defaults only for MVP. user_id reserved for custom categories later.
create table public.categories (
  id bigint generated always as identity primary key,
  name text not null,
  icon text,                          -- Lucide icon name
  transaction_type text not null
    check (transaction_type in ('expense', 'income')),
  user_id uuid references auth.users (id) on delete cascade
);

alter table public.categories enable row level security;

create policy "Logged-in users can read categories"
  on public.categories
  for select
  using (auth.role () = 'authenticated');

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
  ('Side Income', 'briefcase', 'income');

-- ---------- transactions ----------
create table public.transactions (
  id uuid primary key default gen_random_uuid (),
  user_id uuid not null references auth.users (id) on delete cascade,
  transaction_type text not null
    check (transaction_type in ('expense', 'income', 'transfer')),
  amount numeric(12, 2) not null check (amount > 0),
  category_id bigint references public.categories (id),
  account_id uuid not null references public.accounts (id) on delete cascade,
  to_account_id uuid references public.accounts (id),
  description text,
  transaction_date timestamptz not null default now (),
  location text,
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

create index transactions_user_date_idx
  on public.transactions (user_id, transaction_date desc);

alter table public.transactions enable row level security;

create policy "Owner full access to own transactions"
  on public.transactions
  for all
  using (auth.uid () = user_id)
  with check (auth.uid () = user_id);
