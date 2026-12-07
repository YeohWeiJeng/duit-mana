-- =============================================================
-- Migration 016: owner can delete pending/declined member rows
-- The 004 delete policy only allowed role = 'member'. Since 015 the
-- lifecycle keeps rows as 'pending'/'declined', so hard-removing a
-- declined guest (owner's explicit choice) was silently denied by RLS.
-- =============================================================

drop policy if exists "Owner can remove members" on public.group_members;

create policy "Owner can remove members"
  on public.group_members
  for delete
  using (
    exists (
      select 1 from public.expense_groups g
      where g.id = group_id and g.owner_id = auth.uid ()
    )
    and role in ('member', 'pending', 'declined')
    -- the owner row itself can never be removed
  );
