/**
 * Friends page — demo-only. Shows accepted friends, incoming requests
 * (accept/decline) and outgoing requests, plus an "Add Friend" modal that
 * searches a hardcoded directory of demo users. All changes live in local
 * state only; the backend phase swaps this for Supabase queries.
 */
import { useEffect, useState } from 'react'
import { Check, Search, UserMinus, UserPlus, X } from 'lucide-react'
import MainLayout from '../../components/layout/MainLayout'
import Modal from '../../components/common/Modal'
import ConfirmDialog from '../../components/common/ConfirmDialog'
import Button from '../../components/common/Button'
import { Avatar } from '../../components/common/Navbar'
import { useFab } from '../../components/common/FabContext'
import friendsData from '../../data/mock/friends.json'

// Hardcoded "directory" of app users that can be found and added.
const DIRECTORY = [
  { user_id: 'b2c3d4e5-0001-4000-8000-000000000006', full_name: 'Nurul Aisyah', course: 'Accounting, Year 2' },
  { user_id: 'b2c3d4e5-0001-4000-8000-000000000007', full_name: 'Lim Wei Ken', course: 'Computer Science, Year 3' },
  { user_id: 'b2c3d4e5-0001-4000-8000-000000000008', full_name: 'Priya Raman', course: 'Engineering, Year 1' },
  { user_id: 'b2c3d4e5-0001-4000-8000-000000000009', full_name: 'Ahmad Firdaus', course: 'Business, Year 2' },
]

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

function ActionButton({ label, onClick, tone = 'primary', icon: Icon }) {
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
      className={`flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition ${tones[tone]}`}
    >
      <Icon size={14} />
      <span className="hidden sm:inline">{label}</span>
    </button>
  )
}

/** Add Friend modal — search the demo directory and send requests. */
function AddFriendModal({ open, onClose, onRequest, sentTo }) {
  const [query, setQuery] = useState('')
  const results = DIRECTORY.filter(
    (u) =>
      !sentTo.has(u.user_id) &&
      u.full_name.toLowerCase().includes(query.trim().toLowerCase())
  )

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

        {results.length === 0 ? (
          <p className="py-6 text-center text-sm text-ink/50">No users found.</p>
        ) : (
          <ul className="divide-y divide-primary-light/40">
            {results.map((user) => (
              <li key={user.user_id} className="flex items-center gap-3 py-2">
                <Avatar name={user.full_name} colorIndex={user.full_name.length % 4} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-ink">{user.full_name}</p>
                  <p className="truncate text-xs text-ink/50">{user.course}</p>
                </div>
                <ActionButton
                  label="Add"
                  icon={UserPlus}
                  onClick={() => onRequest(user)}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  )
}

export default function Friends() {
  const [friends, setFriends] = useState(friendsData)
  const [sentTo, setSentTo] = useState(() => new Set())
  const [modalOpen, setModalOpen] = useState(false)
  // Friend pending removal — holds the id while the confirm dialog is open.
  const [removing, setRemoving] = useState(null)
  const fab = useFab()

  // Register the Add Friend modal as this page's mobile FAB action.
  useEffect(() => {
    fab?.setAction({
      label: 'Add Friend',
      content: (
        <AddFriendModal
          onClose={() => setModalOpen(false)}
          onRequest={requestFriend}
          sentTo={sentTo}
        />
      ),
    })
    return () => fab?.setAction(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sentTo])

  const accepted = friends.filter((f) => f.status === 'accepted')
  const incoming = friends.filter((f) => f.status === 'pending_incoming')
  const outgoing = friends.filter((f) => f.status === 'pending_outgoing')

  function respond(friendId, accept) {
    setFriends((current) =>
      accept
        ? current.map((f) =>
            f.friend_id === friendId ? { ...f, status: 'accepted' } : f
          )
        : current.filter((f) => f.friend_id !== friendId)
    )
  }

  function removeFriend(friendId) {
    setFriends((current) => current.filter((f) => f.friend_id !== friendId))
    setRemoving(null)
  }

  const removingFriend = friends.find((f) => f.friend_id === removing)

  function requestFriend(user) {
    setSentTo((prev) => new Set(prev).add(user.user_id))
    setFriends((current) => [
      ...current,
      {
        friend_id: user.user_id,
        full_name: user.full_name,
        avatar_url: null,
        status: 'pending_outgoing',
      },
    ])
  }

  const sectionClass =
    'overflow-hidden rounded-card border border-primary-light/60 bg-white shadow-[0_8px_24px_rgba(17,17,17,0.08)]'
  const headingClass =
    'border-b border-primary-light/50 bg-primary-light/20 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-ink/60'

  return (
    <MainLayout title="Friends">
      <div className="mx-auto max-w-2xl space-y-4">
        <Button
          className="hidden w-full md:inline-flex"
          onClick={() => setModalOpen(true)}
        >
          <UserPlus size={18} />
          Add Friend
        </Button>

        {incoming.length > 0 && (
          <section aria-labelledby="requests-heading" className={sectionClass}>
            <h2 id="requests-heading" className={headingClass}>
              Friend Requests ({incoming.length})
            </h2>
            <ul className="divide-y divide-primary-light/40">
              {incoming.map((f) => (
                <FriendRow
                  key={f.friend_id}
                  name={f.full_name}
                  subtitle="Wants to be your friend"
                  actions={
                    <div className="flex gap-1.5">
                      <ActionButton
                        label="Accept"
                        icon={Check}
                        tone="success"
                        onClick={() => respond(f.friend_id, true)}
                      />
                      <ActionButton
                        label="Decline"
                        icon={X}
                        tone="danger"
                        onClick={() => respond(f.friend_id, false)}
                      />
                    </div>
                  }
                />
              ))}
            </ul>
          </section>
        )}

        <section aria-labelledby="all-friends-heading" className={sectionClass}>
          <h2 id="all-friends-heading" className={headingClass}>
            My Friends ({accepted.length})
          </h2>
          {accepted.length === 0 ? (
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

        {outgoing.length > 0 && (
          <section aria-labelledby="sent-heading" className={sectionClass}>
            <h2 id="sent-heading" className={headingClass}>
              Requests Sent ({outgoing.length})
            </h2>
            <ul className="divide-y divide-primary-light/40">
              {outgoing.map((f) => (
                <FriendRow
                  key={f.friend_id}
                  name={f.full_name}
                  subtitle="Waiting for a response"
                  actions={
                    <span className="rounded-full bg-periwinkle/60 px-3 py-1 text-xs font-medium text-ink/70">
                      Pending
                    </span>
                  }
                />
              ))}
            </ul>
          </section>
        )}

        <AddFriendModal
          open={modalOpen}
          onClose={() => setModalOpen(false)}
          onRequest={requestFriend}
          sentTo={sentTo}
        />

        <ConfirmDialog
          open={!!removing}
          title={`Remove ${removingFriend?.full_name ?? 'friend'}?`}
          message="They will be removed from your friends list and you will no longer see each other's posts. You can send them a new friend request later."
          confirmLabel="Remove Friend"
          onConfirm={() => removeFriend(removing)}
          onClose={() => setRemoving(null)}
        />
      </div>
    </MainLayout>
  )
}
