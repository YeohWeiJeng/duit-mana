-- =============================================================
-- Migration 014 (v2): invitees can preview the group they are invited
-- to. v1's policy used a plain EXISTS over group_invitations; under
-- some role/RLS combinations the nested check silently failed. The
-- check now runs through a SECURITY DEFINER helper (same proven
-- pattern as is_group_member in 004), which reads the invitations
-- table with table-owner rights — immune to nested RLS.
-- =============================================================

drop policy if exists "Invited users can preview the group"
  on public.expense_groups;

drop function if exists public.has_pending_invitation_to (uuid, uuid);

create function public.has_pending_invitation_to (p_group_id uuid, p_user_id uuid)
returns boolean
language sql
security definer
set search_path = ''
stable
as $$
  select exists (
    select 1 from public.group_invitations
    where group_id = p_group_id
      and to_user = p_user_id
      and status = 'sent'
  )
$$;

create policy "Invited users can preview the group"
  on public.expense_groups
  for select
  using (public.has_pending_invitation_to (id, auth.uid ()));
