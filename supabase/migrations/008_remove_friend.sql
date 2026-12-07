-- =============================================================
-- Migration 008: remove_friend function (Social module, Step 3)
--
-- RLS on `friends` only lets a user delete THEIR OWN row, but a
-- friendship is stored as TWO rows (a->b and b->a). Unfriending must
-- remove both atomically, so this SECURITY DEFINER function runs with
-- the table owner's privileges after explicitly verifying the caller.
--
-- It also cleans up friend_requests rows between the pair so a fresh
-- request can be sent later (the pending-unique index would otherwise
-- block a retry in the same direction).
-- =============================================================

create or replace function public.remove_friend (target_friend_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Unauthenticated callers must never get in (RPC bypasses table RLS,
  -- so this function is the gatekeeper).
  if auth.uid () is null then
    raise exception 'You must be logged in to remove a friend.'
      using errcode = '42501';
  end if;

  -- Nobody unfriends themselves (they are never their own friend anyway,
  -- but this keeps the request cleanup below from wiping own rows).
  if target_friend_id = auth.uid () then
    raise exception 'You cannot remove yourself as a friend.'
      using errcode = '22023';
  end if;

  -- 1. Delete BOTH friendship rows: a->b and b->a.
  delete from public.friends
  where (user_id = auth.uid () and friend_id = target_friend_id)
     or (user_id = target_friend_id and friend_id = auth.uid ());

  -- 2. Remove any leftover request rows between the pair so a new
  --    friend request is possible later. Accepted/declined rows do not
  --    block (the unique index only covers 'pending'), but deleting
  --    them all keeps the request history consistent with the removal.
  delete from public.friend_requests
  where (from_user = auth.uid () and to_user = target_friend_id)
     or (from_user = target_friend_id and to_user = auth.uid ());
end;
$$;

-- Lock down execution: only logged-in users may call it.
revoke execute on function public.remove_friend (uuid) from public, anon;
grant execute on function public.remove_friend (uuid) to authenticated;
