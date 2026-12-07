# Duit Mana? — Supabase Fixes Log

> **Purpose:** one-off SQL fixes that had to be run manually in the
> Supabase SQL Editor during development — things that migrations alone
> didn't cover or that we hit as runtime errors. Recorded so (a) the team
> knows the live database's state beyond the migration files, (b) anyone
> setting up a fresh Supabase project can replay everything in order, and
> (c) future migrations can absorb these permanently.
>
> **How to use:** run migration files 001–007 first, then apply the fixes
> below in date order. Each fix is idempotent unless noted.

---

## Fix 001 — 2026-12-05: Grant API roles access to all tables

**Symptom:** `permission denied for table transactions` (and the same
would happen for every other table) when the app queried Supabase.

**Cause:** tables created in the SQL Editor don't always receive the
default grants to the `anon` / `authenticated` API roles, depending on
the role the editor session ran under. RLS was correctly enabled, but
Postgres rejects queries before RLS when the role has no table grants.

**Fix (run once, safe to re-run):**

```sql
-- Allow the API roles to use the public schema
grant usage on schema public to anon, authenticated;

-- Logged-in users get full DML access; RLS still restricts visible rows
grant all on all tables in schema public to authenticated;
grant all on all sequences in schema public to authenticated;
grant all on all functions in schema public to authenticated;

-- Anonymous visitors get nothing
revoke all on all tables in schema public from anon;
```

**Applies to:** every table in migrations 001–007.

---

## Fix 002 — 2026-12-05: Recreate migration 004 after failed partial runs

**Symptom:** two failed attempts while running `004_group_core.sql`:
`function public.is_group_member(uuid) does not exist` (policies were
created before the function), then `relation "public.group_members"
does not exist` (function moved before its table).

**Cause:** ordering within the migration file — SQL runs top to bottom:
tables → function → policies. The final version of 004 has the correct
order; partial leftovers from the failed runs had to be cleared first.

**Fix (only needed if 004 partially ran; NOT idempotent — run once):**

```sql
drop table if exists public.group_members cascade;
drop table if exists public.expense_groups cascade;
drop function if exists public.is_group_member(uuid);
```

Then re-run `004_group_core.sql` top to bottom.

**Lesson recorded:** inside a migration, create tables before any
function that queries them, and functions before any policy that calls
them. Future migrations must follow the same order.

---

## Fix 003 — 2026-12-05: Foreign-key ambiguity in transactions embeds

**Symptom (frontend):** `Could not embed because more than one
relationship was found for 'transactions' and 'accounts'` on the
Expenses page.

**Cause:** `transactions` has two foreign keys to `accounts`
(`account_id` and `to_account_id`). PostgREST refuses ambiguous embeds.
Fixed in code (`expenseService.js`) by naming the constraints:

```sql
-- (reference — no SQL to run; this documents the constraint names used
-- by the frontend selects)
-- transactions_account_id_fkey      -> source account
-- transactions_to_account_id_fkey   -> transfer destination
```

If constraint names ever differ in a fresh database (they follow the
`<table>_<column>_fkey` convention by default), update the select
strings in `src/services/expenseService.js` accordingly.

---

## Fix 004 — 2026-12-06: group_members insert policy blocked direct-add

**Symptom:** `new row violates row-level security policy for table
"group_members"` when the owner direct-added a registered friend.

**Cause:** the 004 policy included
`(user_id is null or user_id = auth.uid() or is_external = true)` —
leftover caution from the invitation-flow design. Direct-add (agreed
MVP) inserts friend rows with their user_id and is_external = false,
which matched no branch.

**Fix:** migration 011 replaces the policy — the owner may insert any
member row into their own group:

```sql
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
```

---

## Fix 005 — 2026-12-06: group_expenses had no DELETE policy

**Symptom:** deleting a group expense did nothing (row stayed; the UI
reloaded with the expense still present).

**Cause:** migration 005 created SELECT + INSERT policies on
group_expenses but no DELETE policy — with RLS enabled, Postgres denies
any delete that no policy permits.

**Fix:** migration 012 adds a member-scoped delete:

```sql
create policy "Members can delete group expenses"
  on public.group_expenses
  for delete
  using (public.is_group_member (group_id));
```

Splits cascade via the FK. Lesson: every table with RLS needs a policy
for every operation the app performs — a missing one fails silently.

---

## Fix 006 — 2026-12-06: owner member row stored the literal 'You'

**Symptom:** in another member's view, the owner appeared as "You" and
the viewer appeared under their real name — 'You' had been persisted as
display_name at group creation.

**Cause:** createGroup hardcoded `display_name: 'You'` for the owner
row. "You" is viewer-relative and must be computed at render time
(`user_id === myUserId ? 'You' : display_name`), never stored.

**Fix (code):** createGroup now stores the creator's real profile name.
**Fix (data, run in SQL Editor):**

```sql
update public.group_members gm
set display_name = p.full_name
from auth.users u
join public.profiles p on p.id = u.id
where gm.user_id = u.id and gm.display_name = 'You';
```

---

## Fix 007 — 2026-12-06: invitation card invisible (RLS filtered the embed)

**Symptom:** the invitee's Groups page showed no invitation card, though
the invitation row existed and the API returned 200.

**Cause:** the invitation query embeds `group:group_id (...)` so the
card can show the group name. RLS applies to embeds — the invitee is
not yet a member, so the `expense_groups` SELECT policy
(`is_group_member(id)` or owner) filtered the embedded row out,
returning `group: null`; the card component rendered null.

**Fix:** migration 014 — invitees with a PENDING invitation can read
the group row (name/description only; balances and expenses stay
protected by their own policies):

```sql
create policy "Invited users can preview the group"
  on public.expense_groups
  for select
  using (
    exists (
      select 1 from public.group_invitations gi
      where gi.group_id = id
        and gi.to_user = auth.uid ()
        and gi.status = 'sent'
    )
  );
```

**Lesson:** RLS applies to embedded resources too. A query can return
its parent row while the embed silently comes back null — check embeds
when something "renders nothing".

---

## Fix 008 — 2026-12-06: could not remove declined members

**Symptom:** owner's × on a declined member did nothing (row stayed).

**Causes (two layers):** (1) removeMember only demoted rows to
'declined' — a declined row hit the demote branch with no visible
change; (2) the 004 DELETE policy only permitted role = 'member', so
even a hard delete was RLS-denied.

**Fix:** migration 016 widens the owner delete policy to
member/pending/declined; removeMember now hard-deletes declined rows on
the owner's explicit request (past splits keep their display snapshot in
expense_splits, which are unaffected by member-row deletion).

---

## Fix 009 — 2026-12-06: group_expenses.description NOT NULL blocked writes

**Symptom:** `null value in column "description" ... violates not-null
constraint` when adding a group expense after the title migration.

**Cause:** 005 made description NOT NULL; migration 017 introduced a
proper `title` column and the service stopped generating filler text
("Split between N members") for description — sending NULL.

**Fix:** migration 018 drops the NOT NULL on description (title is the
required label now).

---

## Standing rule for the team

Any future schema change (new table, column, policy) is **never** done as
ad-hoc SQL in the editor. Message WJ (migrations owner); it becomes
`008_<name>.sql` (or the next number) on `main`, and everyone pulls
before continuing. If a one-off fix is unavoidable in a session, record
it here the same day.
