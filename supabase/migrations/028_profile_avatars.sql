-- =============================================================
-- Migration 028: profile avatars
-- Private `avatars` bucket with per-user folders. Avatars are displayed
-- via short-lived signed URLs so only the owner (and the app while the
-- URL is valid) can view them.
-- =============================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'avatars',
  'avatars',
  false,
  5242880, -- 5 MB
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;

-- Read: owner only (signed URLs validate the token server-side)
create policy "Owner can view own avatar"
  on storage.objects
  for select
  using (
    bucket_id = 'avatars'
    and (storage.foldername (name))[1] = auth.uid ()::text
  );

-- Upload: owner only, into their own folder
create policy "Owner can upload own avatar"
  on storage.objects
  for insert
  with check (
    bucket_id = 'avatars'
    and auth.role () = 'authenticated'
    and (storage.foldername (name))[1] = auth.uid ()::text
  );

-- Replace/delete: owner only
create policy "Owner can update own avatar"
  on storage.objects
  for update
  using (
    bucket_id = 'avatars'
    and (storage.foldername (name))[1] = auth.uid ()::text
  );

create policy "Owner can delete own avatar"
  on storage.objects
  for delete
  using (
    bucket_id = 'avatars'
    and (storage.foldername (name))[1] = auth.uid ()::text
  );

-- -------------------------------------------------------------
-- Grants for the new bucket policies' underlying objects (recurring
-- issue — see FIXES_LOG.md Fix 001 and migration 099)
-- -------------------------------------------------------------
grant usage on schema public to anon, authenticated;
grant all on all tables in schema public to authenticated;
grant all on all sequences in schema public to authenticated;
grant all on all functions in schema public to authenticated;
