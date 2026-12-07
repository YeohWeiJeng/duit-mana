-- =============================================================
-- Migration 004: social
--
-- This file owns:
--   public.posts (incl. image_url and the transaction snapshot
--     columns: transaction_title/category/merchant/amount)
--   public.post_photos (multiple photos per post; image_url stays as
--     the primary/backward-compatible field)
--   public.post_likes, public.post_comments
--   like/comment counter triggers
--   `post-images` Storage bucket (public bucket, per-user folders)
--   RLS: audience = author + friends; authors may also like/comment
--     their OWN posts
-- =============================================================

-- ---------- posts ----------
-- Amount is NEVER copied onto posts for display — friends read the
-- snapshot amount, gated by hide_amount at read time in the API.
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid (),
  author_id uuid not null references auth.users (id) on delete cascade,
  content text not null,
  transaction_id uuid references public.transactions (id) on delete set null,
  hide_amount boolean not null default false,
  image_url text,                     -- primary photo (public URL, post-images bucket)
  -- Snapshot of the attached transaction's display fields (written by
  -- the author, who can read their own transaction; friends see these
  -- without any access to the author's private tables)
  transaction_title text,
  transaction_category text,
  transaction_merchant text,
  transaction_amount numeric(12, 2),
  like_count int not null default 0,
  comment_count int not null default 0,
  created_at timestamptz not null default now ()
);

comment on column public.posts.image_url is
  'Primary post photo: public URL inside the post-images bucket; the full gallery lives in post_photos';
comment on column public.posts.transaction_title is
  'Snapshot of the attached transaction''s title, written by the author on create/edit';
comment on column public.posts.transaction_category is
  'Snapshot of the attached transaction''s category name';
comment on column public.posts.transaction_merchant is
  'Snapshot of the attached transaction''s merchant (nullable)';
comment on column public.posts.transaction_amount is
  'Snapshot of the attached transaction''s amount; the API nulls it at read time when hide_amount is true';

alter table public.posts enable row level security;

-- Author sees own posts; friends see them too
drop policy if exists "Author and friends can view posts" on public.posts;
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

drop policy if exists "Author can create posts" on public.posts;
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

drop policy if exists "Author can edit own posts" on public.posts;
create policy "Author can edit own posts"
  on public.posts
  for update
  using (auth.uid () = author_id)
  with check (auth.uid () = author_id);

drop policy if exists "Author can delete own posts" on public.posts;
create policy "Author can delete own posts"
  on public.posts
  for delete
  using (auth.uid () = author_id);

-- ---------- post_likes ----------
create table if not exists public.post_likes (
  id uuid primary key default gen_random_uuid (),
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now ()
);

create unique index if not exists post_likes_unique_idx
  on public.post_likes (post_id, user_id);

alter table public.post_likes enable row level security;

drop policy if exists "Friends can view likes" on public.post_likes;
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

-- Friends of the author can like…
drop policy if exists "Friends can like posts" on public.post_likes;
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

-- …and the author can like their own post (no friends row can ever
-- point from a user to themselves)
drop policy if exists "Authors can like own posts" on public.post_likes;
create policy "Authors can like own posts"
  on public.post_likes
  for insert
  with check (
    auth.uid () = user_id
    and exists (
      select 1 from public.posts p
      where p.id = post_id and p.author_id = auth.uid ()
    )
  );

drop policy if exists "Users can unlike own likes" on public.post_likes;
create policy "Users can unlike own likes"
  on public.post_likes
  for delete
  using (auth.uid () = user_id);

-- ---------- post_comments ----------
create table if not exists public.post_comments (
  id uuid primary key default gen_random_uuid (),
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  content text not null,
  created_at timestamptz not null default now ()
);

alter table public.post_comments enable row level security;

-- Same read rule as likes
drop policy if exists "Friends can view comments" on public.post_comments;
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

drop policy if exists "Friends can comment on posts" on public.post_comments;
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

-- Author can comment on their own post
drop policy if exists "Authors can comment on own posts" on public.post_comments;
create policy "Authors can comment on own posts"
  on public.post_comments
  for insert
  with check (
    auth.uid () = user_id
    and exists (
      select 1 from public.posts p
      where p.id = post_id and p.author_id = auth.uid ()
    )
  );

drop policy if exists "Users can delete own comments" on public.post_comments;
create policy "Users can delete own comments"
  on public.post_comments
  for delete
  using (auth.uid () = user_id);

-- ---------- post_photos ----------
-- A post can carry any number of photos (paths inside the post-images
-- bucket). posts.image_url stays as the primary/backward-compatible
-- field; the gallery renders all rows.
create table if not exists public.post_photos (
  id uuid primary key default gen_random_uuid (),
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  storage_path text not null,
  created_at timestamptz not null default now ()
);

create index if not exists post_photos_post_idx
  on public.post_photos (post_id, created_at);

alter table public.post_photos enable row level security;

-- Photos of posts the viewer can already read (authors + their friends)
drop policy if exists "Post audience can view post photos" on public.post_photos;
create policy "Post audience can view post photos"
  on public.post_photos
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

-- Upload: authors only, into their own post-images folder
drop policy if exists "Author can add photos to own posts" on public.post_photos;
create policy "Author can add photos to own posts"
  on public.post_photos
  for insert
  with check (
    auth.uid () = user_id
    and exists (
      select 1 from public.posts p
      where p.id = post_id and p.author_id = auth.uid ()
    )
  );

drop policy if exists "Author can delete own post photos" on public.post_photos;
create policy "Author can delete own post photos"
  on public.post_photos
  for delete
  using (auth.uid () = user_id);

-- ---------- counter triggers (anti-drift: counts maintained in DB) ----------
create or replace function public.handle_post_like_count ()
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

drop trigger if exists on_post_like_change on public.post_likes;
create trigger on_post_like_change
  after insert or delete on public.post_likes
  for each row
  execute function public.handle_post_like_count ();

create or replace function public.handle_post_comment_count ()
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

drop trigger if exists on_post_comment_change on public.post_comments;
create trigger on_post_comment_change
  after insert or delete on public.post_comments
  for each row
  execute function public.handle_post_comment_count ();

-- ---------- post-images Storage bucket ----------
-- PUBLIC bucket (anyone can view via public/signed URLs) with per-user
-- folders `${user_id}/…` so uploads/deletes are RLS-scoped to the owner.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('post-images', 'post-images', true, 10485760,
        array['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/heic', 'image/heif'])
on conflict (id) do nothing;

-- Read: anyone (the bucket is public; this policy also lets the Storage
-- API resolve signed/public URLs cleanly).
drop policy if exists "Public can view post images" on storage.objects;
create policy "Public can view post images"
  on storage.objects
  for select
  using (bucket_id = 'post-images');

-- Upload: authenticated users, only into their own `${user_id}/` folder.
drop policy if exists "Authenticated users can upload own post images" on storage.objects;
create policy "Authenticated users can upload own post images"
  on storage.objects
  for insert
  with check (
    bucket_id = 'post-images'
    and auth.role () = 'authenticated'
    and (storage.foldername (name))[1] = auth.uid ()::text
  );

-- Delete: only the owner's own folder.
drop policy if exists "Users can delete own post images" on storage.objects;
create policy "Users can delete own post images"
  on storage.objects
  for delete
  using (
    bucket_id = 'post-images'
    and (storage.foldername (name))[1] = auth.uid ()::text
  );
