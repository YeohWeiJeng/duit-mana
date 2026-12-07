-- =============================================================
-- Migration 018: group_expenses.description becomes optional
-- Title is the required label now; description carries no auto-
-- generated text, so the NOT NULL from 005 no longer fits.
-- =============================================================

alter table public.group_expenses
  alter column description drop not null;
