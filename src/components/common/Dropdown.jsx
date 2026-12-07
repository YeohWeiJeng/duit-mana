/**
 * Custom dropdown replacing native <select> (which renders its option
 * popup outside the modal/viewport on mobile). Portal-rendered list,
 * outside-click + Escape closing, opens upward when near the viewport
 * bottom, styled to the theme.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown } from 'lucide-react'

export default function Dropdown({
  label,
  options,
  groups,
  value,
  onChange,
  align = 'left',
  minWidth = '8rem',
  buttonWidth,
  buttonClassName,
}) {
  const [open, setOpen] = useState(false)
  const [listPos, setListPos] = useState(null)
  const buttonRef = useRef(null)

  // Grouped mode passes `groups`; resolve the selected label from either
  // shape so the button text works in both.
  const flatOptions = options ?? groups?.flatMap((g) => g.options) ?? []
  const flatOptionsLength = flatOptions.length
  const selected = flatOptions.find((o) => o.value === value)

  const measure = useCallback(() => {
    if (!buttonRef.current) return
    const rect = buttonRef.current.getBoundingClientRect()
    const estimatedHeight = Math.min(flatOptionsLength, 8) * 36 + 16
    const up =
      rect.bottom + estimatedHeight > window.innerHeight &&
      rect.top > estimatedHeight
    setListPos({
      left:
        align === 'right'
          ? Math.max(8, rect.right - Math.max(220, rect.width))
          : rect.left,
      bottom: up ? window.innerHeight - rect.top + 4 : undefined,
      top: up ? undefined : rect.bottom + 4,
    })
  }, [align, flatOptionsLength])

  // Measure synchronously after the open paint so the list never appears
  // at a stale position (e.g. under the neighbouring picker).
  useEffect(() => {
    if (!open) return
    measure()
    function onDocClick(e) {
      if (buttonRef.current?.contains(e.target)) return
      if (document.querySelector('[role="listbox"]')?.contains(e.target)) return
      setOpen(false)
    }
    function onKey(e) {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('resize', measure)
    document.addEventListener('mousedown', onDocClick)
    document.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('resize', measure)
      document.removeEventListener('mousedown', onDocClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, measure])

  return (
    <>
      <button
        type="button"
        ref={buttonRef}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        style={buttonWidth ? { width: buttonWidth } : undefined}
        onClick={() => setOpen((v) => !v)}
        className={`flex items-center justify-between gap-2 rounded-full border border-primary-light bg-white px-3 py-1.5 text-sm font-medium text-ink transition hover:border-primary ${buttonClassName ?? ''}`}
      >
        <span className="max-w-36 truncate">{selected?.label ?? 'Select…'}</span>
        <ChevronDown
          size={14}
          className={`shrink-0 text-ink/50 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open &&
        listPos &&
        createPortal(
          <ul
            role="listbox"
            aria-label={label}
            style={{ ...listPos, position: 'fixed', minWidth, maxHeight: 288 }}
            className="z-50 overflow-y-auto rounded-2xl border border-primary-light bg-white p-1 shadow-[0_16px_40px_rgba(17,17,17,0.18)]"
          >
            {groups
              ? groups.map((g) => (
                  <li key={g.label} aria-hidden="false">
                    <span className="block px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-ink/40">
                      {g.label}
                    </span>
                    <ul role="group" aria-label={g.label}>
                      {g.options.map((option) => (
                        <li key={option.value}>
                          <button
                            type="button"
                            role="option"
                            aria-selected={option.value === value}
                            onClick={() => {
                              onChange(option.value)
                              setOpen(false)
                            }}
                            className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm transition ${
                              option.value === value
                                ? 'bg-primary text-white'
                                : 'text-ink hover:bg-primary-light/30'
                            }`}
                          >
                            <span className="truncate">{option.label}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))
              : options.map((option) => (
              <li key={option.value}>
                <button
                  type="button"
                  role="option"
                  aria-selected={option.value === value}
                  onClick={() => {
                    onChange(option.value)
                    setOpen(false)
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm transition ${
                    option.value === value
                      ? 'bg-primary text-white'
                      : 'text-ink hover:bg-primary-light/30'
                  }`}
                >
                  <span className="truncate">{option.label}</span>
                  {option.value === value && <Check size={14} className="shrink-0" />}
                </button>
              </li>
            ))}
          </ul>,
          document.body
        )}
    </>
  )
}
