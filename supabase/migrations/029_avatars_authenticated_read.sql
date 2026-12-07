-- =============================================================
-- Migration 029: avatars readable by all authenticated users
-- The 028 SELECT policy was owner-only, so friends/community viewers
-- could not create signed URLs for other users' avatars — avatar
-- images failed to load across the app (posts, comments, friends).
-- Mirrors profiles visibility: any authenticated user can read (and
-- thus sign) avatar files; writes remain strictly owner-only.
-- =============================================================

drop policy if exists "Owner can view own avatar"
  on storage.objects;

create policy "Authenticated users can view avatars"
  on storage.objects
  for select
  using (
    bucket_id = 'avatars'
    and auth.role () = 'authenticated'
  );
