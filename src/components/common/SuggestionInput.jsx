/**
 * SuggestionInput — a text input that drops down frequency-ranked
 * suggestions from the user's own transaction history as they type
 * (Title, Merchant, Item name). Selecting one fills the input; typing
 * still works exactly as before. Suggestions are fetched via the async
 * `fetchSuggestions(query)` prop and debounce ~150ms.
 */
import { useEffect, useRef, useState } from 'react'

const inputClass =
  'w-full rounded-xl border border-primary-light bg-white px-4 py-2.5 text-sm text-ink placeholder-ink/40 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20'

export default function SuggestionInput({
  id,
  value,
  onChange,
  onPick,
  fetchSuggestions,
  placeholder,
  inputClassName = inputClass,
  ariaLabel,
}) {
  const [suggestions, setSuggestions] = useState([])
  const [open, setOpen] = useState(false)
  const [highlighted, setHighlighted] = useState(-1)
  const wrapperRef = useRef(null)
  const listRef = useRef(null)
  const requestId = useRef(0)

  // Debounced suggestion fetch as the user types
  useEffect(() => {
    const query = value ?? ''
    const id = ++requestId.current
    const timer = setTimeout(async () => {
      try {
        const results = await fetchSuggestions(query)
        if (requestId.current !== id) return
        setSuggestions(results ?? [])
      } catch {
        if (requestId.current === id) setSuggestions([])
      }
    }, 150)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])

  // Close on outside click
  useEffect(() => {
    if (!open) return
    function onDocClick(e) {
      if (!wrapperRef.current?.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
  }, [open])

  function pick(entry) {
    onChange?.(entry.value)
    onPick?.(entry)
    setOpen(false)
    setHighlighted(-1)
  }

  function onKeyDown(e) {
    if (!open || suggestions.length === 0) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setHighlighted((h) => (h + 1) % suggestions.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setHighlighted((h) => (h <= 0 ? suggestions.length - 1 : h - 1))
    } else if (e.key === 'Enter') {
      if (highlighted >= 0) {
        e.preventDefault()
        pick(suggestions[highlighted])
      } else {
        setOpen(false)
      }
    } else if (e.key === 'Escape') {
      setOpen(false)
    }
  }

  // Keep the highlighted option in view; mirror it for aria-activedescendant
  const activeOption = highlighted >= 0 ? `suggestion-${id}-${highlighted}` : ''
  useEffect(() => {
    if (highlighted >= 0) {
      listRef.current
        ?.querySelector(`#suggestion-${id}-${highlighted}`)
        ?.scrollIntoView({ block: 'nearest' })
    }
  }, [highlighted, id])

  function openList() {
    setOpen(true)
    setHighlighted(-1)
  }

  return (
    <div ref={wrapperRef} className="relative">
      <input
        id={id}
        type="text"
        role="combobox"
        aria-expanded={open && suggestions.length > 0}
        aria-controls={`suggestion-list-${id}`}
        aria-activedescendant={activeOption || undefined}
        aria-autocomplete="list"
        aria-label={ariaLabel}
        value={value}
        onChange={(e) => {
          onChange?.(e.target.value)
          openList()
        }}
        onFocus={openList}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        autoComplete="off"
        className={inputClassName}
      />
      {open && suggestions.length > 0 && (
        <ul
          id={`suggestion-list-${id}`}
          ref={listRef}
          role="listbox"
          aria-label={`${ariaLabel ?? id} suggestions from your past transactions`}
          className="absolute z-30 mt-1 w-full overflow-auto rounded-xl border border-primary-light bg-white py-1 shadow-[0_12px_32px_rgba(17,17,17,0.12)]"
        >
          {suggestions.map((entry, idx) => (
            <li key={entry.value}>
              <button
                type="button"
                id={`suggestion-${id}-${idx}`}
                role="option"
                aria-selected={highlighted === idx}
                onMouseDown={(e) => {
                  // mousedown so the input doesn't blur before the pick
                  e.preventDefault()
                  pick(entry)
                }}
                onMouseEnter={() => setHighlighted(idx)}
                className={`flex w-full items-center justify-between gap-2 px-4 py-2 text-left text-sm transition ${
                  highlighted === idx
                    ? 'bg-primary-light/40 text-ink'
                    : 'text-ink hover:bg-primary-light/20'
                }`}
              >
                <span className="truncate">{entry.value}</span>
                <span className="shrink-0 text-xs text-ink/50">
                  used {entry.count}×
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
