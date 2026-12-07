-- =============================================================
-- Migration 019: remove the Groups module
-- The group-expenses feature has been removed from the product.
-- This drops all group tables, the balances view and their helpers.
-- Data loss warning: this permanently deletes groups, members,
-- invitations, expenses, splits and repayments.
-- =============================================================

drop view if exists public.group_member_balances;

drop table if exists public.repayments cascade;
drop table if exists public.expense_splits cascade;
drop table if exists public.group_expenses cascade;
drop table if exists public.group_invitations cascade;
drop table if exists public.group_members cascade;
drop table if exists public.expense_groups cascade;

drop function if exists public.is_group_member (uuid);
drop function if exists public.has_pending_invitation_to (uuid, uuid);
drop function if exists public.handle_invitation_accept ();
drop function if exists public.handle_invitation_decline ();
drop function if exists public.handle_invitation_created ();
drop function if exists public.fill_member_display_name ();
drop function if exists public.notify_group_invitation ();
drop function if exists public.validate_expense_split_items ();

-- Remove the group notification types from notifications
delete from public.notifications where type in (
  'group_invitation', 'group_expense', 'group_repayment'
);

-- Tighten the notifications type CHECK (group types no longer produced)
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
