/**
 * Groups list — demo module backed by the in-memory groupStore so edits
 * persist while navigating. Each card shows members, your balance and a
 * "who owes whom" one-liner. The backend phase swaps store calls for
 * Supabase queries.
 */
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Plus, Users } from 'lucide-react'
import MainLayout from '../../components/layout/MainLayout'
import Modal from '../../components/common/Modal'
import MemberPicker from '../../components/common/MemberPicker'
import Button from '../../components/common/Button'
import { Avatar } from '../../components/common/Navbar'
import { useFab } from '../../components/common/FabContext'
import { getGroups, subscribe, createGroup, MY_ID } from '../../data/mock/groupStore'
import { formatCurrency } from '../../utils/formatCurrency'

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
    moves.push({ from: debtors[i].full_name, to: creditors[j].full_name, amount: pay })
    debtors[i].left += pay
    creditors[j].left -= pay
    if (Math.abs(debtors[i].left) < 0.005) i++
    if (creditors[j].left < 0.005) j++
  }
  return moves
}

function GroupCard({ group }) {
  const me = group.members.find((m) => m.user_id === MY_ID)
  const myBalance = me ? Number(me.net_balance) : 0
  const settlements = suggestSettlements(group.members)

  return (
    <Link
      to={`/groups/${group.id}`}
      className="block rounded-card border border-primary-light/60 bg-white p-5 shadow-[0_8px_24px_rgba(17,17,17,0.08)] transition hover:border-primary hover:shadow-[0_12px_28px_rgba(62,54,176,0.15)]"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-base font-semibold text-ink">{group.name}</h2>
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
          {group.members.length}
        </span>
      </div>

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
      setError('Pick at least one member — a group needs two people or more.')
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

        {/* Initial members: you are added automatically as owner */}
        <div>
          <p className="mb-1 text-sm font-medium text-ink/80">
            Initial members <span className="text-ink/50">(you are added automatically)</span>
          </p>
          <MemberPicker
            selectedIds={memberIds}
            onToggle={(id) =>
              setMemberIds((prev) => {
                const next = new Set(prev)
                if (next.has(id)) next.delete(id)
                else next.add(id)
                return next
              })
            }
            searchLabel="Search friends to add to the group"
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

  return (
    <MainLayout title="Groups">
      <div className="mx-auto max-w-2xl space-y-4">
        <Button className="hidden w-full md:inline-flex" onClick={() => setModalOpen(true)}>
          <Plus size={18} />
          Create Group
        </Button>

        {groups.length === 0 ? (
          <div className="rounded-card border border-primary-light/60 bg-white p-10 text-center">
            <p className="text-sm font-medium text-ink">No groups yet</p>
            <p className="mt-1 text-sm text-ink/50">
              Create one with the + button to start splitting expenses.
            </p>
          </div>
        ) : (
          groups.map((group) => <GroupCard key={group.id} group={group} />)
        )}

        <CreateGroupModal
          open={modalOpen}
          onClose={() => setModalOpen(false)}
        />
      </div>
    </MainLayout>
  )
}
