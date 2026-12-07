import { useEffect, useMemo, useState } from 'react'
import { ArrowDownLeft, ArrowUpRight, BellRing, Check, X } from "lucide-react"
import MainLayout from '../../components/layout/MainLayout'
import AddTransactionModal from '../../components/common/AddTransactionModal'
import Button from '../../components/common/Button'
import ConfirmDialog from '../../components/common/ConfirmDialog'
import {
  getPendingCaptures,
  getRecentDecisions,
  confirmCapture,
  rejectCapture,
} from '../../services/captureService'
import { getAccounts } from '../../services/accountService'
import { formatCurrency } from '../../utils/formatCurrency'

/**
 * Auto-Captured page (`/captures`) — the review queue for notification
 * captures pushed by the companion APK.
 *
 * Each pending capture is a draft: Confirm opens the standard
 * AddTransactionModal PREFILLED (type/amount/title/merchant/date from
 * the capture; account/category chosen by the user at confirm time).
 * Saving goes through confirm_notification_capture — the transaction
 * is created server-side (source='auto') and linked to the capture.
 * Reject flips the capture rejected (sensitive fields stripped
 * server-side).
 *
 * Pending drafts NEVER appear in Expenses/Analytics — only confirmed
 * transactions do. That is the design decision recorded in
 * AUTO_CAPTURE_PLAN.md (dedicated page keeps history "real records
 * only").
 */

function timeAgo(iso) {
  if (!iso) return ''
  const ms = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(ms / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.floor(hours / 24)
  return `${days} d ago`
}

/** Which TNG notification pattern produced this capture — derived from
 *  the dedup key, which embeds the notification title (set by the APK:
 *  `tng|<title>|<len>|<ts>|<device>`). Stable strings from the T2
 *  catalogue; unknown patterns fall back to a generic verb. */
function captureKind(capture) {
  const title = (capture.dedup_key ?? '').split('|')[1] ?? ''
  if (title.includes('Transfer Successful')) return 'transfer'
  if (title.includes('DuitNow Payment')) return 'pay'
  if (title.includes("You've received money")) return 'receive'
  // Ka-ching incoming + any unknown pattern
  return capture.direction === 'income' ? 'receive' : 'transfer'
}

/** Human title for the confirm form, per the capture kind:
 *  transfer → "Transfer to XXX", receive → "Receive Money from XXX",
 *  pay → "Pay to XXX". */
function captureTitle(capture) {
  const who = capture.counterparty ?? 'unknown'
  switch (captureKind(capture)) {
    case 'pay':
      return `Pay to ${who}`
    case 'receive':
      return `Receive Money from ${who}`
    default:
      return `Transfer to ${who}`
  }
}

/** Form-shaped prefill for the AddTransactionModal from a capture.
 *  account_id is prefilled with the user's TNG eWallet account (auto
 *  capture is TNG-only, so the money always moves there); the user can
 *  still change it. category stays a confirm-time choice. */
function captureToPrefill(capture, tngAccountId) {
  const isIncome = capture.direction === 'income'
  return {
    transaction_type: isIncome ? 'income' : 'expense',
    amount: String(capture.amount),
    account_id: tngAccountId ?? '',
    category_id: '',
    to_account_id: '',
    title: captureTitle(capture),
    description: capture.note ?? '',
    date: capture.captured_at,
    merchant: capture.counterparty ?? '',
    items: [],
  }
}

function CaptureCard({ capture, onConfirm, onReject }) {
  const isIncome = capture.direction === 'income'
  return (
    <li
      aria-label={`Capture ${isIncome ? 'income' : 'expense'} ${formatCurrency(capture.amount)} ${capture.counterparty ?? ''}`}
      className="rounded-card border border-primary-light/60 bg-white p-4 shadow-card"
    >
      <div className="flex items-center gap-3">
        <span
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
            isIncome ? 'bg-teal text-income' : 'bg-primary-light text-ink'
          }`}
        >
          {isIncome ? <ArrowDownLeft size={18} /> : <ArrowUpRight size={18} />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-ink">
            {capture.counterparty ?? 'Unknown sender'}
          </p>
          <p className="text-xs text-ink/50">
            Captured {timeAgo(capture.captured_at)} · from TNG
            {capture.note ? ` · "${capture.note}"` : ''}
          </p>
          {isIncome && (
            <p className="mt-1 text-[11px] font-medium text-income/80">
              Candidate income — confirm as income or reject
            </p>
          )}
        </div>
        <p
          className={`shrink-0 text-lg font-bold ${isIncome ? 'text-income' : 'text-expense'}`}
        >
          {isIncome ? '+' : '−'}
          {formatCurrency(Number(capture.amount))}
        </p>
      </div>
      <div className="mt-3 flex justify-end gap-2">
        <Button variant="secondary" onClick={() => onReject(capture)}>
          <X size={14} />
          Reject
        </Button>
        <Button onClick={() => onConfirm(capture)}>
          <Check size={14} />
          Confirm
        </Button>
      </div>
    </li>
  )
}

function DecisionRow({ capture }) {
  const confirmed = capture.status === 'confirmed'
  return (
    <li className="flex items-center gap-2 px-1 py-2 text-sm">
      <span
        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
          confirmed ? 'bg-teal/40 text-income' : 'bg-expense/10 text-expense'
        }`}
      >
        {confirmed ? <Check size={12} /> : <X size={12} />}
      </span>
      <span className="min-w-0 flex-1 truncate text-ink/70">
        {confirmed
          ? (capture.counterparty ?? 'Transaction')
          : 'Rejected capture'}
      </span>
      <span className="shrink-0 text-xs text-ink/40">
        {timeAgo(capture.decided_at)}
      </span>
    </li>
  )
}

