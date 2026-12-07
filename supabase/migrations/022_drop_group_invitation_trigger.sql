-- =============================================================
-- Migration 022: remove the dead group_invitation notification trigger
-- The Groups module was removed (migration 019), so no group
-- invitations can ever be created again. This drops the leftover
-- notification trigger/function and tightens the notifications type
-- CHECK to drop the group types.
-- =============================================================

-- Migration 019 already dropped the group_invitations table, so the
-- trigger (which lives on that table) went with it. Drop only if the
-- table still exists (fresh databases that skipped the group module).
do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'group_invitations'
  ) then
    drop trigger if exists on_group_invitation_created
      on public.group_invitations;
  end if;
end $$;
drop function if exists public.notify_group_invitation ();

-- Remove any group-type notification rows that may exist
delete from public.notifications where type in (
  'group_invitation', 'group_expense', 'group_repayment'
);

-- Tighten the notifications type CHECK to the surviving types
do $$
declare
  cname text;
begin
  select conname into cname
  from pg_constraint
  where conrelid = 'public.notifications'::regclass
    and contype = 'c'
    and pg_get_constraintdef(oid) like '%type%';
  if cname is not null then
    execute format('alter table public.notifications drop constraint %I', cname);
  end if;
end $$;

alter table public.notifications
  add constraint notifications_type_check
  check (type in (
    'friend_request', 'friend_request_accepted', 'post_like', 'post_comment'
  ));
