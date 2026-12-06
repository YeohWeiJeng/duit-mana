/**
 * Groups list — backed by Supabase via groupService. Search + status
 * filter chips and group cards with the user's derived balance and
 * settlement suggestions. Create Group modal supports registered friends
 * (direct-add, from the friends tables) and external members by name.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Check, Plus, Search, Users, X } from 'lucide-react'
import MainLayout from '../../components/layout/MainLayout'
import Modal from '../../components/common/Modal'
import Button from '../../components/common/Button'
import { Avatar } from '../../components/common/Navbar'
import { useFab } from '../../components/common/FabContext'
import { useAuth } from '../../contexts/AuthContext'
import {
  getMyGroups,
  createGroup,
  getFriendOptions,
  getMyInvitations,
  acceptInvitation,
  declineInvitation,
} from '../../services/groupService'
import { formatCurrency } from '../../utils/formatCurrency'

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'closed', label: 'Closed' },
]

/** One-liner settlement suggestions: who should pay whom to zero out. */
function suggestSettlements(members) {
  const debtors = members
    .filter((m) => Number(m.net_balance) < -0.004)
    .map((m) => ({ ...m, left: Number(m.net_balance) }))
    .sort((a, b) => a.left - b.left)
  const creditors = members
    .filter((m) => Number(m.net_balance) > 0.004)
    .map((m) => ({ ...m, left: Number(m.net_balance) }))
    .sort((a, b) => b.left - a.left)

  const moves = []
  let i = 0
  let j = 0
  while (i < debtors.length && j < creditors.length) {
    const pay = Math.min(-debtors[i].left, creditors[j].left)
    moves.push({
      fromName: debtors[i].display_name,
      toName: creditors[j].display_name,
      amount: pay,
    })
    debtors[i].left += pay
    creditors[j].left -= pay
    if (Math.abs(debtors[i].left) < 0.005) i++
    if (creditors[j].left < 0.005) j++
  }
  return moves
}

/** Invitation card — group basics only; no internal money data. */
function InvitationCard({ invitation, onAccept, onDecline }) {
  const g = invitation.group
  // Never silently vanish: if the group preview is unavailable (RLS or
  // a fetch hiccup), render a minimal card so the user can still respond.
  if (!g) {
    return (
      <article
        aria-label="Group invitation"
        className="rounded-card border-2 border-accent/40 bg-white p-5 shadow-[0_8px_24px_rgba(246,32,136,0.12)]"
      >
        <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-semibold text-accent">
          Invitation
        </span>
        <p className="mt-2 text-sm text-ink/60">
          You have been invited to a group by{' '}
          <span className="font-medium">{invitation.inviterName}</span>.
        </p>
        <div className="mt-4 flex gap-2">
          <Button className="flex-1" onClick={onAccept}>
            <Check size={16} />
            Accept
          </Button>
          <Button variant="secondary" className="flex-1" onClick={onDecline}>
            <X size={16} />
            Decline
          </Button>
        </div>
      </article>
    )
  }
  return (
    <article
      aria-label={`Invitation to ${g.name}`}
      className="rounded-card border-2 border-accent/40 bg-white p-5 shadow-[0_8px_24px_rgba(246,32,136,0.12)]"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-semibold text-accent">
            Invitation
          </span>
          <h2 className="mt-1.5 truncate text-base font-semibold text-ink">{g.name}</h2>
          {g.description && (
            <p className="mt-0.5 truncate text-xs text-ink/50">{g.description}</p>
          )}
          <p className="mt-1 text-xs text-ink/60">
            Invited by <span className="font-medium">{invitation.inviterName}</span>
          </p>
        </div>
      </div>
      <div className="mt-4 flex gap-2">
        <Button className="flex-1" onClick={onAccept}>
          <Check size={16} />
          Accept
        </Button>
        <Button variant="secondary" className="flex-1" onClick={onDecline}>
          <X size={16} />
          Decline
        </Button>
      </div>
    </article>
  )
}

