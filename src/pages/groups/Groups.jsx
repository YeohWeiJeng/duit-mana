/**
 * Groups list — demo module backed by the in-memory groupStore so edits
 * persist while navigating. Search + status filter chips, invitation
 * cards (accept/reject in the invitee's own context), and group cards
 * for active/closed groups. Backend phase swaps store calls for Supabase.
 */
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Check, Plus, Search, Users, X } from 'lucide-react'
import MainLayout from '../../components/layout/MainLayout'
import Modal from '../../components/common/Modal'
import MemberPicker from '../../components/common/MemberPicker'
import Button from '../../components/common/Button'
import { Avatar } from '../../components/common/Navbar'
import { useFab } from '../../components/common/FabContext'
import {
  getGroups,
  subscribe,
  createGroup,
  acceptInvitation,
  rejectInvitation,
  MY_ID,
} from '../../data/mock/groupStore'
import { formatCurrency } from '../../utils/formatCurrency'

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'invitations', label: 'Invitations' },
  { value: 'closed', label: 'Closed' },
]

/** One-liner settlement suggestions: who should pay whom to zero out. */
function suggestSettlements(members) {
  const debtors = members
    .filter((m) => m.status !== 'invited' && Number(m.net_balance) < -0.004)
    .map((m) => ({ ...m, left: Number(m.net_balance) }))
    .sort((a, b) => a.left - b.left)
  const creditors = members
    .filter((m) => m.status !== 'invited' && Number(m.net_balance) > 0.004)
    .map((m) => ({ ...m, left: Number(m.net_balance) }))
    .sort((a, b) => b.left - a.left)

  const moves = []
  let i = 0
  let j = 0
  while (i < debtors.length && j < creditors.length) {
    const pay = Math.min(-debtors[i].left, creditors[j].left)
    moves.push({ from: debtors[i].full_name, to: creditors[j].full_name, amount: pay })
    debtors[i].left += pay
    creditors[j].left -= pay
    if (Math.abs(debtors[i].left) < 0.005) i++
    if (creditors[j].left < 0.005) j++
  }
  return moves
}

/** Invitation card — shows group basics WITHOUT internal expenses or
    balances; acceptance lives here (the invitee's own context). */
function InvitationCard({ group, inviterName, onAccept, onReject }) {
  const others = group.members.filter((m) => m.user_id !== MY_ID).slice(0, 5)
  return (
    <article
      aria-label={`Invitation to ${group.name}`}
      className="rounded-card border-2 border-accent/40 bg-white p-5 shadow-[0_8px_24px_rgba(246,32,136,0.12)]"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-semibold text-accent">
            Invitation
          </span>
          <h2 className="mt-1.5 truncate text-base font-semibold text-ink">{group.name}</h2>
          {group.description && (
            <p className="mt-0.5 truncate text-xs text-ink/50">{group.description}</p>
          )}
          <p className="mt-1 text-xs text-ink/60">
            Invited by <span className="font-medium">{inviterName}</span>
          </p>
        </div>
      </div>

      <div className="mt-3 flex items-center gap-1">
        {others.map((m) => (
          <Avatar key={m.user_id} name={m.full_name} colorIndex={m.full_name.length % 4} />
        ))}
        {others.length === 0 && (
          <span className="text-xs text-ink/50">No members have joined yet</span>
        )}
        {others.length > 0 && (
          <span className="ml-2 flex items-center gap-1 text-xs text-ink/50">
            <Users size={12} />
            {others.length}
          </span>
        )}
      </div>

      <div className="mt-4 flex gap-2">
        <Button className="flex-1" onClick={onAccept}>
          <Check size={16} />
          Accept
        </Button>
        <Button variant="secondary" className="flex-1" onClick={onReject}>
          <X size={16} />
          Reject
        </Button>
      </div>
    </article>
  )
}

