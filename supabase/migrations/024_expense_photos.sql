-- =============================================================
-- Migration 024: expense photos
-- Users can attach a photo (receipt photo, snapshot of the purchase)
-- to any personal transaction. Stored in a PRIVATE `expense-photos`
-- Storage bucket (per-user folders), displayed via short-lived signed
-- URLs so only the owner can ever view them.
-- =============================================================

-- Private bucket: 10 MB per image, image mime types only
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'expense-photos',
  'expense-photos',
  false,
  10485760,
  array['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/heic', 'image/heif']
)
on conflict (id) do nothing;

-- Read: owner only, via signed URLs (the API validates the signed token)
create policy "Owner can view own expense photos"
  on storage.objects
  for select
  using (
    bucket_id = 'expense-photos'
    and (storage.foldername (name))[1] = auth.uid ()::text
  );

-- Upload: authenticated users, only into their own `${user_id}/` folder
create policy "Owner can upload own expense photos"
  on storage.objects
  for insert
  with check (
    bucket_id = 'expense-photos'
    and auth.role () = 'authenticated'
    and (storage.foldername (name))[1] = auth.uid ()::text
  );

-- Delete: only the owner's own folder
create policy "Owner can delete own expense photos"
  on storage.objects
  for delete
  using (
    bucket_id = 'expense-photos'
    and (storage.foldername (name))[1] = auth.uid ()::text
  );

-- Transaction column: storage path of the attached photo
alter table public.transactions
  add column if not exists photo_url text;

comment on column public.transactions.photo_url is
  'Private Storage path (expense-photos/<user_id>/...) of an attached photo; displayed via signed URLs';
