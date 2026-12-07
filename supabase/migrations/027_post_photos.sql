-- =============================================================
-- Migration 027: multiple photos per post
-- Adds a post_photos table mirroring transaction_photos. The existing
-- posts.image_url column stays as the "primary" photo for backfill and
-- backward compatibility; the gallery renders all rows.
-- =============================================================

create table public.post_photos (
  id uuid primary key default gen_random_uuid (),
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  storage_path text not null,       -- path inside the post-images bucket
  created_at timestamptz not null default now ()
);

create index post_photos_post_idx
  on public.post_photos (post_id, created_at);

alter table public.post_photos enable row level security;

-- Photos of posts the viewer can already read (authors + their friends)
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

create policy "Author can delete own post photos"
  on public.post_photos
  for delete
  using (auth.uid () = user_id);

-- Backfill: the current image_url becomes the first gallery row
insert into public.post_photos (post_id, user_id, storage_path)
select
  p.id,
  p.author_id,
  -- posts.image_url stores a PUBLIC URL, not a storage path; derive the
  -- path from the URL's object key (post-images/<user_id>/<file>)
  'post-images/' ||
    regexp_replace(p.image_url, '^.*post-images/', '') as storage_path
from public.posts p
where p.image_url is not null
on conflict do nothing;
