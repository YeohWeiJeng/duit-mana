-- =============================================================
-- Migration 025: multiple photos per transaction
-- Replaces the single photo_url column with a photo table so a
-- transaction can carry any number of photos. Existing single photos
-- are migrated over; the old column is dropped.
-- =============================================================

create table public.transaction_photos (
  id uuid primary key default gen_random_uuid (),
  transaction_id uuid not null references public.transactions (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  storage_path text not null,       -- path inside the expense-photos bucket
  created_at timestamptz not null default now ()
);

create index transaction_photos_tx_idx
  on public.transaction_photos (transaction_id, created_at);

alter table public.transaction_photos enable row level security;

-- Owner-only access (photos are private, per-user folders)
create policy "Owner can view own transaction photos"
  on public.transaction_photos
  for select
  using (auth.uid () = user_id);

create policy "Owner can add photos to own transactions"
  on public.transaction_photos
  for insert
  with check (
    auth.uid () = user_id
    and exists (
      select 1 from public.transactions t
      where t.id = transaction_id and t.user_id = auth.uid ()
    )
  );

create policy "Owner can delete own transaction photos"
  on public.transaction_photos
  for delete
  using (auth.uid () = user_id);

-- Migrate any existing single photo over
insert into public.transaction_photos (transaction_id, user_id, storage_path)
select id, user_id, photo_url
from public.transactions
where photo_url is not null;

alter table public.transactions
  drop column if exists photo_url;
