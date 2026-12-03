import { useEffect } from 'react'
import { AlertTriangle } from 'lucide-react'
import Button from './Button'

/**
 * Confirmation dialog for destructive or hard-to-reverse actions (removing
 * a friend, deleting a transaction, leaving a group...). Explains the
 * consequence in plain language before the action runs, so a stray tap
 * while scrolling can't silently destroy data.
 */
export default function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  onConfirm,
  onClose,
}) {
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
      role="alertdialog"
      aria-modal="true"
      aria-label={title}
      // Close only when the press STARTS on the backdrop (see Modal.jsx)
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.dataset.press = '1'
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && e.currentTarget.dataset.press === '1') {
          onClose?.()
        }
        delete e.currentTarget.dataset.press
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-[0_24px_48px_rgba(17,17,17,0.2)]"
      >
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-expense/10 text-expense">
            <AlertTriangle size={20} />
          </span>
          <div>
            <h2 className="text-base font-semibold text-ink">{title}</h2>
            <p className="mt-1 text-sm leading-relaxed text-ink/60">{message}</p>
          </div>
        </div>

        <div className="mt-5 flex gap-2">
          <Button variant="secondary" className="flex-1" onClick={onClose}>
            {cancelLabel}
          </Button>
          <Button variant="danger" className="flex-1" onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  )
}
