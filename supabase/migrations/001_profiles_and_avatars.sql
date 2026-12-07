-- =============================================================
-- Migration 001: profiles + avatars
--
-- This file owns:
--   public.profiles (id, full_name, avatar_url, preferences, created_at)
--   handle_new_user trigger (auto-create profile on signup)
--   profiles RLS policies
--   `avatars` Storage bucket (private; readable by any authenticated
--     user so friends/community can sign avatar URLs, writes owner-only)
-- =============================================================

-- ---------- profiles ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  avatar_url text,
  -- App preferences held as JSONB; missing keys fall back to sensible
  -- defaults in the app (default_account_id, monthly_budget,
  -- default_expenses_period, discreet_mode, private_amounts_by_default,
  -- notify_social, notify_budget).
  preferences jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now ()
);

comment on column public.profiles.preferences is
  'User app preferences as JSONB; shape documented in Profile.jsx getPreferences';

-- Case-insensitive name index: the Add Friend search filters with
-- ilike '%term%', which cannot use a plain btree index — this trigram
-- index keeps profile search fast as the user base grows.
create extension if not exists pg_trgm;
create index if not exists profiles_full_name_trgm_idx
  on public.profiles using gin (full_name gin_trgm_ops);

-- ---------- auto-create profile on signup ----------
-- The display name comes from the signup metadata (we pass it from the
-- Register page as data.full_name).
create or replace function public.handle_new_user ()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, new.raw_user_meta_data ->> 'full_name')
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user ();

-- ---------- RLS ----------
alter table public.profiles enable row level security;

-- Viewing other users' profiles is needed for the social feed, so all
-- logged-in users can read profiles.
drop policy if exists "Logged-in users can view all profiles" on public.profiles;
create policy "Logged-in users can view all profiles"
  on public.profiles
  for select
  using (auth.role () = 'authenticated');

drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile"
  on public.profiles
  for update
  using (auth.uid () = id)
  with check (auth.uid () = id);

-- ---------- avatars Storage bucket ----------
-- Private bucket, per-user folders `${user_id}/…`; displayed via
-- short-lived signed URLs. SELECT is open to any authenticated user
-- (avatars appear on posts, comments and friends lists) while
-- INSERT/UPDATE/DELETE stay strictly owner-only.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'avatars',
  'avatars',
  false,
  5242880, -- 5 MB
  array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']
)
on conflict (id) do nothing;

drop policy if exists "Owner can view own avatar" on storage.objects;
drop policy if exists "Authenticated users can view avatars" on storage.objects;
create policy "Authenticated users can view avatars"
  on storage.objects
  for select
  using (
    bucket_id = 'avatars'
    and auth.role () = 'authenticated'
  );

drop policy if exists "Owner can upload own avatar" on storage.objects;
create policy "Owner can upload own avatar"
  on storage.objects
  for insert
  with check (
    bucket_id = 'avatars'
    and auth.role () = 'authenticated'
    and (storage.foldername (name))[1] = auth.uid ()::text
  );

drop policy if exists "Owner can update own avatar" on storage.objects;
create policy "Owner can update own avatar"
  on storage.objects
  for update
  using (
    bucket_id = 'avatars'
    and (storage.foldername (name))[1] = auth.uid ()::text
  );

drop policy if exists "Owner can delete own avatar" on storage.objects;
create policy "Owner can delete own avatar"
  on storage.objects
  for delete
  using (
    bucket_id = 'avatars'
    and (storage.foldername (name))[1] = auth.uid ()::text
  );
