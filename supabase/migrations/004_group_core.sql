-- =============================================================
-- Migration 004: group core
-- expense_groups + group_members (+ membership helper)
-- Design note: members may be EXTERNAL (not registered in the app),
-- so group_members.user_id is nullable and every member has a
-- display_name. expense_splits / repayments reference these member
-- rows, never auth users directly.
--
-- ORDER MATTERS: create tables first, then the is_group_member()
-- function (it queries group_members), then the RLS policies that
-- call the function.
-- =============================================================

-- ---------- expense_groups ----------
create table public.expense_groups (
  id uuid primary key default gen_random_uuid (),
  name text not null,
  description text,
  owner_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'active'
    check (status in ('active', 'closed')),
  created_at timestamptz not null default now (),
  closed_at timestamptz
);

-- ---------- group_members ----------
create table public.group_members (
  id uuid primary key default gen_random_uuid (),
  group_id uuid not null references public.expense_groups (id) on delete cascade,
  user_id uuid references auth.users (id) on delete cascade,  -- NULL = external member
  display_name text not null,         -- real name (app user) or chosen name (external)
  is_external boolean not null default false,
  role text not null default 'member'
    check (role in ('owner', 'member')),
  joined_at timestamptz not null default now ()
);

-- A registered user joins a group only once (external members have no
-- user_id, so uniqueness cannot apply to them)
create unique index group_members_user_unique_idx
  on public.group_members (group_id, user_id)
  where user_id is not null;

-- ---------- membership helper (used by RLS across group tables) ----------
-- SECURITY DEFINER avoids RLS recursion: the policy on group_members
-- would otherwise query group_members itself.
create function public.is_group_member (p_group_id uuid)
returns boolean
language sql
security definer
set search_path = ''
stable
as $$
  select exists (
    select 1 from public.group_members
    where group_id = p_group_id
      and user_id = auth.uid ()
  )
$$;

-- ---------- RLS ----------
alter table public.expense_groups enable row level security;

-- Members read; owner manages. Membership check via helper above.
create policy "Group members can view their groups"
  on public.expense_groups
  for select
  using (public.is_group_member (id));

create policy "Owner can view own groups"
  on public.expense_groups
  for select
  using (auth.uid () = owner_id);

create policy "Logged-in users can create groups"
  on public.expense_groups
  for insert
  with check (auth.uid () = owner_id);

create policy "Owner can update own groups"
  on public.expense_groups
  for update
  using (auth.uid () = owner_id)
  with check (auth.uid () = owner_id);

alter table public.group_members enable row level security;

create policy "Members can view member lists"
  on public.group_members
  for select
  using (
    public.is_group_member (group_id)
    or exists (
      select 1 from public.expense_groups g
      where g.id = group_id and g.owner_id = auth.uid ()
    )
  );

create policy "Owner can add members"
  on public.group_members
  for insert
  with check (
    exists (
      select 1 from public.expense_groups g
      where g.id = group_id and g.owner_id = auth.uid ()
    )
    -- The owner account itself is always the creator row
    and (user_id is null or user_id = auth.uid () or is_external = true)
  );

create policy "Owner can remove members"
  on public.group_members
  for delete
  using (
    exists (
      select 1 from public.expense_groups g
      where g.id = group_id and g.owner_id = auth.uid ()
    )
    and role = 'member'   -- the owner row itself can never be removed
  );
