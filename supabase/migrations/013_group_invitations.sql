-- =============================================================
-- Migration 013: group invitations
-- Owners invite registered users; the invitee accepts or declines.
-- Full lifecycle: sent → accepted / declined / cancelled. Re-inviting
-- a declined user = new row (history preserved). Accepting inserts the
-- group_members row via trigger; declining/cancelling never does.
-- =============================================================

create table public.group_invitations (
  id uuid primary key default gen_random_uuid (),
  group_id uuid not null references public.expense_groups (id) on delete cascade,
  from_user uuid not null references auth.users (id) on delete cascade,
  to_user uuid not null references auth.users (id) on delete cascade,
  status text not null default 'sent'
    check (status in ('sent', 'accepted', 'declined', 'cancelled')),
  created_at timestamptz not null default now (),
  responded_at timestamptz,

  constraint invitation_no_self check (from_user <> to_user)
);

-- One PENDING invitation per (group, invitee) — re-invite after decline
-- creates a new row.
create unique index group_invitations_pending_unique_idx
  on public.group_invitations (group_id, to_user)
  where status = 'sent';

alter table public.group_invitations enable row level security;

create policy "Owner can view own sent invitations"
  on public.group_invitations
  for select
  using (auth.uid () = from_user);

create policy "Invitee can view invitations sent to them"
  on public.group_invitations
  for select
  using (auth.uid () = to_user);

create policy "Group owner can invite"
  on public.group_invitations
  for insert
  with check (
    auth.uid () = from_user
    and exists (
      select 1 from public.expense_groups g
      where g.id = group_id and g.owner_id = auth.uid ()
    )
  );

-- Only the invitee responds (accept/decline); only the owner cancels
create policy "Invitee can respond to own invitation"
  on public.group_invitations
  for update
  using (auth.uid () = to_user)
  with check (auth.uid () = to_user);

create policy "Owner can cancel own pending invitation"
  on public.group_invitations
  for delete
  using (auth.uid () = from_user and status = 'sent');

-- ---------- accepting inserts the membership row ----------
create function public.handle_invitation_accept ()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  g_owner uuid;
  inviter_name text;
begin
  if new.status = 'accepted' and old.status = 'sent' then
    -- Guard: group must still exist and be active
    if not exists (
      select 1 from public.expense_groups g
      where g.id = new.group_id and g.status = 'active'
    ) then
      raise exception 'This group no longer exists or is closed.';
    end if;

    -- Skip if already a member (re-invite edge case)
    if not exists (
      select 1 from public.group_members m
      where m.group_id = new.group_id and m.user_id = new.to_user
    ) then
      insert into public.group_members (group_id, user_id, display_name, role, is_external)
      values (new.group_id, new.to_user, '', 'member', false);
    end if;
  end if;
  return new;
end;
$$;

create trigger on_group_invitation_accepted
  after update of status on public.group_invitations
  for each row
  execute function public.handle_invitation_accept ();

-- ---------- auto-fill the member display name from the profile ----------
create function public.fill_member_display_name ()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  name text;
begin
  select p.full_name into name
  from public.profiles p
  where p.id = new.user_id;

  if coalesce(new.display_name, '') = '' and name is not null then
    new.display_name := name;
  end if;
  return new;
end;
$$;

create trigger on_member_display_name
  before insert on public.group_members
  for each row
  execute function public.fill_member_display_name ();

-- ---------- notification (matches migration 007 pattern) ----------
create function public.notify_group_invitation ()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.create_notification (
    new.to_user, 'group_invitation', new.id, '/groups'
  );
  return new;
end;
$$;

create trigger on_group_invitation_created
  after insert on public.group_invitations
  for each row
  execute function public.notify_group_invitation ();
