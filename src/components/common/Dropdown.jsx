/**
 * Custom dropdown replacing native <select> (which renders its option
 * popup outside the modal/viewport on mobile). Portal-rendered list,
 * keyboard + outside-click + Escape closing, styled to the theme.
 */
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown } from 'lucide-react'

export default function Dropdown({
  label,
  options,
  value,
  onChange,
  align = 'left',
  minWidth = '8rem',
}) {
  const [open, setOpen] = useState(false)
  const [, setDropUp] = useState(false)
  const [listPos, setListPos] = useState(null)
  const buttonRef = useRef(null)
  const listRef = useRef(null)

  const selected = options.find((o) => o.value === value)

  // Close on outside click / Escape while measuring space to open
  // upward when the list would overflow the viewport bottom.
  useEffect(() => {
    if (!open) return
    function onDocClick(e) {
      if (
        buttonRef.current?.contains(e.target) ||
        listRef.current?.contains(e.target)
      ) {
        return
      }
      setOpen(false)
    }
    function onKey(e) {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDocClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDocClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  // Measure and freeze the list position when opening (refs are only
  // touched inside effects — never during render).
  useEffect(() => {
    if (!open || !buttonRef.current) return
    const rect = buttonRef.current.getBoundingClientRect()
    const estimatedHeight = Math.min(options.length, 8) * 36 + 16
    const up =
      rect.bottom + estimatedHeight > window.innerHeight &&
      rect.top > estimatedHeight
    setDropUp(up)
    setListPos({
      left: align === 'right' ? Math.max(8, rect.right - 220) : rect.left,
      bottom: up ? window.innerHeight - rect.top + 4 : undefined,
      top: up ? undefined : rect.bottom + 4,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  return (
    <>
      <button
        type="button"
        ref={buttonRef}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen((v) => !v)}
        className="flex items-center justify-between gap-2 rounded-full border border-primary-light bg-white px-3 py-1.5 text-sm font-medium text-ink transition hover:border-primary"
      >
        <span className="truncate">{selected?.label ?? 'Select…'}</span>
        <ChevronDown
          size={14}
          className={`shrink-0 text-ink/50 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open &&
        listPos &&
        createPortal(
          <ul
            ref={listRef}
            role="listbox"
            aria-label={label}
            style={{ ...listPos, position: 'fixed', minWidth, maxHeight: 288 }}
            className="z-50 overflow-y-auto rounded-2xl border border-primary-light bg-white p-1 shadow-[0_16px_40px_rgba(17,17,17,0.18)]"
          >
            {options.map((option) => (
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