function GroupCard({ group }) {
  const closed = group.status === 'closed'
  const me = group.members.find((m) => m.user_id === MY_ID)
  const myBalance = me ? Number(me.net_balance) : 0
  const settlements = suggestSettlements(group.members)

  return (
    <Link
      to={`/groups/${group.id}`}
      className={`block rounded-card border border-primary-light/60 bg-white p-5 shadow-[0_8px_24px_rgba(17,17,17,0.08)] transition hover:border-primary hover:shadow-[0_12px_28px_rgba(62,54,176,0.15)] ${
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
          <Avatar key={m.user_id} name={m.full_name} colorIndex={m.full_name.length % 4} />
        ))}
        {group.members.length > 5 && (
          <span className="text-xs text-ink/50">+{group.members.length - 5}</span>
        )}
        <span className="ml-2 flex items-center gap-1 text-xs text-ink/50">
          <Users size={12} />
          {group.members.filter((m) => m.status !== 'invited').length}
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
                .map((s) => `${s.from} pays ${s.to} ${formatCurrency(s.amount)}`)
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

/** Create Group modal shared by the desktop button and the mobile FAB. */
function CreateGroupModal({ open, onClose }) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [memberIds, setMemberIds] = useState(() => new Set())
  const [error, setError] = useState('')

  function submit(e) {
    e.preventDefault()
    if (!name.trim()) {
      setError('Please give the group a name.')
      return
    }
    if (memberIds.size === 0) {
      setError('Invite at least one member — a group needs two people or more.')
      return
    }
    createGroup(name.trim(), description.trim(), [...memberIds])
    setName('')
    setDescription('')
    setMemberIds(new Set())
    setError('')
    onClose()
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

        {/* Initial invitations: you join automatically as owner */}
        <div>
          <p className="mb-1 text-sm font-medium text-ink/80">
            Invite members <span className="text-ink/50">(you are added automatically)</span>
          </p>
          <MemberPicker
            variant="invite"
            selectedIds={memberIds}
            onInvite={(id) => setMemberIds((prev) => new Set(prev).add(id))}
            onToggle={(id) =>
              setMemberIds((prev) => {
                const next = new Set(prev)
                next.delete(id)
                return next
              })
            }
            searchLabel="Search friends to invite to the group"
            hint="Tap Invite to send an invitation — Cancel to withdraw it."
          />
        </div>

        <div className="flex gap-2 pt-1">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" className="flex-1">
            Create Group
          </Button>
        </div>
      </form>
    </Modal>
  )
}

export default function Groups() {
  const [groups, setGroups] = useState(getGroups)
  const [filter, setFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const fab = useFab()

  useEffect(() => subscribe(setGroups), [])

  // Register the Create Group modal as this page's mobile FAB action.
  useEffect(() => {
    fab?.setAction({
      label: 'Create Group',
      content: <CreateGroupModal onClose={() => setModalOpen(false)} />,
    })
    return () => fab?.setAction(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const query = search.trim().toLowerCase()

  const myInvitations = useMemo(
    () =>
      groups.filter(
        (g) =>
          g.members.some((m) => m.user_id === MY_ID && m.status === 'invited')
      ),
    [groups]
  )

  const myGroups = useMemo(
    () =>
      groups.filter(
        (g) =>
          // I'm a joined (non-invited) member and it's not an invitation
          g.members.some((m) => m.user_id === MY_ID && m.status !== 'invited')
      ),
    [groups]
  )

  const matches = (g) =>
    !query ||
    g.name.toLowerCase().includes(query) ||
    (g.description ?? '').toLowerCase().includes(query)

  const visibleInvitations =
    filter === 'all' || filter === 'invitations'
      ? myInvitations.filter(matches)
      : []
  const visibleGroups = myGroups
    .filter(matches)
    .filter((g) => filter === 'all' || filter === g.status)

  function inviterOf(group) {
    // The demo's invites carry no inviter id — fall back to the owner.
    const owner = group.members.find((m) => m.is_owner)
    return owner?.full_name ?? 'a friend'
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

        {visibleInvitations.length > 0 && (
          <section aria-label="Your invitations" className="space-y-3">
            {visibleInvitations.map((g) => (
              <InvitationCard
                key={g.id}
                group={g}
                inviterName={inviterOf(g)}
                onAccept={() => acceptInvitation(g.id, MY_ID)}
                onReject={() => rejectInvitation(g.id, MY_ID)}
              />
            ))}
          </section>
        )}

        {visibleGroups.length === 0 && visibleInvitations.length === 0 ? (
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
          visibleGroups.map((group) => <GroupCard key={group.id} group={group} />)
        )}

        <CreateGroupModal
          open={modalOpen}
          onClose={() => setModalOpen(false)}
        />
      </div>
    </MainLayout>
  )
}