export default function Captures() {
  const [pending, setPending] = useState([])
  const [decisions, setDecisions] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [confirming, setConfirming] = useState(null) // capture being confirmed
  const [rejecting, setRejecting] = useState(null) // capture being rejected
  const [deciding, setDeciding] = useState(false) // RPC in flight
  const [actionError, setActionError] = useState('')
  const [tngAccountId, setTngAccountId] = useState(null) // prefilled account

  function fetchAll() {
    Promise.all([getPendingCaptures(), getRecentDecisions(), getAccounts()])
      .then(([pendingRows, decisionRows, accounts]) => {
        setPending(pendingRows)
        setDecisions(decisionRows)
        // Auto-capture is TNG-only: prefill the confirm form with the
        // user's TNG eWallet account when one exists (any name containing
        // "tng"/"touch" — the user can still change it in the modal).
        const tng = accounts.find(
          (a) =>
            /tng|touch/i.test(a.name ?? '') || a.account_type === 'ewallet'
        )
        setTngAccountId(tng?.id ?? null)
        setLoadError('')
        setLoading(false)
      })
      .catch((err) => {
        setLoadError(err.message ?? 'Could not load captures.')
        setLoading(false)
      })
  }

  useEffect(() => {
    fetchAll()
  }, [])

  async function handleCaptureSubmit(form) {
    // Runs from the modal's onSubmitOverride: the modal has validated +
    // shaped the form; the confirm RPC creates the transaction
    // (source='auto') and links the capture server-side.
    setDeciding(true)
    setActionError('')
    try {
      await confirmCapture(confirming.id, {
        transaction_type: form.transaction_type,
        amount: form.amount,
        // Empty-string pickers must arrive as NULL — Postgres cannot
        // cast '' to uuid/bigint (the "invalid input syntax for type
        // uuid" failure).
        category_id: form.category_id || null,
        account_id: form.account_id || null,
        to_account_id: form.to_account_id || null,
        title: form.title,
        description: form.description ?? null,
        merchant: form.merchant ?? null,
        transaction_date: new Date(form.date).toISOString(),
      })
      setConfirming(null)
      fetchAll()
    } catch (err) {
      setActionError(err.message ?? 'Could not confirm the capture.')
      throw err // let the modal keep itself open + show its error state
    } finally {
      setDeciding(false)
    }
  }

  async function handleReject() {
    setDeciding(true)
    setActionError('')
    try {
      await rejectCapture(rejecting.id)
      setRejecting(null)
      fetchAll()
    } catch (err) {
      setActionError(err.message ?? 'Could not reject the capture.')
    } finally {
      setDeciding(false)
    }
  }

  const pendingCount = pending.length
  const heading = useMemo(
    () =>
      pendingCount === 0
        ? 'Auto-Captured'
        : `Auto-Captured (${pendingCount})`,
    [pendingCount]
  )

  return (
    <MainLayout title={heading}>
      <div className="mx-auto max-w-3xl space-y-6">
        {loadError && (
          <div
            role="alert"
            className="flex items-center gap-3 rounded-2xl border border-expense/30 bg-expense/10 px-4 py-3 text-sm text-expense"
          >
            <span className="min-w-0 flex-1">{loadError}</span>
            <Button variant="secondary" onClick={fetchAll} className="shrink-0">
              Retry
            </Button>
          </div>
        )}
        {actionError && (
          <div
            role="alert"
            className="rounded-2xl border border-expense/30 bg-expense/10 px-4 py-3 text-sm text-expense"
          >
            {actionError}
          </div>
        )}

        {loading && pending.length === 0 && decisions.length === 0 ? (
          <div className="space-y-4" aria-label="Loading captures" role="status">
            <div className="h-24 animate-pulse rounded-card bg-primary-light/40" />
            <div className="h-24 animate-pulse rounded-card bg-primary-light/40" />
          </div>
        ) : (
          <>
            {/* Pending review queue */}
            <section aria-labelledby="pending-heading">
              <div className="mb-3 flex items-center gap-2">
                <BellRing size={18} className="text-primary" />
                <h2 id="pending-heading" className="text-base font-semibold text-ink">
                  To review
                </h2>
                {pendingCount > 0 && (
                  <span className="rounded-full bg-accent/15 px-2 py-0.5 text-xs font-semibold text-accent">
                    {pendingCount} pending
                  </span>
                )}
              </div>
              {pending.length === 0 ? (
                <div className="rounded-card border border-primary-light/60 bg-white p-8 text-center shadow-card">
                  <p className="text-sm font-medium text-ink">
                    Nothing to review
                  </p>
                  <p className="mt-2 text-sm text-ink/50">
                    TNG payment notifications captured by the companion app
                    appear here for you to confirm into transactions.
                  </p>
                </div>
              ) : (
                <ul className="space-y-3">
                  {pending.map((c) => (
                    <CaptureCard
                      key={c.id}
                      capture={c}
                      onConfirm={setConfirming}
                      onReject={setRejecting}
                    />
                  ))}
                </ul>
              )}
            </section>

            {/* Recent decisions */}
            {decisions.length > 0 && (
              <section
                aria-labelledby="decisions-heading"
                className="rounded-card border border-primary-light/60 bg-white p-5 shadow-card"
              >
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <h2
                    id="decisions-heading"
                    className="text-base font-semibold text-ink"
                  >
                    Recent decisions
                  </h2>
                  <span className="text-xs text-ink/40">
                    last 48 hours only
                  </span>
                </div>
                <ul className="mt-2 divide-y divide-primary-light/40">
                  {decisions.map((c) => (
                    <DecisionRow key={c.id} capture={c} />
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>

      {/* Confirm: the standard transaction modal, prefilled from the
          capture. The user picks account/category (and can adjust
          amount/title). Save runs the confirm RPC via
          onSubmitOverride — the modal never inserts directly here. */}
      <AddTransactionModal
        open={!!confirming}
        onClose={() => setConfirming(null)}
        initial={confirming ? captureToPrefill(confirming, tngAccountId) : undefined}
        onSubmitOverride={handleCaptureSubmit}
      />

      <ConfirmDialog
        open={!!rejecting}
        title="Reject this capture?"
        message={`"${rejecting?.counterparty ?? 'This capture'}" will be marked rejected and won't be added to your transactions.`}
        confirmLabel="Reject"
        onClose={() => setRejecting(null)}
        onConfirm={handleReject}
        loading={deciding}
      />
    </MainLayout>
  )
}
