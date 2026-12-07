-- =============================================================
-- Migration 031: notification_captures
-- Auto-captured TNG payment notifications (companion APK pipeline).
-- Capture drafts live HERE, never inside transactions: pending drafts
-- are untrusted input awaiting user confirmation on the web.
-- Lifecycle: pending → confirmed (transaction_id links the created
-- row) / rejected. No soft delete — decided rows keep only status +
-- decision metadata; raw sensitive content is never stored at all
-- (the APK sends parsed fields only, enforced by its payload contract).
-- Idempotent pushes: unique (user_id, dedup_key) — the APK can retry
-- offline-synced drafts safely.
-- Writers: inserts go through insert_notification_capture (SECURITY
-- DEFINER RPC) which stamps user_id from the auth session; there is
-- deliberately NO direct client INSERT policy.
-- =============================================================

create table public.notification_captures (
  id uuid primary key default gen_random_uuid (),
  user_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'confirmed', 'rejected')),
  source text not null default 'tng' check (source in ('tng')),
  direction text not null check (direction in ('expense', 'income')),
  amount numeric(12, 2) not null check (amount > 0),
  counterparty text,
  note text,
  captured_at timestamptz not null,
  dedup_key text not null,
  transaction_id uuid references public.transactions (id) on delete set null,
  created_at timestamptz not null default now (),
  decided_at timestamptz
);

create unique index notification_captures_dedup_idx
  on public.notification_captures (user_id, dedup_key);

create index notification_captures_user_status_idx
  on public.notification_captures (user_id, status, captured_at desc);

alter table public.notification_captures enable row level security;

-- Owner sees their own captures (web review list + history)
create policy "Owner can view own captures"
  on public.notification_captures
  for select
  using (auth.uid () = user_id);

-- Owner can only flip status/link/decided_at on their own rows
-- (amount/counterparty/etc are immutable after insert — the draft is
-- the captured fact; the user edits the created transaction instead)
create policy "Owner can decide own captures"
  on public.notification_captures
  for update
  using (auth.uid () = user_id)
  with check (auth.uid () = user_id);

-- No INSERT policy: captures enter via insert_notification_capture only.

-- ---------- RPC: APK pushes a parsed draft ----------
-- user_id is stamped from the session (never sent by the client).
-- Returns a jsonb result object (clean decode on every client — a
-- RETURNS TABLE null row makes PostgREST emit an empty response some
-- clients fail to decode): {inserted: true|false, id: uuid|null}
-- inserted=false means the dedup_key already existed (idempotent retry
-- — safe for the APK's offline sync queue).
create function public.insert_notification_capture (
  p_source text,
  p_direction text,
  p_amount numeric,
  p_counterparty text,
  p_note text,
  p_captured_at timestamptz,
  p_dedup_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.notification_captures;
begin
  if auth.uid () is null then
    raise exception 'not authenticated';
  end if;

  insert into public.notification_captures (
    user_id, status, source, direction, amount,
    counterparty, note, captured_at, dedup_key
  )
  values (
    auth.uid (), 'pending', p_source, p_direction, p_amount,
    p_counterparty, p_note, p_captured_at, p_dedup_key
  )
  on conflict (user_id, dedup_key) do nothing
  returning * into v_row;

  return jsonb_build_object(
    'inserted', v_row is not null,
    'id', case when v_row is null then null else v_row.id end
  );
end;
$$;

grant execute on function public.insert_notification_capture (
  text, text, numeric, text, text, timestamptz, text
) to authenticated;

-- ---------- RPC: confirm a capture into a real transaction ----------
-- Creates the transaction (source='auto') and links the capture to it.
-- The capture must be the caller's own PENDING row; the transaction
-- fields are user-adjusted on the web before confirming (account /
-- category / title / description), so they arrive as parameters.
-- Column shape matches the CURRENT transactions table (migrations
-- 008–010): title (required), merchant (location was dropped), items
-- jsonb, description optional.
create function public.confirm_notification_capture (
  p_capture_id uuid,
  p_transaction_type text,
  p_amount numeric,
  p_category_id bigint,
  p_account_id uuid,
  p_to_account_id uuid,   -- transfers only, else null
  p_title text,
  p_description text,
  p_merchant text,
  p_transaction_date timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_capture public.notification_captures;
  v_user uuid;
  v_tx_id uuid;
begin
  if auth.uid () is null then
    raise exception 'not authenticated';
  end if;

  select * into v_capture
  from public.notification_captures
  where id = p_capture_id and user_id = auth.uid () and status = 'pending';

  if v_capture is null then
    raise exception 'capture not found or already decided';
  end if;

  v_user := auth.uid ();

  -- Shape mirrors the DB CHECK (transaction_shape_check) on
  -- transactions: transfers need to_account_id ≠ account_id and no
  -- category; expense/income need no to_account_id. items is empty
  -- (the capture carries no line items), title required (from the
  -- review form, prefilled with the counterparty).
  insert into public.transactions (
    user_id, transaction_type, amount, category_id, account_id,
    to_account_id, title, description, merchant, items,
    transaction_date, source
  )
  values (
    v_user, p_transaction_type, p_amount,
    case when p_transaction_type = 'transfer' then null else p_category_id end,
    p_account_id,
    case when p_transaction_type = 'transfer' then p_to_account_id else null end,
    coalesce(nullif(p_title, ''), 'Auto-captured transaction'),
    nullif(p_description, ''),
    case when p_transaction_type = 'transfer' then null else nullif(p_merchant, '') end,
    '[]'::jsonb,
    p_transaction_date, 'auto'
  )
  returning id into v_tx_id;

  update public.notification_captures
  set status = 'confirmed',
      transaction_id = v_tx_id,
      decided_at = now ()
  where id = p_capture_id;

  return v_tx_id;
end;
$$;

grant execute on function public.confirm_notification_capture (
  uuid, text, numeric, bigint, uuid, uuid, text, text, text, timestamptz
) to authenticated;

-- ---------- RPC: reject a capture ----------
create function public.reject_notification_capture (p_capture_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid () is null then
    raise exception 'not authenticated';
  end if;

  update public.notification_captures
  set status = 'rejected',
      counterparty = null,
      note = null,
      decided_at = now ()
  where id = p_capture_id
    and user_id = auth.uid ()
    and status = 'pending';
end;
$$;

grant execute on function public.reject_notification_capture (uuid)
  to authenticated;
