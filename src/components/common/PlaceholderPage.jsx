import { Hammer } from 'lucide-react'

/**
 * Temporary themed placeholder used while the UI phase is in progress.
 * Every page keeps its route and navigation so the shell can be tested
 * end-to-end; each module phase replaces this with the real screen.
 */
export default function PlaceholderPage({ title, note }) {
  return (
    <div className="mx-auto flex max-w-2xl flex-col items-center rounded-3xl border border-primary-light/60 bg-white p-10 text-center shadow-[0_8px_24px_rgba(17,17,17,0.08)]">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-periwinkle">
        <Hammer className="h-7 w-7 text-primary" />
      </div>
      <h2 className="text-xl font-bold text-ink">{title}</h2>
      <p className="mt-2 max-w-sm text-sm text-ink/60">
        {note ?? 'This page is designed and coming in an upcoming phase.'}
      </p>
    </div>
  )
}
