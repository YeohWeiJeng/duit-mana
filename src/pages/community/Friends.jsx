/**
 * Friends page (Steps 1 & 2 live): the accepted friends list, incoming
 * and outgoing requests, and the Add Friend search all read/write
 * Supabase via socialService. Remove Friend stays visual-only until
 * Step 3 wires a real unfriend function.
 */
import { useCallback, useEffect, useState } from 'react'
import { Check, Search, UserMinus, UserPlus, X } from 'lucide-react'
import MainLayout from '../../components/layout/MainLayout'
import Modal from '../../components/common/Modal'
import ConfirmDialog from '../../components/common/ConfirmDialog'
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

function FriendRow({ name, subtitle, actions }) {
  return (
    <li className="flex items-center gap-3 px-4 py-3 transition hover:bg-primary-light/15">
      <Avatar name={name} colorIndex={name.length % 4} />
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
 * real friend requests. `sentTo` (a Set of user ids) hides users already
 * requested in this session so the UI does not offer them again.
 */
function AddFriendModal({ open, onClose, currentUserId, sentTo, onRequest }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState(null) // null = no search yet
  const [searching, setSearching] = useState(false)
  const [requestError, setRequestError] = useState(null)

  // Debounced search: run once typing settles (300ms) instead of per keystroke
  useEffect(() => {
    if (!open) return
    setRequestError(null)
    const trimmed = query.trim()
    if (!trimmed) {
      setResults(null)
      return
    }
    const timer = setTimeout(async () => {
      setSearching(true)
      const { data, error } = await searchUsers(trimmed, currentUserId)
      setSearching(false)
      if (error) setRequestError(error)
      else setResults(data)
    }, 300)
    return () => clearTimeout(timer)
  }, [query, open, currentUserId])

  async function handleRequest(user) {
    setRequestError(null)
    const { error } = await sendFriendRequest(currentUserId, user.id)
    if (error) {
      setRequestError(error)
      return
    }
    onRequest(user)
    setResults((current) => current?.filter((u) => u.id !== user.id) ?? null)
  }

  return (
    <Modal open={open} onClose={onClose} title="Add Friend" maxWidth="max-w-md">
      <div className="space-y-3">
        <div className="relative">
          <Search
            size={16}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink/40"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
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
            {results
              .filter((u) => !sentTo.has(u.id))
              .map((user) => (
                <li key={user.id} className="flex items-center gap-3 py-2">
                  <Avatar name={user.full_name} colorIndex={user.full_name.length % 4} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-ink">{user.full_name}</p>
                  </div>
                  <ActionButton label="Add" icon={UserPlus} onClick={() => handleRequest(user)} />
                </li>
              ))}
            {results.length > 0 && results.every((u) => sentTo.has(u.id)) && (
              <li className="py-4 text-center text-sm text-ink/50">
                You have already sent requests to everyone found.
              </li>
            )}
          </ul>
        )}
      </div>
    </Modal>
  )
}

