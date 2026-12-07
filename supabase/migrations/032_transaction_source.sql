-- =============================================================
-- Migration 032: transactions.source marker
-- Labels how a transaction was created, so the web can show
-- "auto-recorded" provenance and offer an "auto-recorded" filter on
-- Expenses later. Additive only: existing rows default to 'manual',
-- no existing query changes shape.
--
-- Note: touches WJ's transactions table — additive column with a
-- default, flagged to WJ before merging (per team convention).
-- (Related: migration 031's confirm_notification_capture RPC writes
-- source='auto' on confirm — run 031 and 032 together.)
-- =============================================================

alter table public.transactions
  add column if not exists source text not null default 'manual'
    check (source in ('manual', 'scan', 'auto'));

create index if not exists transactions_source_idx
  on public.transactions (user_id, source);
