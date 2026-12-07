-- =============================================================
-- Migration 012: allow members to delete group expenses
-- 005 created SELECT + INSERT policies for group_expenses but no
-- DELETE policy, so RLS silently denied every delete. Any group
-- member may delete an expense (balances re-derive from the view).
-- Splits cascade via the FK (on delete cascade).
-- =============================================================

create policy "Members can delete group expenses"
  on public.group_expenses
  for delete
  using (public.is_group_member (group_id));
