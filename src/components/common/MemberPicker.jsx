/**
 * Shared member picker with two variants:
 * - 'invite': each row carries an explicit action button — Invite →
 *   Cancel (and "Invite Again" for people who previously declined) — so
 *   the user always knows they are inviting, not just selecting.
 * - 'select': rows toggle on tap (kept for future uses).
 *
 * Shows the most recent 5 friends by default, with a search bar covering
 * ALL friends so older ones stay reachable.
 *
 * NOTE for the social-module owner (Jason): "recent active friends" is
 * currently a hardcoded FRIEND_DIRECTORY in groupStore.js. Replace its
 * source with the real friends query (accepted, most recently active
 * first) — this component needs no changes.
 */
import { useState } from 'react'
import { Check, Search, UserPlus, X } from 'lucide-react'
import { Avatar } from './Navbar'
import { FRIEND_DIRECTORY } from '../../data/mock/groupStore'

const RECENT_LIMIT = 5

export default function MemberPicker({
  selectedIds,
  onToggle,
  onInvite,
  variant = 'select',
  excludeIds = [],
  declinedIds = [],
  label = 'Members',
  searchLabel = 'Search friends to add',
  emptyText = 'No friends match your search.',
  hint,
}) {
  const [query, setQuery] = useState('')
  const declined = new Set(declinedIds)

  const excluded = new Set(excludeIds)
  const candidates = FRIEND_DIRECTORY.filter((f) => !excluded.has(f.user_id))
  const matching = query.trim()
    ? candidates.filter((f) =>
        f.full_name.toLowerCase().includes(query.trim().toLowerCase())
      )
    : candidates
  const options = query.trim() ? matching : matching.slice(0, RECENT_LIMIT)

  const rowLabel = (friend) =>
    variant === 'invite'
      ? // Action buttons carry their own accessible names; the row's
        // text is the person's name only.
        friend.full_name
      : selectedIds.has(friend.user_id)
        ? `${friend.full_name} (selected)`
        : `Select ${friend.full_name}`

  return (
    <div
      role="group"
      aria-label={label}
      className="space-y-2 rounded-2xl border border-primary-light bg-primary-light/10 p-3"
    >
      <div className="relative">
        <Search
          size={16}
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink/40"
        />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search friends..."
          aria-label={searchLabel}
          className="w-full rounded-full border border-primary-light bg-white py-2 pl-9 pr-4 text-sm text-ink placeholder-ink/40 outline-none transition focus:border-primary"
        />
      </div>

      <ul aria-label={`${label} options`} className="max-h-44 space-y-1 overflow-y-auto">
        {options.map((friend) => {
          const selected = selectedIds?.has(friend.user_id) ?? false
          return (
            <li
              key={friend.user_id}
              className="flex items-center gap-2 rounded-xl px-3 py-2 bg-white"
            >
              <Avatar name={friend.full_name} colorIndex={friend.full_name.length % 4} />
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">
                {friend.full_name}
              </span>
              {variant === 'invite' ? (
                selected ? (
                  <button
                    type="button"
                    onClick={() => onToggle(friend.user_id)}
                    className="flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-expense/40 bg-white px-3 text-xs font-semibold text-expense transition hover:bg-expense/10"
                  >
                    <X size={14} />
                    Cancel
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onInvite(friend.user_id)}
                    className="flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-primary px-3 text-xs font-semibold text-white transition hover:bg-primary/90"
                  >
                    <UserPlus size={14} />
                    {declined.has(friend.user_id) ? 'Invite Again' : 'Invite'}
                  </button>
                )
              ) : (
                <button
                  type="button"
                  aria-pressed={selected}
                  aria-label={rowLabel(friend)}
                  onClick={() => onToggle(friend.user_id)}
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition ${
                    selected
                      ? 'bg-primary text-white'
                      : 'border border-primary-light text-ink/40 hover:bg-primary-light/30'
                  }`}
                >
                  {selected ? <Check size={16} /> : <UserPlus size={16} className="opacity-0" />}
                </button>
              )}
            </li>
          )
        })}
        {options.length === 0 && (
          <li className="px-3 py-4 text-center text-sm text-ink/50">{emptyText}</li>
        )}
      </ul>

      <p className="text-xs text-ink/50">
        {hint ??
          (query.trim()
            ? `${matching.length} matching friend${matching.length === 1 ? '' : 's'}`
            : `Showing ${options.length} most recent — search to find others`)}
      </p>
    </div>
  )
}
