-- =============================================================
-- Migration 003: friends
--
-- This file owns:
--   public.friend_requests (with pending-unique partial index)
--   public.friends (two rows per friendship: a→b and b→a)
--   handle_friend_accept trigger (atomic friendship creation)
--   remove_friend RPC (removes both rows + request history)
--   indexes and RLS policies
-- =============================================================

-- ---------- friend_requests ----------
create table if not exists public.friend_requests (
  id uuid primary key default gen_random_uuid (),
  from_user uuid not null references auth.users (id) on delete cascade,
  to_user uuid not null references auth.users (id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now (),
  responded_at timestamptz,

  -- No duplicate pending requests, and nobody friends themselves
  constraint friend_request_no_self check (from_user <> to_user)
);

-- One pending request per pair per direction
create unique index if not exists friend_requests_pending_unique_idx
  on public.friend_requests (from_user, to_user)
  where status = 'pending';

alter table public.friend_requests enable row level security;

drop policy if exists "Sender can view own sent requests" on public.friend_requests;
create policy "Sender can view own sent requests"
  on public.friend_requests
  for select
  using (auth.uid () = from_user);

drop policy if exists "Receiver can view requests sent to them" on public.friend_requests;
create policy "Receiver can view requests sent to them"
  on public.friend_requests
  for select
  using (auth.uid () = to_user);

drop policy if exists "Sender can send requests" on public.friend_requests;
create policy "Sender can send requests"
  on public.friend_requests
  for insert
  with check (auth.uid () = from_user);

-- Only the receiver changes status (accept/decline)
drop policy if exists "Receiver can respond to requests" on public.friend_requests;
create policy "Receiver can respond to requests"
  on public.friend_requests
  for update
  using (auth.uid () = to_user)
  with check (auth.uid () = to_user);

drop policy if exists "Sender can cancel own pending request" on public.friend_requests;
create policy "Sender can cancel own pending request"
  on public.friend_requests
  for delete
  using (auth.uid () = from_user and status = 'pending');

-- ---------- friends ----------
-- Two rows per friendship (a→b and b→a) so RLS stays "own-row only".
create table if not exists public.friends (
  id uuid primary key default gen_random_uuid (),
  user_id uuid not null references auth.users (id) on delete cascade,
  friend_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now ()
);

create unique index if not exists friends_pair_unique_idx
  on public.friends (user_id, friend_id);

alter table public.friends enable row level security;

drop policy if exists "Owner reads own friend rows" on public.friends;
create policy "Owner reads own friend rows"
  on public.friends
  for select
  using (auth.uid () = user_id);

drop policy if exists "Owner inserts own friend rows" on public.friends;
create policy "Owner inserts own friend rows"
  on public.friends
  for insert
  with check (auth.uid () = user_id);

drop policy if exists "Owner removes own friend rows" on public.friends;
create policy "Owner removes own friend rows"
  on public.friends
  for delete
  using (auth.uid () = user_id);

-- ---------- friendship creation trigger ----------
-- When a request is accepted, insert BOTH friendship rows atomically,
-- so the two-row invariant cannot be forgotten by app code.
create or replace function public.handle_friend_accept ()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'accepted' and old.status = 'pending' then
    insert into public.friends (user_id, friend_id)
    values (new.from_user, new.to_user), (new.to_user, new.from_user)
    on conflict do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists on_friend_request_accepted on public.friend_requests;
create trigger on_friend_request_accepted
  after update of status on public.friend_requests
  for each row
  execute function public.handle_friend_accept ();

-- ---------- remove_friend RPC ----------
-- RLS on `friends` only lets a user delete THEIR OWN row, but a
-- friendship is stored as TWO rows (a->b and b->a). Unfriending must
-- remove both atomically, so this SECURITY DEFINER function runs with
-- the table owner's privileges after explicitly verifying the caller.
--
-- It also cleans up friend_requests rows between the pair so a fresh
-- request can be sent later (the pending-unique index would otherwise
-- block a retry in the same direction).
create or replace function public.remove_friend (target_friend_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Unauthenticated callers must never get in (RPC bypasses table RLS,
  -- so this function is the gatekeeper).
  if auth.uid () is null then
    raise exception 'You must be logged in to remove a friend.'
      using errcode = '42501';
  end if;

  -- Nobody unfriends themselves (they are never their own friend anyway,
  -- but this keeps the request cleanup below from wiping own rows).
  if target_friend_id = auth.uid () then
    raise exception 'You cannot remove yourself as a friend.'
      using errcode = '22023';
  end if;

  -- 1. Delete BOTH friendship rows: a->b and b->a.
  delete from public.friends
  where (user_id = auth.uid () and friend_id = target_friend_id)
     or (user_id = target_friend_id and friend_id = auth.uid ());

  -- 2. Remove any leftover request rows between the pair so a new
  --    friend request is possible later. Accepted/declined rows do not
  --    block (the unique index only covers 'pending'), but deleting
  --    them all keeps the request history consistent with the removal.
  delete from public.friend_requests
  where (from_user = auth.uid () and to_user = target_friend_id)
     or (from_user = target_friend_id and to_user = auth.uid ());
end;
$$;
