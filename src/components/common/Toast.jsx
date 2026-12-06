import { useEffect } from 'react'
import { CheckCircle2, XCircle } from 'lucide-react'

/**
 * Lightweight top toast. Fixed at the top of the screen (z-50, above the
 * navbar and modals), auto-dismisses after `duration` ms, and closes
 * immediately on tap. Success and error are the only tones we need.
 *
 * Usage: the parent keeps `const [toast, setToast] = useState(null)` and
 * renders `{toast && <Toast message={toast.message} tone={toast.tone} onClose={() => setToast(null)} />}`.
 */
export default function Toast({ message, tone = 'success', duration = 3000, onClose }) {
  useEffect(() => {
    if (!duration) return undefined
    const timer = setTimeout(onClose, duration)
    return () => clearTimeout(timer)
  }, [duration, onClose])

  const isError = tone === 'error'

  return (
    <div
      role="status"
      aria-live="polite"
      onClick={onClose}
      className={`fixed left-1/2 top-4 z-50 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 cursor-pointer items-center gap-2 rounded-full border bg-white px-4 py-2.5 text-sm font-medium shadow-[0_8px_24px_rgba(17,17,17,0.18)] ${
        isError ? 'border-expense/40' : 'border-income/40'
      }`}
      style={{ animation: 'toast-in 180ms ease-out' }}
    >
      <style>{`@keyframes toast-in { from { opacity: 0; transform: translateY(-8px) } to { opacity: 1 } }`}</style>
      {isError ? (
        <XCircle size={18} className="shrink-0 text-expense" />
      ) : (
        <CheckCircle2 size={18} className="shrink-0 text-income" />
      )}
      <span className="text-ink">{message}</span>
    </div>
  )
}
