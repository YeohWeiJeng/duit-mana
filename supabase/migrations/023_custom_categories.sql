-- =============================================================
-- Migration 023: custom categories
-- The categories table already reserved user_id (nullable = global
-- default, set = user's own custom category, per migration 002).
-- This adds the RLS policies that make custom categories usable:
-- users can create their own and manage them, while global defaults
-- stay read-only for everyone.
-- Also dedupes: a user cannot create two categories with the same
-- name + type (a partial unique index, allowing the same name across
-- different users and across custom/global).
-- =============================================================

-- One custom category per user per (name, type)
create unique index categories_user_name_type_unique_idx
  on public.categories (user_id, name, transaction_type)
  where user_id is not null;

-- Users read global defaults + their own (replaces the all-read policy)
drop policy if exists "Logged-in users can read categories"
  on public.categories;

create policy "Logged-in users can read global and own categories"
  on public.categories
  for select
  using (
    user_id is null or auth.uid () = user_id
  );

-- Create a custom category
create policy "Users can create own categories"
  on public.categories
  for insert
  with check (
    auth.uid () = user_id
    and transaction_type in ('expense', 'income')
  );

-- Edit / delete only their own (never the global defaults)
create policy "Users can update own categories"
  on public.categories
  for update
  using (auth.uid () = user_id)
  with check (auth.uid () = user_id);

create policy "Users can delete own categories"
  on public.categories
  for delete
  using (auth.uid () = user_id);
