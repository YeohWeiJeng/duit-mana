/**
 * Shared member picker: shows the most recent 5 friends by default as
 * tappable rows, with a search bar that covers ALL friends so older ones
 * stay reachable (same pattern as the post composer's transaction picker;
 * the group-expense forms reuse it too).
 *
 * NOTE for the social-module owner (Jason): "recent active friends" is
 * currently a hardcoded FRIEND_DIRECTORY in groupStore.js. Replace its
 * source with the real friends query (accepted, most recently active
 * first) — this component needs no changes.
 */
import { useState } from 'react'
import { Check, Search } from 'lucide-react'
import { Avatar } from './Navbar'
import { FRIEND_DIRECTORY } from '../../data/mock/groupStore'

const RECENT_LIMIT = 5

export default function MemberPicker({
  selectedIds,
  onToggle,
  excludeIds = [],
  label = 'Members',
  searchLabel = 'Search friends to add',
  emptyText = 'No friends match your search.',
  hint,
}) {
  const [query, setQuery] = useState('')

  const excluded = new Set(excludeIds)
  const candidates = FRIEND_DIRECTORY.filter((f) => !excluded.has(f.user_id))
  const matching = query.trim()
    ? candidates.filter((f) =>
        f.full_name.toLowerCase().includes(query.trim().toLowerCase())
      )
    : candidates
  const options = query.trim() ? matching : matching.slice(0, RECENT_LIMIT)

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
          const selected = selectedIds.has(friend.user_id)
          return (
            <li key={friend.user_id}>
              <button
                type="button"
                aria-pressed={selected}
                onClick={() => onToggle(friend.user_id)}
                className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm transition ${
                  selected
                    ? 'bg-primary text-white'
                    : 'bg-white text-ink hover:bg-primary-light/30'
                }`}
              >
                <Avatar name={friend.full_name} colorIndex={friend.full_name.length % 4} />
                <span className="min-w-0 flex-1 truncate font-medium">
                  {friend.full_name}
                </span>
                {selected && <Check size={16} className="shrink-0" />}
              </button>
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
