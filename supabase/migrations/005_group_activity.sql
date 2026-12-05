-- =============================================================
-- Migration 005: group activity
-- group_expenses + expense_splits + repayments + balances view
-- Design notes:
-- - Splits/repayments reference group_members rows (member_id), so
--   external (non-app) members participate in money math.
-- - Repayments are recorded between members INSIDE the group only;
--   they are never personal transactions (no double-counting).
-- - Balances are DERIVED via a view, never stored (anti-drift rule).
-- =============================================================

-- ---------- group_expenses ----------
create table public.group_expenses (
  id uuid primary key default gen_random_uuid (),
  group_id uuid not null references public.expense_groups (id) on delete cascade,
  payer_member_id uuid not null references public.group_members (id) on delete cascade,
  description text not null,
  amount numeric(12, 2) not null check (amount > 0),
  split_mode text not null default 'equal'
    check (split_mode in ('equal', 'custom')),
  expense_date timestamptz not null default now (),
  created_at timestamptz not null default now (),
  created_by uuid not null references auth.users (id) on delete cascade
);

alter table public.group_expenses enable row level security;

create policy "Members can view group expenses"
  on public.group_expenses
  for select
  using (public.is_group_member (group_id));

create policy "Members can add group expenses"
  on public.group_expenses
  for insert
  with check (
    public.is_group_member (group_id)
    -- Payer must belong to the same group
    and exists (
      select 1 from public.group_members m
      where m.id = payer_member_id and m.group_id = group_id
    )
    -- Closed groups are read-only
    and exists (
      select 1 from public.expense_groups g
      where g.id = group_id and g.status = 'active'
    )
  );

-- ---------- expense_splits ----------
create table public.expense_splits (
  id uuid primary key default gen_random_uuid (),
  group_expense_id uuid not null references public.group_expenses (id) on delete cascade,
  member_id uuid not null references public.group_members (id) on delete cascade,
  amount numeric(12, 2) not null check (amount > 0)
);

-- A member appears at most once per expense
create unique index expense_splits_member_unique_idx
  on public.expense_splits (group_expense_id, member_id);

alter table public.expense_splits enable row level security;

create policy "Members can view splits of their group"
  on public.expense_splits
  for select
  using (
    exists (
      select 1 from public.group_expenses e
      where e.id = group_expense_id
        and public.is_group_member (e.group_id)
    )
  );

create policy "Members can add splits for their group"
  on public.expense_splits
  for insert
  with check (
    exists (
      select 1
      from public.group_expenses e
      join public.group_members m on m.id = member_id
      where e.id = group_expense_id
        and e.group_id = m.group_id            -- split member is in the expense's group
        and public.is_group_member (e.group_id)
    )
  );

-- ---------- repayments ----------
create table public.repayments (
  id uuid primary key default gen_random_uuid (),
  group_id uuid not null references public.expense_groups (id) on delete cascade,
  from_member_id uuid not null references public.group_members (id) on delete cascade,
  to_member_id uuid not null references public.group_members (id) on delete cascade,
  amount numeric(12, 2) not null check (amount > 0),
  repayment_date timestamptz not null default now (),
  created_at timestamptz not null default now (),
  created_by uuid not null references auth.users (id) on delete cascade,

  constraint repayment_no_self check (from_member_id <> to_member_id)
);

alter table public.repayments enable row level security;

create policy "Members can view repayments"
  on public.repayments
  for select
  using (public.is_group_member (group_id));

create policy "Members can record repayments"
  on public.repayments
  for insert
  with check (
    public.is_group_member (group_id)
    -- Both sides must belong to the same group
    and exists (
      select 1 from public.group_members f
      where f.id = from_member_id and f.group_id = group_id
    )
    and exists (
      select 1 from public.group_members t
      where t.id = to_member_id and t.group_id = group_id
    )
    and exists (
      select 1 from public.expense_groups g
      where g.id = group_id and g.status = 'active'
    )
  );

-- ---------- balances (derived, never stored) ----------
-- net_balance = paid − owed − repaid_in + repaid_out
-- (008 note: repayment signs corrected — repaying debt must reduce it,
--  receiving a repayment must reduce your receivable. Bug found 2026-12-06.)
-- Positive  → the group owes this member money.
-- Negative  → this member owes the group money.
create view public.group_member_balances as
select
  m.id as member_id,
  m.group_id,
  m.user_id,
  m.display_name,
  m.is_external,
  coalesce(paid.total, 0)
    - coalesce(owed.total, 0)
    - coalesce(repaid_in.total, 0)
    + coalesce(repaid_out.total, 0) as net_balance
from public.group_members m
left join (
  select payer_member_id, sum(amount) as total
  from public.group_expenses
  group by payer_member_id
) paid on paid.payer_member_id = m.id
left join (
  select s.member_id, sum(s.amount) as total
  from public.expense_splits s
  group by s.member_id
) owed on owed.member_id = m.id
left join (
  select to_member_id, sum(amount) as total
  from public.repayments
  group by to_member_id
) repaid_in on repaid_in.to_member_id = m.id
left join (
  select from_member_id, sum(amount) as total
  from public.repayments
  group by from_member_id
) repaid_out on repaid_out.from_member_id = m.id;

grant select on public.group_member_balances to authenticated;
