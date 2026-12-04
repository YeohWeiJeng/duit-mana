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

## Standing rule for the team

Any future schema change (new table, column, policy) is **never** done as
ad-hoc SQL in the editor. Message WJ (migrations owner); it becomes
`008_<name>.sql` (or the next number) on `main`, and everyone pulls
before continuing. If a one-off fix is unavoidable in a session, record
it here the same day.