function GroupCard({ group, myUserId }) {
  const closed = group.status === 'closed'
  const me = group.members.find((m) => m.user_id === myUserId)
  const myBalance = me ? Number(me.net_balance) : 0
  const settlements = suggestSettlements(group.members)
  const nameOf = (m) => (m.user_id === myUserId ? 'You' : m.display_name)

  return (
    <Link
      to={`/groups/${group.id}`}
      className={`block rounded-card border border-primary-light/60 bg-white p-5 shadow-card transition hover:border-primary hover:shadow-[0_12px_28px_rgba(62,54,176,0.15)] ${
        closed ? 'opacity-60' : ''
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-base font-semibold text-ink">
            {group.name}
            {closed && (
              <span className="ml-2 rounded-full bg-ink/10 px-2 py-0.5 align-middle text-[10px] font-semibold text-ink/60">
                Closed
              </span>
            )}
          </h2>
          {group.description && (
            <p className="mt-0.5 truncate text-xs text-ink/50">{group.description}</p>
          )}
        </div>
        <ArrowRight size={18} className="mt-1 shrink-0 text-ink/40" />
      </div>

      <div className="mt-3 flex items-center gap-1">
        {group.members.slice(0, 5).map((m) => (
          <Avatar key={m.id} name={m.display_name} colorIndex={m.display_name.length % 4} />
        ))}
        {group.members.length > 5 && (
          <span className="text-xs text-ink/50">+{group.members.length - 5}</span>
        )}
        <span className="ml-2 flex items-center gap-1 text-xs text-ink/50">
          <Users size={12} />
          {group.members.length}
        </span>
      </div>

      {!closed && (
        <>
          <div className="mt-3 flex items-center justify-between">
            <p className="text-sm text-ink/60">Your balance</p>
            <p
              className={`text-sm font-bold ${
                myBalance > 0.004 ? 'text-income' : myBalance < -0.004 ? 'text-expense' : 'text-ink/50'
              }`}
            >
              {myBalance < 0 && '−'}
              {formatCurrency(Math.abs(myBalance))}
            </p>
          </div>

          {settlements.length > 0 && (
            <p className="mt-2 rounded-xl bg-primary-light/20 px-3 py-2 text-xs text-ink/60">
              {settlements
                .slice(0, 2)
                .map((s) => `${s.fromName} pays ${s.toName} ${formatCurrency(s.amount)}`)
                .join(' · ')}
              {settlements.length > 2 ? ` · +${settlements.length - 2} more` : ''}
            </p>
          )}
        </>
      )}
      {closed && (
        <p className="mt-3 text-xs text-ink/50">
          This group is closed — history is read-only.
        </p>
      )}
    </Link>
  )
}

/** Create Group modal — direct-add members. Registered friends come from
    the friends tables; external members are typed by display name. */
function CreateGroupModal({ open, onClose, friends, onCreated }) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [pickedIds, setPickedIds] = useState(() => new Set())
  const [externalInput, setExternalInput] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  function submit(e) {
    e.preventDefault()
    setError('')
    if (!name.trim()) {
      setError('Please give the group a name.')
      return
    }
    const externalNames = externalInput
      .split(',')
      .map((n) => n.trim())
      .filter(Boolean)
    if (pickedIds.size === 0 && externalNames.length === 0) {
      setError('Invite at least one friend or add a guest by name.')
      return
    }
    setSaving(true)
    createGroup(name.trim(), description.trim(), {
      users: friends.filter((f) => pickedIds.has(f.user_id)),
      externalNames,
    })
      .then(() => {
        setName('')
        setDescription('')
        setPickedIds(new Set())
        setExternalInput('')
        onClose()
        onCreated?.()
      })
      .catch((err) => setError(err.message ?? 'Could not create the group.'))
      .finally(() => setSaving(false))
  }

  const inputClass =
    'w-full rounded-xl border border-primary-light bg-white px-4 py-2.5 text-sm text-ink placeholder-ink/40 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20'

  return (
    <Modal open={open} onClose={onClose} title="Create Group" maxWidth="max-w-md">
      <form onSubmit={submit} className="space-y-4">
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-expense/30 bg-expense/10 px-3 py-2 text-sm text-expense"
          >
            {error}
          </div>
        )}
        <div>
          <label htmlFor="group-name" className="mb-1 block text-sm font-medium text-ink/80">
            Group name
          </label>
          <input
            id="group-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Trip to Langkawi"
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="group-desc" className="mb-1 block text-sm font-medium text-ink/80">
            Description (optional)
          </label>
          <input
            id="group-desc"
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What is this group for?"
            className={inputClass}
          />
        </div>

        {/* Registered friends — direct-add */}
        <div>
          <p className="mb-1 text-sm font-medium text-ink/80">
            Invite friends <span className="text-ink/50">(they accept from their Groups page)</span>
          </p>
          {friends.length === 0 ? (
            <p className="rounded-xl bg-primary-light/10 px-3 py-2 text-xs text-ink/50">
              No friends yet — add friends in the Community, or type names below.
            </p>
          ) : (
            <ul className="max-h-40 space-y-1 overflow-y-auto rounded-xl border border-primary-light bg-primary-light/10 p-2">
              {friends.map((f) => {
                const picked = pickedIds.has(f.user_id)
                return (
                  <li key={f.user_id}>
                    <button
                      type="button"
                      aria-pressed={picked}
                      onClick={() =>
                        setPickedIds((prev) => {
                          const next = new Set(prev)
                          if (picked) next.delete(f.user_id)
                          else next.add(f.user_id)
                          return next
                        })
                      }
                      className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm transition ${
                        picked ? 'bg-primary text-white' : 'bg-white text-ink hover:bg-primary-light/30'
                      }`}
                    >
                      <Avatar name={f.full_name} colorIndex={f.full_name.length % 4} />
                      <span className="min-w-0 flex-1 truncate">{f.full_name}</span>
                      {picked && <span className="text-xs">will be invited</span>}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>

        {/* External members — not registered in the app */}
        <div>
          <label htmlFor="group-external" className="mb-1 block text-sm font-medium text-ink/80">
            Not using the app? <span className="text-ink/50">(optional)</span>
          </label>
          <input
            id="group-external"
            type="text"
            value={externalInput}
            onChange={(e) => setExternalInput(e.target.value)}
            placeholder="Names separated by commas, e.g. Ah Chong, Mei Ling"
            className={inputClass}
          />
          <p className="mt-1 text-xs text-ink/50">
            They join by name and share splits like everyone else.
          </p>
        </div>

        <div className="flex gap-2 pt-1">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" className="flex-1" disabled={saving}>
            {saving ? 'Creating…' : 'Create Group'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

export default function Groups() {
  const { user } = useAuth()
  const [groups, setGroups] = useState([])
  const [friends, setFriends] = useState([])
  const [invitations, setInvitations] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [filter, setFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const fab = useFab()

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError('')
    try {
      setGroups(await getMyGroups())
      setInvitations(await getMyInvitations())
    } catch (err) {
      setLoadError(err.message ?? 'Could not load your groups.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
    getFriendOptions()
      .then(setFriends)
      .catch(() => setFriends([]))
  }, [load])

  // Register the Create Group modal as this page's mobile FAB action.
  useEffect(() => {
    fab?.setAction({
      label: 'Create Group',
      content: (
        <CreateGroupModal
          onClose={() => setModalOpen(false)}
          friends={friends}
          onCreated={load}
        />
      ),
    })
    return () => fab?.setAction(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [friends])

  const query = search.trim().toLowerCase()
  const matches = (g) =>
    !query ||
    g.name.toLowerCase().includes(query) ||
    (g.description ?? '').toLowerCase().includes(query)

  const visibleGroups = groups
    .filter(matches)
    .filter((g) => filter === 'all' || filter === g.status)
  const visibleInvitations = invitations.filter((inv) =>
    filter === 'all' || filter === 'active' ? true : false
  )
  const myUserId = user?.id

  async function handleAccept(inv) {
    await acceptInvitation(inv.id)
    load()
  }

  async function handleDecline(inv) {
    await declineInvitation(inv.id)
    load()
  }

  return (
    <MainLayout title="Groups">
      <div className="mx-auto max-w-2xl space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search
              size={16}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink/40"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search groups"
              aria-label="Search groups"
              className="w-full rounded-full border border-primary-light/80 bg-white py-2 pl-9 pr-4 text-sm text-ink placeholder-ink/40 outline-none transition focus:border-primary"
            />
          </div>
          <div
            role="tablist"
            aria-label="Filter groups by status"
            className="flex gap-1 rounded-full bg-white p-1 shadow-[0_4px_12px_rgba(17,17,17,0.06)]"
          >
            {FILTERS.map((f) => (
              <button
                key={f.value}
                role="tab"
                aria-selected={filter === f.value}
                onClick={() => setFilter(f.value)}
                className={`rounded-full px-3 py-1.5 text-sm font-medium transition ${
                  filter === f.value ? 'bg-primary text-white' : 'text-ink/60 hover:text-ink'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <Button className="hidden md:inline-flex" onClick={() => setModalOpen(true)}>
            <Plus size={18} />
            Create Group
          </Button>
        </div>

        {loadError && (
          <div
            role="alert"
            className="rounded-2xl border border-expense/30 bg-expense/10 px-4 py-3 text-sm text-expense"
          >
            {loadError}{' '}
            <button onClick={load} className="font-semibold underline">
              Retry
            </button>
          </div>
        )}

        {visibleInvitations.length > 0 && (
          <section aria-label="Your invitations" className="space-y-3">
            {visibleInvitations.map((inv) => (
              <InvitationCard
                key={inv.id}
                invitation={inv}
                onAccept={() => handleAccept(inv)}
                onDecline={() => handleDecline(inv)}
              />
            ))}
          </section>
        )}

        {loading ? (
          <div className="rounded-card border border-primary-light/60 bg-white p-10 text-center text-sm text-ink/50">
            Loading your groups…
          </div>
        ) : visibleGroups.length === 0 && visibleInvitations.length === 0 ? (
          <div className="rounded-card border border-primary-light/60 bg-white p-10 text-center">
            <p className="text-sm font-medium text-ink">
              {query ? 'No groups match your search' : 'No groups here yet'}
            </p>
            <p className="mt-1 text-sm text-ink/50">
              {query
                ? 'Try another name or clear the filter.'
                : 'Create one with the + button to start splitting expenses.'}
            </p>
          </div>
        ) : (
          visibleGroups.map((group) => (
            <GroupCard key={group.id} group={group} myUserId={myUserId} />
          ))
        )}

        <CreateGroupModal
          open={modalOpen}
          onClose={() => setModalOpen(false)}
          friends={friends}
          onCreated={load}
        />
      </div>
    </MainLayout>
  )
}