export default function Friends() {
  const { user, loading: authLoading } = useAuth()
  const [modalOpen, setModalOpen] = useState(false)
  // Friend pending removal — holds the id while the confirm dialog is open.
  const [removing, setRemoving] = useState(null)
  const fab = useFab()

  // Live data (Step 2). null = loading, [] = loaded-but-empty.
  const [accepted, setAccepted] = useState(null)
  const [requests, setRequests] = useState({ incoming: [], outgoing: [] })
  const [listError, setListError] = useState(null)
  const [sentTo, setSentTo] = useState(() => new Set())
  // Outgoing request being cancelled (confirmation-free, id while in flight)
  const [cancelling, setCancelling] = useState(null)

  const refresh = useCallback(async () => {
    if (!user) return
    const [friendsRes, requestsRes] = await Promise.all([
      getFriends(user.id),
      getFriendRequests(user.id),
    ])
    if (friendsRes.error) setListError(friendsRes.error)
    else {
      setAccepted(friendsRes.data)
      setListError(null)
    }
    if (requestsRes.error) setListError(requestsRes.error)
    else setRequests(requestsRes.data)
  }, [user])

  useEffect(() => {
    // authLoading true → still checking the session; wait, don't flash "loading"
    // for logged-out visitors. When loading finishes without a user, show the
    // login hint instead of staying stuck.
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

  // Register the Add Friend modal as this page's mobile FAB action.
  useEffect(() => {
    if (!user) return
    fab?.setAction({
      label: 'Add Friend',
      content: (
        <AddFriendModal
          currentUserId={user.id}
          sentTo={sentTo}
          onRequest={(target) => {
            setSentTo((prev) => new Set(prev).add(target.id))
            setRequests((current) => ({
              ...current,
              outgoing: [
                ...current.outgoing,
                {
                  id: `pending-${target.id}`,
                  user_id: target.id,
                  full_name: target.full_name,
                  avatar_url: null,
                },
              ],
            }))
          }}
        />
      ),
    })
    return () => fab?.setAction(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, sentTo])

  // ---- actions ----
  async function handleRespond(requestId, status) {
    setListError(null)
    const { error } = await respondToFriendRequest(requestId, status)
    if (error) {
      setListError(error)
      return
    }
    await refresh() // accepted → new friend appears immediately in both lists
  }

  async function handleCancel(requestId) {
    if (cancelling) return
    setCancelling(requestId)
    setListError(null)
    const { error } = await cancelFriendRequest(requestId)
    setCancelling(null)
    if (error) {
      setListError(error)
      return
    }
    setRequests((current) => ({
      ...current,
      outgoing: current.outgoing.filter((r) => r.id !== requestId),
    }))
  }

  // Step 3: real unfriend via the remove_friend RPC; refresh on success
  // so the list reflects the database, and surface failures inline.
  const [removingBusy, setRemovingBusy] = useState(false)
  async function handleRemove() {
    if (!removing || removingBusy) return
    setRemovingBusy(true)
    setListError(null)
    const { error } = await removeFriend(removing)
    setRemovingBusy(false)
    setRemoving(null)
    if (error) {
      // close the dialog and surface the failure in the page error banner
      setListError(error)
      return
    }
    setRemoving(null)
    await refresh()
  }

  const removingFriend = accepted?.find((f) => f.friend_id === removing)

  const sectionClass =
    'overflow-hidden rounded-card border border-primary-light/60 bg-white shadow-[0_8px_24px_rgba(17,17,17,0.08)]'
  const headingClass =
    'border-b border-primary-light/50 bg-primary-light/20 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-ink/60'

  const loggedIn = !authLoading && !!user
  const incoming = requests.incoming
  const outgoing = requests.outgoing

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
                  subtitle="Wants to be your friend"
                  actions={
                    <div className="flex gap-1.5">
                      <ActionButton
                        label="Accept"
                        icon={Check}
                        tone="success"
                        onClick={() => handleRespond(f.id, 'accepted')}
                      />
                      <ActionButton
                        label="Decline"
                        icon={X}
                        tone="danger"
                        onClick={() => handleRespond(f.id, 'declined')}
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
                    actions={
                      <ActionButton
                        label="Remove"
                        icon={UserMinus}
                        tone="ghost"
                        onClick={() => setRemoving(f.friend_id)}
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
                  subtitle="Waiting for a response"
                  actions={
                    <ActionButton
                      label="Cancel"
                      icon={X}
                      tone="ghost"
                      disabled={cancelling === f.id}
                      onClick={() => handleCancel(f.id)}
                    />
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
            sentTo={sentTo}
            onRequest={(target) => {
              setSentTo((prev) => new Set(prev).add(target.id))
              setRequests((current) => ({
                ...current,
                outgoing: [
                  ...current.outgoing,
                  {
                    id: `pending-${target.id}`,
                    user_id: target.id,
                    full_name: target.full_name,
                    avatar_url: null,
                  },
                ],
              }))
            }}
          />
        )}

        <ConfirmDialog
          open={!!removing}
          title={`Remove ${removingFriend?.full_name ?? 'friend'}?`}
          message="They will be removed from your friends list and you will no longer see each other's posts. You can send them a new friend request later."
          confirmLabel="Remove Friend"
          onConfirm={handleRemove}
          onClose={() => setRemoving(null)}
        />
      </div>
    </MainLayout>
  )
}
