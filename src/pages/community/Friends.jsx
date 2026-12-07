/**
 * Friends page. All lists and actions are live (Supabase via
 * socialService). Every action (TC-FR-04…08) follows the same flow:
 * confirm dialog → loading spinner until the backend request AND the
 * list refresh both complete → dialog closes → top toast confirmation.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, Loader2, Search, UserMinus, UserPlus, X } from 'lucide-react'
import MainLayout from '../../components/layout/MainLayout'
import Modal from '../../components/common/Modal'
import ConfirmDialog from '../../components/common/ConfirmDialog'
import Toast from '../../components/common/Toast'
import Button from '../../components/common/Button'
import { Avatar } from '../../components/common/Navbar'
import { useFab } from '../../components/common/FabContext'
import { useAuth } from '../../contexts/AuthContext'
import {
  getFriends,
  getFriendRequests,
  searchUsers,
  sendFriendRequest,
  respondToFriendRequest,
  cancelFriendRequest,
  removeFriend,
} from '../../services/socialService'

/** One pending confirmation, describing which action to run on confirm:
    { kind, target } where target carries the ids/names the action needs. */
function FriendRow({ name, subtitle, actions, avatarUrl = null }) {
  return (
    <li className="flex items-center gap-3 px-4 py-3 transition hover:bg-primary-light/15">
      <Avatar name={name} url={avatarUrl} colorIndex={name.length % 4} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-ink">{name}</p>
        {subtitle && <p className="truncate text-xs text-ink/50">{subtitle}</p>}
      </div>
      {actions}
    </li>
  )
}

function ActionButton({ label, onClick, tone = 'primary', icon: Icon, disabled }) {
  const tones = {
    primary: 'bg-primary text-white hover:bg-primary/90',
    success: 'bg-income text-white hover:bg-income/90',
    danger: 'bg-white text-expense border border-expense/40 hover:bg-expense/10',
    ghost: 'bg-white text-ink/60 border border-primary-light hover:bg-primary-light/20',
  }
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={`flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${tones[tone]}`}
    >
      <Icon size={14} />
      <span className="hidden sm:inline">{label}</span>
    </button>
  )
}

/**
 * Add Friend modal — searches real profiles via `searchUsers` and sends
 * real friend requests. Users already in `friends` show a "Friends" chip;
 * users with a pending request (either direction) show "Pending" — both
 * disabled so they cannot be re-added.
 */
