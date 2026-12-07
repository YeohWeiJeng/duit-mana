-- =============================================================
-- Migration 026: shared transaction snapshot on posts
--
-- The feed joins transactions with `transactions!left`, but RLS on
-- transactions is owner-only — so friends viewing a post see NULL for
-- every joined transaction field. Embedding a SNAPSHOT of the display
-- fields on the post row solves this safely:
--   - written only by the post author (who can read their own
--     transaction), on create/edit
--   - hide_amount still gates the AMOUNT at read time (amount lives on
--     the snapshot but the API nulls it when hide_amount is true)
--   - non-shared personal transactions are never exposed: a snapshot
--     only exists for transactions the author deliberately attached
-- =============================================================

alter table public.posts
  add column if not exists transaction_title text,
  add column if not exists transaction_category text,
  add column if not exists transaction_merchant text,
  add column if not exists transaction_amount numeric(12, 2);

comment on column public.posts.transaction_title is
  'Snapshot of the attached transaction''s title, written by the author on create/edit';
comment on column public.posts.transaction_category is
  'Snapshot of the attached transaction''s category name';
comment on column public.posts.transaction_merchant is
  'Snapshot of the attached transaction''s merchant (nullable)';
comment on column public.posts.transaction_amount is
  'Snapshot of the attached transaction''s amount; the API nulls it at read time when hide_amount is true';

-- Backfill existing posts from the author's own transaction (authors
-- can always read their own transactions, so this RLS-safe update works)
update public.posts p
set
  transaction_title = coalesce(nullif(t.title, ''), t.description),
  transaction_category = c.name,
  transaction_merchant = t.merchant,
  transaction_amount = t.amount
from public.transactions t
left join public.categories c on c.id = t.category_id
where p.transaction_id = t.id
  and (p.transaction_title is null
    or p.transaction_category is null
    or p.transaction_amount is null);
