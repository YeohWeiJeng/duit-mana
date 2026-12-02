/**
 * Shared pagination controls: Previous/Next arrows around at most five
 * page numbers, with the current page always visible and overflow
 * collapsed to ellipsis (e.g. Previous … 2 3 4 5 6 … Next when on page
 * 4 of many). Renders nothing when there is only one page.
 */
import { ChevronLeft, ChevronRight } from 'lucide-react'

/** Window of at most 5 page numbers around `current`, with ellipsis
    markers where the sequence breaks. Returns e.g.
    ['…',2,3,4,5,6,'…'] for page 4 of 9 — numbers are pages, '…' marks
    hidden ranges. Total page count never exceeds 5 numbers. */
function pageWindow(total, current) {
  const maxNumbers = 5
  if (total <= maxNumbers) {
    return Array.from({ length: total }, (_, i) => i + 1)
  }
  let start = Math.max(1, current - 2)
  const end = Math.min(total, start + maxNumbers - 1)
  start = Math.max(1, end - maxNumbers + 1)

  const items = []
  if (start > 1) items.push('…')
  for (let p = start; p <= end; p++) items.push(p)
  if (end < total) items.push('…')
  return items
}

export default function Pagination({ page, totalPages, onPageChange, label = 'Pages' }) {
  if (totalPages <= 1) return null
  const items = pageWindow(totalPages, page)

  const navClass =
    'flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-40'
  const numClass = (active) =>
    `flex h-8 w-8 items-center justify-center rounded-lg text-xs font-semibold transition ${
      active ? 'bg-primary text-white' : 'text-ink/60 hover:bg-primary-light/30'
    }`

  return (
    <nav aria-label={label} className="flex items-center justify-center gap-1 pt-2">
      <button
        type="button"
        aria-label="Previous page"
        disabled={page === 1}
        onClick={() => onPageChange(page - 1)}
        className={`${navClass} text-ink/60 hover:bg-primary-light/30`}
      >
        <ChevronLeft size={14} />
        Previous
      </button>

      {items.map((item, index) =>
        item === '…' ? (
          <span key={`ellipsis-${index}`} aria-hidden="true" className="px-1 text-xs text-ink/40">
            …
          </span>
        ) : (
          <button
            key={item}
            type="button"
            aria-label={`Page ${item}`}
            aria-current={item === page ? 'page' : undefined}
            onClick={() => onPageChange(item)}
            className={numClass(item === page)}
          >
            {item}
          </button>
        )
      )}

      <button
        type="button"
        aria-label="Next page"
        disabled={page === totalPages}
        onClick={() => onPageChange(page + 1)}
        className={`${navClass} text-ink/60 hover:bg-primary-light/30`}
      >
        Next
        <ChevronRight size={14} />
      </button>
    </nav>
  )
}
