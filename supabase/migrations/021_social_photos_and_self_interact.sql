-- =============================================================
-- Migration 009: post photos + self-interaction RLS fix
--
-- 1. Fixes the Pass-1 RLS bug: the 006 INSERT policies on post_likes
--    and post_comments only allowed FRIENDS of the author to interact,
--    which blocked authors from liking/commenting their own posts
--    (no friends row can ever point from a user to themselves).
--    Permissive OR-policies now allow the author explicitly.
-- 2. Adds photo support to posts: a public image_url column backed by
--    the `post-images` Storage bucket (public reads, per-user folders
--    `${user_id}/…` so uploads/deletes can be RLS-scoped to the owner).
-- =============================================================

-- ---------- 1. Authors can interact with their own posts ----------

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

-- ---------- 2. posts.image_url ----------

alter table public.posts add column if not exists image_url text;

-- ---------- 3. post-images Storage bucket ----------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('post-images', 'post-images', true, 10485760,
        array['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/heic', 'image/heif'])
on conflict (id) do nothing;

-- Read: anyone (the bucket is public; this policy also lets the Storage
-- API resolve signed/public URLs cleanly).
create policy "Public can view post images"
  on storage.objects
  for select
  using (bucket_id = 'post-images');

-- Upload: authenticated users, only into their own `${user_id}/` folder.
create policy "Authenticated users can upload own post images"
  on storage.objects
  for insert
  with check (
    bucket_id = 'post-images'
    and auth.role () = 'authenticated'
    and (storage.foldername (name))[1] = auth.uid ()::text
  );

-- Delete: only the owner's own folder.
create policy "Users can delete own post images"
  on storage.objects
  for delete
  using (
    bucket_id = 'post-images'
    and (storage.foldername (name))[1] = auth.uid ()::text
  );
