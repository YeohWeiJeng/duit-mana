-- =============================================================
-- Migration 030: profile preferences
-- A single JSONB column holds the user's app preferences:
--   default_account_id (uuid | null)
--   monthly_budget (number | null)
--   default_expenses_period ('all' | 'this-month' | 'last-month')
--   discreet_mode (boolean)
--   private_amounts_by_default (boolean)
--   notify_social / notify_budget (boolean)
-- Missing keys fall back to sensible defaults in the app.
-- =============================================================

alter table public.profiles
  add column if not exists preferences jsonb not null default '{}'::jsonb;

-- RLS check: profiles already has "Users can update their own profile"
-- (auth.uid() = id, migration 001) which covers every column including
-- preferences — no additional policy is needed. Statement below is a
-- no-op safeguard documented for reviewers.
