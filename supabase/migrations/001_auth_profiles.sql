-- =============================================================
-- Migration 001: profiles table
-- Creates a public profile row for every user who registers.
-- =============================================================

-- 1. The profiles table
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  avatar_url text,
  created_at timestamptz not null default now ()
);

-- 2. Automatically create a profile when a user signs up.
--    The display name comes from the signup metadata (we pass
--    it from the Register page as data.full_name).
create function public.handle_new_user ()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, new.raw_user_meta_data ->> 'full_name');
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user ();

-- 3. Row Level Security: users can only see and edit their own profile
alter table public.profiles enable row level security;

create policy "Users can view their own profile"
  on public.profiles
  for select
  using (auth.uid () = id);

-- Viewing other users' profiles is needed later for the social
-- feed (Member 2), so allow all logged-in users to read profiles.
create policy "Logged-in users can view all profiles"
  on public.profiles
  for select
  using (auth.role () = 'authenticated');

create policy "Users can update their own profile"
  on public.profiles
  for update
  using (auth.uid () = id);
