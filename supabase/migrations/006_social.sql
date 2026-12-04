-- =============================================================
-- Migration 006: social feed
-- posts + post_likes + post_comments
-- MVP: single-transaction posts. Amount is NEVER copied onto posts —
-- friends read it by joining transactions, gated by hide_amount.
-- =============================================================

-- ---------- posts ----------
create table public.posts (
  id uuid primary key default gen_random_uuid (),
  author_id uuid not null references auth.users (id) on delete cascade,
  content text not null,
  transaction_id uuid references public.transactions (id) on delete set null,
  hide_amount boolean not null default false,
  like_count int not null default 0,
  comment_count int not null default 0,
  created_at timestamptz not null default now ()
);

alter table public.posts enable row level security;

-- Author sees own posts; friends see them too
create policy "Author and friends can view posts"
  on public.posts
  for select
  using (
    auth.uid () = author_id
    or exists (
      select 1 from public.friends f
      where f.user_id = auth.uid () and f.friend_id = author_id
    )
  );

create policy "Author can create posts"
  on public.posts
  for insert
  with check (
    auth.uid () = author_id
    -- Shared transaction (if any) must belong to the author
    and (
      transaction_id is null
      or exists (
        select 1 from public.transactions t
        where t.id = transaction_id and t.user_id = auth.uid ()
      )
    )
  );

create policy "Author can edit own posts"
  on public.posts
  for update
  using (auth.uid () = author_id)
  with check (auth.uid () = author_id);

create policy "Author can delete own posts"
  on public.posts
  for delete
  using (auth.uid () = author_id);

-- ---------- post_likes ----------
create table public.post_likes (
  id uuid primary key default gen_random_uuid (),
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now ()
);

create unique index post_likes_unique_idx
  on public.post_likes (post_id, user_id);

alter table public.post_likes enable row level security;

create policy "Friends can view likes"
  on public.post_likes
  for select
  using (
    exists (
      select 1 from public.posts p
      where p.id = post_id
        and (
          p.author_id = auth.uid ()
          or exists (
            select 1 from public.friends f
            where f.user_id = auth.uid () and f.friend_id = p.author_id
          )
        )
    )
  );

create policy "Friends can like posts"
  on public.post_likes
  for insert
  with check (
    auth.uid () = user_id
    and exists (
      select 1 from public.posts p
      join public.friends f
        on f.user_id = auth.uid () and f.friend_id = p.author_id
      where p.id = post_id
    )
  );

create policy "Users can unlike own likes"
  on public.post_likes
  for delete
  using (auth.uid () = user_id);

-- ---------- post_comments ----------
create table public.post_comments (
  id uuid primary key default gen_random_uuid (),
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  content text not null,
  created_at timestamptz not null default now ()
);

alter table public.post_comments enable row level security;

-- Same read rule as likes
create policy "Friends can view comments"
  on public.post_comments
  for select
  using (
    exists (
      select 1 from public.posts p
      where p.id = post_id
        and (
          p.author_id = auth.uid ()
          or exists (
            select 1 from public.friends f
            where f.user_id = auth.uid () and f.friend_id = p.author_id
          )
        )
    )
  );

create policy "Friends can comment on posts"
  on public.post_comments
  for insert
  with check (
    auth.uid () = user_id
    and exists (
      select 1 from public.posts p
      join public.friends f
        on f.user_id = auth.uid () and f.friend_id = p.author_id
      where p.id = post_id
    )
  );

create policy "Users can delete own comments"
  on public.post_comments
  for delete
  using (auth.uid () = user_id);

-- ---------- counters (anti-drift: triggers maintain counts) ----------
create function public.handle_post_like_count ()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    update public.posts set like_count = like_count + 1 where id = new.post_id;
  elsif tg_op = 'DELETE' then
    update public.posts set like_count = like_count - 1 where id = old.post_id;
  end if;
  return null;
end;
$$;

create trigger on_post_like_change
  after insert or delete on public.post_likes
  for each row
  execute function public.handle_post_like_count ();

create function public.handle_post_comment_count ()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    update public.posts set comment_count = comment_count + 1 where id = new.post_id;
  elsif tg_op = 'DELETE' then
    update public.posts set comment_count = comment_count - 1 where id = old.post_id;
  end if;
  return null;
end;
$$;

create trigger on_post_comment_change
  after insert or delete on public.post_comments
  for each row
  execute function public.handle_post_comment_count ();
