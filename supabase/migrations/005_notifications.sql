-- =============================================================
-- Migration 005: notifications
--
-- This file owns:
--   public.notifications (type CHECK limited to the 4 event types:
--     friend_request, friend_request_accepted, post_like, post_comment)
--   create_notification helper (SECURITY DEFINER)
--   friend + social notification triggers
--   indexes and RLS policies
-- =============================================================

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid (),
  user_id uuid not null references auth.users (id) on delete cascade,
  type text not null check (type in (
    'friend_request',
    'friend_request_accepted',
    'post_like',
    'post_comment'
  )),
  ref_id uuid,                -- polymorphic: id of the source row
  ref_link text,              -- frontend route to open, e.g. /friends
  is_read boolean not null default false,
  created_at timestamptz not null default now ()
);

create index if not exists notifications_user_idx
  on public.notifications (user_id, created_at desc);

alter table public.notifications enable row level security;

drop policy if exists "Recipient can view own notifications" on public.notifications;
create policy "Recipient can view own notifications"
  on public.notifications
  for select
  using (auth.uid () = user_id);

-- Recipient can only flip is_read on their own rows
drop policy if exists "Recipient can mark own notifications read" on public.notifications;
create policy "Recipient can mark own notifications read"
  on public.notifications
  for update
  using (auth.uid () = user_id)
  with check (auth.uid () = user_id);

-- Rows are created by SECURITY DEFINER triggers only — no client INSERT policy.

-- ---------- helper: insert a notification ----------
create or replace function public.create_notification (
  p_user_id uuid,
  p_type text,
  p_ref_id uuid,
  p_ref_link text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Never notify a user about their own action
  if p_user_id = auth.uid () then
    return;
  end if;
  insert into public.notifications (user_id, type, ref_id, ref_link)
  values (p_user_id, p_type, p_ref_id, p_ref_link);
end;
$$;

-- ---------- triggers ----------

-- Friend request sent → notify receiver
create or replace function public.notify_friend_request ()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.create_notification (
    new.to_user, 'friend_request', new.id, '/friends'
  );
  return new;
end;
$$;

drop trigger if exists on_friend_request_created on public.friend_requests;
create trigger on_friend_request_created
  after insert on public.friend_requests
  for each row
  execute function public.notify_friend_request ();

-- Friend request accepted → notify sender
create or replace function public.notify_friend_accepted ()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'accepted' and old.status = 'pending' then
    perform public.create_notification (
      new.from_user, 'friend_request_accepted', new.id, '/friends'
    );
  end if;
  return new;
end;
$$;

drop trigger if exists on_friend_request_responded on public.friend_requests;
create trigger on_friend_request_responded
  after update of status on public.friend_requests
  for each row
  execute function public.notify_friend_accepted ();

-- Post like → notify post author
create or replace function public.notify_post_like ()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  author uuid;
begin
  select p.author_id into author from public.posts p where p.id = new.post_id;
  perform public.create_notification (author, 'post_like', new.post_id, '/community');
  return new;
end;
$$;

drop trigger if exists on_post_liked on public.post_likes;
create trigger on_post_liked
  after insert on public.post_likes
  for each row
  execute function public.notify_post_like ();

-- Post comment → notify post author
create or replace function public.notify_post_comment ()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  author uuid;
begin
  select p.author_id into author from public.posts p where p.id = new.post_id;
  perform public.create_notification (author, 'post_comment', new.post_id, '/community');
  return new;
end;
$$;

drop trigger if exists on_post_commented on public.post_comments;
create trigger on_post_commented
  after insert on public.post_comments
  for each row
  execute function public.notify_post_comment ();