function AddFriendModal({
  open,
  onClose,
  currentUserId,
  friendIds,
  pendingUserIds,
  onConfirmedSend,
  busy,
}) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState(null) // null = no search yet
  const [searching, setSearching] = useState(false)
  const [requestError, setRequestError] = useState(null)

  // Debounced search: run once typing settles (250ms) instead of per
  // keystroke. A sequence token discards stale responses — a slow reply
  // for an earlier (shorter) query must never overwrite the latest one,
  // which previously made results appear to "never load". Resetting the
  // previous results/error happens in the input's onChange handler (not
  // synchronously in the effect) to avoid cascading renders.
  const searchSeqRef = useRef(0)
  useEffect(() => {
    if (!open) {
      searchSeqRef.current += 1
      return
    }
    const trimmed = query.trim()
    if (!trimmed) return
    const timer = setTimeout(async () => {
      const seq = ++searchSeqRef.current
      setSearching(true)
      try {
        const { data, error } = await searchUsers(trimmed, currentUserId)
        if (seq !== searchSeqRef.current) return // stale reply — discard
        if (error) setRequestError(error)
        else setResults(data ?? [])
      } catch (err) {
        if (seq !== searchSeqRef.current) return
        setRequestError({ message: err?.message || 'Could not search users right now.' })
      } finally {
        if (seq === searchSeqRef.current) setSearching(false)
      }
    }, 250)
    return () => clearTimeout(timer)
  }, [query, open, currentUserId])

  function handleQueryChange(e) {
    const next = e.target.value
    setQuery(next)
    // New keystroke: invalidate any in-flight search and clear stale state
    searchSeqRef.current += 1
    setRequestError(null)
    if (!next.trim()) {
      setSearching(false)
      setResults(null)
    }
  }

  function handleClose() {
    searchSeqRef.current += 1
    setSearching(false)
    onClose?.()
  }

  function handleRequest(user) {
    setRequestError(null)
    // Pass a close-me callback so the parent can close THIS modal
    // instance (page-level or FAB) once the request is sent.
    onConfirmedSend(user, () => handleClose())
  }

  /** Chip shown instead of the Add button for non-addable users. */
  function statusFor(user) {
    if (friendIds.has(user.id)) return 'Friends'
    if (pendingUserIds.has(user.id)) return 'Pending'
    return null
  }

  return (
    <Modal open={open} onClose={handleClose} title="Add Friend" maxWidth="max-w-md">
      <div className="space-y-3">
        <div className="relative">
          <Search
            size={16}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink/40"
          />
          <input
            type="search"
            value={query}
            onChange={handleQueryChange}
            placeholder="Search by name"
            aria-label="Search users to add"
            className="w-full rounded-full border border-primary-light bg-white py-2 pl-9 pr-4 text-sm text-ink placeholder-ink/40 outline-none transition focus:border-primary"
          />
        </div>

        {requestError && (
          <p role="alert" className="rounded-xl bg-expense/10 px-3 py-2 text-xs text-expense">
            {requestError.message}
          </p>
        )}

        {searching ? (
          <p className="py-6 text-center text-sm text-ink/50" aria-live="polite">
            Searching…
          </p>
        ) : results === null ? (
          <p className="py-6 text-center text-sm text-ink/50">
            Type a name to search for Duit Mana? users.
          </p>
        ) : results.length === 0 ? (
          <p className="py-6 text-center text-sm text-ink/50">No users found.</p>
        ) : (
          <ul className="divide-y divide-primary-light/40">
            {results.map((user) => {
              const status = statusFor(user)
              return (
                <li key={user.id} className="flex items-center gap-3 py-2">
                  <Avatar
                    name={user.full_name || 'Duit Mana? user'}
                    url={user.avatar_url}
                    colorIndex={(user.full_name ?? '').length % 4}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-ink">
                      {user.full_name || 'Duit Mana? user'}
                    </p>
                  </div>
                  {status ? (
                    <span
                      aria-label={`${status} — cannot add`}
                      className="flex items-center gap-1.5 rounded-full bg-periwinkle/60 px-3 py-1.5 text-xs font-semibold text-ink/60"
                    >
                      {status === 'Friends' ? <Check size={14} /> : <Loader2 size={14} />}
                      {status}
                    </span>
                  ) : (
                    <ActionButton
                      label="Add"
                      icon={UserPlus}
                      onClick={() => handleRequest(user)}
                      disabled={busy}
                    />
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </Modal>
  )
}

export default function Friends() {
  const { user, loading: authLoading } = useAuth()
  const [modalOpen, setModalOpen] = useState(false)
  const fab = useFab()

  // Live data. null = loading, [] = loaded-but-empty.
  const [accepted, setAccepted] = useState(null)
  const [requests, setRequests] = useState({ incoming: [], outgoing: [], declined: [] })
  const [listError, setListError] = useState(null)

  // Top toast: { message, tone } or null.
  const [toast, setToast] = useState(null)

  // Pending confirmation: { kind: 'send'|'cancel'|'decline'|'accept'|'remove',
  // target: {…} } — see ACTION definitions at the bottom.
  const [confirming, setConfirming] = useState(null)
  const [actionBusy, setActionBusy] = useState(false)

  const refresh = useCallback(async () => {
    if (!user) return
    const [friendsRes, requestsRes] = await Promise.all([
      getFriends(user.id),
      getFriendRequests(user.id),
    ])
    if (friendsRes.error) setListError(friendsRes.error)
    else setAccepted(friendsRes.data)
    if (requestsRes.error) setListError(requestsRes.error)
    else setRequests(requestsRes.data)
  }, [user])

  useEffect(() => {
    if (authLoading || !user) return
    let cancelled = false
    getFriends(user.id).then(({ data, error }) => {
      if (cancelled) return
      if (error) setListError(error)
      else setAccepted(data)
    })
    getFriendRequests(user.id).then(({ data, error }) => {
      if (cancelled) return
      if (error) setListError(error)
      else setRequests(data)
    })
    return () => {
      cancelled = true
    }
  }, [authLoading, user])

  // Users that must not be re-added in search results. Memoized so the
  // Sets keep a stable identity (raw `new Set` every render would loop
  // the FAB effect below: new dep → setAction → re-render → new Set…).
  const friendIds = useMemo(() => new Set((accepted ?? []).map((f) => f.friend_id)), [accepted])
  const pendingUserIds = useMemo(
    () => new Set([...requests.incoming, ...requests.outgoing].map((r) => r.user_id)),
    [requests]
  )

  // Register the Add Friend modal as this page's mobile FAB action.
  useEffect(() => {
    if (!user) return
    fab?.setAction({
      label: 'Add Friend',
      content: (
        <AddFriendModal
          currentUserId={user.id}
          friendIds={friendIds}
          pendingUserIds={pendingUserIds}
          onConfirmedSend={handleConfirmedSend}
          busy={actionBusy}
        />
      ),
    })
    return () => fab?.setAction(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, friendIds, pendingUserIds, actionBusy])

  // ---- shared action runner: confirm → busy until backend + refresh → toast ----
  async function runAction({ perform, successMessage, onSuccess }) {
    setActionBusy(true)
    setListError(null)
    const { error } = await perform()
    if (!error) await refresh() // lists update right as loading ends
    setActionBusy(false)
    if (error) {
      setListError(error)
      setConfirming(null)
      setToast({ message: error.message, tone: 'error' })
      return
    }
    onSuccess?.()
    setConfirming(null)
    setToast({ message: successMessage, tone: 'success' })
  }

  function handleConfirmedSend(target, closeSelf) {
    // The user already tapped "Add"; the confirm dialog wording is set
    // here, the actual work runs on confirm. `closeSelf` closes whichever
    // Add Friend modal instance initiated the request (page or FAB).
    setConfirming({ kind: 'send', target, closeSelf })
  }

  const ACTIONS = {
    send: {
      variant: 'positive',
      title: `Send friend request to ${confirming?.target?.full_name}?`,
      message: 'They will appear under Requests Sent until they respond.',
      confirmLabel: 'Send Request',
      perform: () => sendFriendRequest(user.id, confirming.target.id),
      successMessage: `Friend request sent to ${confirming?.target?.full_name}`,
      onSuccess: () => {
        setModalOpen(false) // close the page-level Add Friend modal
        confirming.closeSelf?.() // close the FAB instance if any
      },
    },
    reRequest: {
      variant: 'positive',
      title: `Send another request to ${confirming?.target?.full_name}?`,
      message: 'They previously declined your request. A new request will appear under Requests Sent until they respond.',
      confirmLabel: 'Send Request',
      perform: () => sendFriendRequest(user.id, confirming.target.user_id),
      successMessage: `Friend request sent to ${confirming?.target?.full_name}`,
    },
    cancel: {
      title: `Cancel request to ${confirming?.target?.full_name}?`,
      message: 'They will no longer see your friend request.',
      confirmLabel: 'Cancel Request',
      perform: () => cancelFriendRequest(confirming.target.id),
      successMessage: `Friend request to ${confirming?.target?.full_name} cancelled`,
    },
    decline: {
      title: `Decline ${confirming?.target?.full_name}'s request?`,
      message: 'They will be able to send you a new request later.',
      confirmLabel: 'Decline',
      perform: () => respondToFriendRequest(confirming.target.id, 'declined'),
      successMessage: `Friend request from ${confirming?.target?.full_name} declined`,
    },
    accept: {
      variant: 'positive',
      title: `Accept ${confirming?.target?.full_name}'s request?`,
      message: 'You will be able to see each other’s posts in the Community feed.',
      confirmLabel: 'Accept',
      perform: () => respondToFriendRequest(confirming.target.id, 'accepted'),
      successMessage: `You are now friends with ${confirming?.target?.full_name}`,
    },
    remove: {
      title: `Remove ${confirming?.target?.full_name}?`,
      message: 'They will be removed from your friends list and you will no longer see each other’s posts. You can send them a new friend request later.',
      confirmLabel: 'Remove Friend',
      perform: () => removeFriend(confirming.target.friend_id),
      successMessage: `Removed ${confirming?.target?.full_name} from friends`,
    },
  }

  const active = confirming ? ACTIONS[confirming.kind] : null

  const loggedIn = !authLoading && !!user
  const incoming = requests.incoming
  const outgoing = requests.outgoing
  const declined = requests.declined ?? []

  return (
    <MainLayout title="Friends">
      <div className="mx-auto max-w-2xl space-y-4">
        <Button
          className="hidden w-full md:inline-flex"
          onClick={() => setModalOpen(true)}
          disabled={!loggedIn}
        >
          <UserPlus size={18} />
          Add Friend
        </Button>

        {toast && (
          <Toast
            message={toast.message}
            tone={toast.tone}
            onClose={() => setToast(null)}
          />
        )}

        {listError && (
          <div
            role="alert"
            className="rounded-card border border-expense/40 bg-expense/5 px-4 py-3 text-sm text-expense"
          >
            {listError.message}
          </div>
        )}

        {!loggedIn && (
          <p className="rounded-card border border-primary-light/60 bg-white px-4 py-8 text-center text-sm text-ink/50">
            Please log in to see your friends and requests.
          </p>
        )}

        {loggedIn && incoming.length > 0 && (
          <section aria-labelledby="requests-heading" className={sectionClass}>
            <h2 id="requests-heading" className={headingClass}>
              Friend Requests ({incoming.length})
            </h2>
            <ul className="divide-y divide-primary-light/40">
              {incoming.map((f) => (
                <FriendRow
                  key={f.id}
                  name={f.full_name}
                  avatarUrl={f.avatar_url}
                  subtitle="Wants to be your friend"
                  actions={
                    <div className="flex gap-1.5">
                      <ActionButton
                        label="Accept"
                        icon={Check}
                        tone="success"
                        onClick={() => setConfirming({ kind: 'accept', target: f })}
                      />
                      <ActionButton
                        label="Decline"
                        icon={X}
                        tone="danger"
                        onClick={() => setConfirming({ kind: 'decline', target: f })}
                      />
                    </div>
                  }
                />
              ))}
            </ul>
          </section>
        )}

        {loggedIn && (
          <section aria-labelledby="all-friends-heading" className={sectionClass}>
            <h2 id="all-friends-heading" className={headingClass}>
              My Friends {accepted && `(${accepted.length})`}
            </h2>
            {accepted === null ? (
              <p className="px-4 py-8 text-center text-sm text-ink/50" aria-live="polite">
                Loading your friends…
              </p>
            ) : accepted.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-ink/50">
                No friends yet — add one with the button above.
              </p>
            ) : (
              <ul className="divide-y divide-primary-light/40">
                {accepted.map((f) => (
                  <FriendRow
                    key={f.friend_id}
                    name={f.full_name}
                    avatarUrl={f.avatar_url}
                    actions={
                      <ActionButton
                        label="Remove"
                        icon={UserMinus}
                        tone="ghost"
                        onClick={() => setConfirming({ kind: 'remove', target: f })}
                      />
                    }
                  />
                ))}
              </ul>
            )}
          </section>
        )}

        {loggedIn && outgoing.length > 0 && (
          <section aria-labelledby="sent-heading" className={sectionClass}>
            <h2 id="sent-heading" className={headingClass}>
              Requests Sent ({outgoing.length})
            </h2>
            <ul className="divide-y divide-primary-light/40">
              {outgoing.map((f) => (
                <FriendRow
                  key={f.id}
                  name={f.full_name}
                  avatarUrl={f.avatar_url}
                  subtitle="Waiting for a response"
                  actions={
                    <ActionButton
                      label="Cancel"
                      icon={X}
                      tone="ghost"
                      disabled={actionBusy}
                      onClick={() => setConfirming({ kind: 'cancel', target: f })}
                    />
                  }
                />
              ))}
            </ul>
          </section>
        )}

        {/* Rejected requests: latest declined row per target, offering a
            one-tap re-request (green confirm → loading → toast). */}
        {loggedIn && declined.length > 0 && (
          <section aria-labelledby="rejected-heading" className={sectionClass}>
            <h2 id="rejected-heading" className={headingClass}>
              Rejected ({declined.length})
            </h2>
            <ul className="divide-y divide-primary-light/40">
              {declined.map((f) => (
                <FriendRow
                  key={f.id}
                  name={f.full_name}
                  avatarUrl={f.avatar_url}
                  subtitle="Declined your friend request"
                  actions={
                    <div className="flex items-center gap-1.5">
                      <span
                        aria-label="Rejected"
                        className="rounded-full bg-expense/10 px-3 py-1.5 text-xs font-semibold text-expense"
                      >
                        Rejected
                      </span>
                      <ActionButton
                        label="Re-request"
                        icon={UserPlus}
                        disabled={actionBusy}
                        onClick={() => setConfirming({ kind: 'reRequest', target: f })}
                      />
                    </div>
                  }
                />
              ))}
            </ul>
          </section>
        )}

        {user && (
          <AddFriendModal
            open={modalOpen}
            onClose={() => setModalOpen(false)}
            currentUserId={user.id}
            friendIds={friendIds}
            pendingUserIds={pendingUserIds}
            onRequest={() => {}}
            onConfirmedSend={handleConfirmedSend}
            busy={actionBusy}
          />
        )}

        {/* Shared confirm dialog for all actions. `variant` colors it
            green (positive) or red (destructive); `loading` keeps the
            spinner up until the backend request AND refresh() finish. */}
        <ConfirmDialog
          open={!!confirming}
          variant={active?.variant ?? 'danger'}
          title={active?.title ?? ''}
          message={active?.message ?? ''}
          confirmLabel={active?.confirmLabel ?? 'Confirm'}
          onConfirm={() => confirming && runAction(ACTIONS[confirming.kind])}
          onClose={() => {
            if (!actionBusy) setConfirming(null)
          }}
          loading={actionBusy}
        />
      </div>
    </MainLayout>
  )
}

const sectionClass =
  'overflow-hidden rounded-card border border-primary-light/60 bg-white shadow-[0_8px_24px_rgba(17,17,17,0.08)]'
const headingClass =
  'border-b border-primary-light/50 bg-primary-light/20 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-ink/60'
