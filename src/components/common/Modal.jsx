import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'

/**
 * Shared modal dialog. Covers the screen with a dark overlay, centers a
 * white rounded card, and closes on overlay click, X button, or Escape.
 */
export default function Modal({
  open,
  onClose,
  title,
  children,
  maxWidth = 'max-w-lg',
}) {
  // Track where the press STARTED: a click that begins inside the card
  // (e.g. highlighting text) and releases on the backdrop must NOT close
  // the modal — only presses that start on the backdrop do.
  const mouseDownOnBackdropRef = useRef(false)

  useEffect(() => {
    if (!open) return
    function handleEscape(e) {
      if (e.key === 'Escape') onClose?.()
    }
    document.addEventListener('keydown', handleEscape)
    return () => document.removeEventListener('keydown', handleEscape)
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={typeof title === 'string' ? title : undefined}
      onMouseDown={(e) => {
        mouseDownOnBackdropRef.current = e.target === e.currentTarget
      }}
      onClick={(e) => {
        if (mouseDownOnBackdropRef.current && e.target === e.currentTarget) {
          onClose?.()
        }
        mouseDownOnBackdropRef.current = false
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-0 backdrop-blur-sm sm:items-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full ${maxWidth} max-h-[90vh] overflow-y-auto rounded-t-3xl bg-white p-6 shadow-[0_24px_48px_rgba(17,17,17,0.2)] sm:rounded-3xl`}
      >
        <div className="mb-4 flex items-center justify-between">
          {title && <h2 className="text-lg font-semibold text-ink">{title}</h2>}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="ml-auto flex h-9 w-9 items-center justify-center rounded-full text-ink/50 transition hover:bg-periwinkle/60 hover:text-ink"
          >
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}
