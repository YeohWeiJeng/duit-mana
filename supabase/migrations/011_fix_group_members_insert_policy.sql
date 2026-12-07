-- =============================================================
-- Migration 011: fix group_members insert policy for direct-add
-- The 004 policy only allowed inserting external members or self,
-- blocking direct-add of registered friends. Direct-add is the
-- agreed MVP design, so the owner may add any member row.
-- =============================================================

drop policy if exists "Owner can add members" on public.group_members;

create policy "Owner can add members"
  on public.group_members
  for insert
  with check (
    exists (
      select 1 from public.expense_groups g
      where g.id = group_id and g.owner_id = auth.uid ()
    )
  );
