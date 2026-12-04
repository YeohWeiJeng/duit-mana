-- =============================================================
-- Migration 003: friends (friend_requests + friends)
-- Social module (Member 2)
-- =============================================================

-- ---------- friend_requests ----------
create table public.friend_requests (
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
create unique index friend_requests_pending_unique_idx
  on public.friend_requests (from_user, to_user)
  where status = 'pending';

alter table public.friend_requests enable row level security;

create policy "Sender can view own sent requests"
  on public.friend_requests
  for select
  using (auth.uid () = from_user);

create policy "Receiver can view requests sent to them"
  on public.friend_requests
  for select
  using (auth.uid () = to_user);

create policy "Sender can send requests"
  on public.friend_requests
  for insert
  with check (auth.uid () = from_user);

-- Only the receiver changes status (accept/decline)
create policy "Receiver can respond to requests"
  on public.friend_requests
  for update
  using (auth.uid () = to_user)
  with check (auth.uid () = to_user);

create policy "Sender can cancel own pending request"
  on public.friend_requests
  for delete
  using (auth.uid () = from_user and status = 'pending');

-- ---------- friends ----------
-- Two rows per friendship (a→b and b→a) so RLS stays "own-row only".
create table public.friends (
  id uuid primary key default gen_random_uuid (),
  user_id uuid not null references auth.users (id) on delete cascade,
  friend_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now ()
);

create unique index friends_pair_unique_idx
  on public.friends (user_id, friend_id);

alter table public.friends enable row level security;

create policy "Owner reads own friend rows"
  on public.friends
  for select
  using (auth.uid () = user_id);

create policy "Owner inserts own friend rows"
  on public.friends
  for insert
  with check (auth.uid () = user_id);

create policy "Owner removes own friend rows"
  on public.friends
  for delete
  using (auth.uid () = user_id);

-- ---------- friendship creation trigger ----------
-- When a request is accepted, insert BOTH friendship rows atomically,
-- so the two-row invariant cannot be forgotten by app code.
create function public.handle_friend_accept ()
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

create trigger on_friend_request_accepted
  after update of status on public.friend_requests
  for each row
  execute function public.handle_friend_accept ();
