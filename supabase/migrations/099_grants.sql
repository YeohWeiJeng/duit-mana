-- =============================================================
-- Migration 099: API role grants (run LAST)
--
-- Newly created tables/functions don't always receive the default
-- Supabase API-role grants when created via the SQL Editor. Numbered
-- 99_ so it sorts after every other migration; re-run it after adding
-- any new tables to grant them access.
--
-- Safe to re-run at any time. RLS still restricts which rows each
-- role can touch — grants only allow the connection.
-- =============================================================

grant usage on schema public to anon, authenticated;

-- Logged-in users get full DML access; RLS restricts visible rows
grant all on all tables in schema public to authenticated;
grant all on all sequences in schema public to authenticated;
grant all on all functions in schema public to authenticated;

-- remove_friend RPC: only logged-in users may call it (revoke from
-- public/anon, then grant to authenticated)
revoke execute on function public.remove_friend (uuid) from public, anon;
grant execute on function public.remove_friend (uuid) to authenticated;

-- Anonymous visitors get nothing on tables (RLS still applies on top)
revoke all on all tables in schema public from anon;
