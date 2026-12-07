-- =============================================================
-- Migration 015: invited users hold a placeholder membership
-- Model change: inviting a user now creates a group_members row
-- immediately with role 'pending', so the owner can include them in
-- expenses right away (their shares count even before they accept).
-- - Accept: role flips pending → member (trigger, keeps splits).
-- - Decline: role flips pending → declined (row KEPT as a guest so
--   past splits/balances stay attributable to a name).
-- - Cancel by owner: role pending → declined as well (row kept).
-- The invitation table keeps the lifecycle record; the member row is
-- the single source of who-includes-in-splits.
-- =============================================================

-- Accept: pending → member (row already exists; just flip role)
create or replace function public.handle_invitation_accept ()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'accepted' and old.status = 'sent' then
    if not exists (
      select 1 from public.expense_groups g
      where g.id = new.group_id and g.status = 'active'
    ) then
      raise exception 'This group no longer exists or is closed.';
    end if;

    update public.group_members
    set role = 'member'
    where group_id = new.group_id and user_id = new.to_user and role = 'pending';
  end if;
  return new;
end;
$$;

-- Decline: pending → declined guest (row kept, still holds their splits)
create or replace function public.handle_invitation_decline ()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status in ('declined', 'cancelled') and old.status = 'sent' then
    update public.group_members
    set role = 'declined'
    where group_id = new.group_id and user_id = new.to_user and role = 'pending';
  end if;
  return new;
end;
$$;

drop trigger if exists on_group_invitation_accepted
  on public.group_invitations;
create trigger on_group_invitation_accepted
  after update of status on public.group_invitations
  for each row
  execute function public.handle_invitation_accept ();

drop trigger if exists on_group_invitation_responded
  on public.group_invitations;
create trigger on_group_invitation_responded
  after update of status on public.group_invitations
  for each row
  execute function public.handle_invitation_decline ();

-- Invite = insert BOTH the invitation row and the pending member row
create or replace function public.handle_invitation_created ()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  invitee_name text;
begin
  select p.full_name into invitee_name
  from public.profiles p
  where p.id = new.to_user;

  -- Skip if a member row already exists (re-invite edge case)
  if not exists (
    select 1 from public.group_members m
    where m.group_id = new.group_id and m.user_id = new.to_user
  ) then
    insert into public.group_members (group_id, user_id, display_name, role, is_external)
    values (new.group_id, new.to_user, coalesce(invitee_name, 'Invited'), 'pending', false);
  end if;
  return new;
end;
$$;

drop trigger if exists on_group_invitation_created_member
  on public.group_invitations;
create trigger on_group_invitation_created_member
  after insert on public.group_invitations
  for each row
  execute function public.handle_invitation_created ();

-- ---------- RLS: expose role to policies ----------
-- group_members role CHECK must allow 'pending' and 'declined'.
-- The original constraint was inline (auto-named); find it dynamically.
do $$
declare
  cname text;
begin
  select conname into cname
  from pg_constraint
  where conrelid = 'public.group_members'::regclass
    and contype = 'c'
    and pg_get_constraintdef(oid) like '%role%';

  if cname is not null then
    execute format('alter table public.group_members drop constraint %I', cname);
  end if;
end $$;

alter table public.group_members
  add constraint group_members_role_check
  check (role in ('owner', 'member', 'pending', 'declined'));
