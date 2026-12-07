/**
 * Profile page — the user's own profile plus their posting history.
 * Renders from the profiles schema (id, full_name, avatar_url,
 * created_at) plus demo-derived stats. My Posts is live (Supabase via
 * socialService: getUserPosts / updatePost / deletePost) with search,
 * filter chips, sorting, pagination; other sections still read demo
 * data until their modules' backend phases.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  CalendarDays,
  Camera,
  Check,
  ChevronDown,
  Download,
  Eye,
  EyeOff,
  Heart,
  ImagePlus,
  Lock,
  MapPin,
  MessageCircle,
  Plus,
  Pencil,
  Search,
  Trash2,
  Tag,
  Wallet,
  X,
} from 'lucide-react'
import MainLayout from '../../components/layout/MainLayout'
import AddTransactionModal from '../../components/common/AddTransactionModal'
import { useFab } from '../../components/common/FabContext'

/** Current time as a datetime-local input value in the browser's
    timezone (toISOString alone would give UTC — hours off for +08:00). */
function nowLocalInput() {
  const d = new Date()
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset())
  return d.toISOString().slice(0, 16)
}
import Modal from '../../components/common/Modal'
import ConfirmDialog from '../../components/common/ConfirmDialog'
import Toast from '../../components/common/Toast'
import Pagination from '../../components/common/Pagination'
import Dropdown from '../../components/common/Dropdown'
import Button from '../../components/common/Button'
import { Avatar } from '../../components/common/Navbar'
import { useAuth } from '../../contexts/AuthContext'
import profile from '../../data/mock/profile.json'
import { getAccounts, updateAccount as updateAccountApi, addAccount as addAccountApi, deleteAccount as deleteAccountApi, computeBalances } from '../../services/accountService'
import {
  uploadAvatar,
  getAvatarUrl,
  deleteAvatar,
  updateProfileName,
  updatePreferences,
  getPreferences,
} from '../../services/profileService'
import {
  getTransactions,
  addTransaction as addTransactionApi,
  getCategories,
  addCategory as addCategoryApi,
  deleteCategory as deleteCategoryApi,
  renameCategory as renameCategoryApi,
} from '../../services/expenseService'

/** Looks up a global category id by name, scoped to the transaction type. */
async function findCategoryId(name, transactionType) {
  const cats = await getCategories()
  const match = cats.find(
    (c) => c.name === name && c.transaction_type === transactionType
  )
  if (!match) throw new Error(`Missing "${name}" category in the database.`)
  return match.id
}
import { mockTransactions as transactions } from '../../data/mock'
import {
  getUserPosts,
  getPostPhotoUrl,
  getRecentTransactionsForPost,
  updatePost as updatePostInDb,
  setPostPhotos,
  deletePost as deletePostInDb,
  uploadPostImage,
  deletePostImage,
} from '../../services/socialService'
import friendsData from '../../data/mock/friends.json'
import { formatCurrency } from '../../utils/formatCurrency'

const ME = profile[0]

const POSTS_PER_PAGE = 5
// Max photos per post (matches the Community composer cap)
const MAX_POST_PHOTOS = 10

const POST_FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'attached', label: 'With transaction' },
  { value: 'hidden', label: 'Hidden amounts' },
]

const SORTS = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'liked', label: 'Most liked' },
]

/** Account balance math shared with the Dashboard (opening ± deltas).
    `txs` is the user's real Supabase transactions; falls back to the
    mock store only while nothing is loaded. */
function currentBalance(account, balances) {
  return balances?.[account.id] ?? Number(account.opening_balance)
}

/** Edit form — the shared composer pattern with `initial` prefill. The
    currently attached transaction is pinned above the options so it
    stays visible even outside the recent 5. */
function EditPostModal({ open, onClose, initial, onRequestConfirm, transactions: myExpenses }) {
  const MY_EXPENSES = myExpenses ?? []

  const [content, setContent] = useState(initial?.content ?? '')
  const [attachedId, setAttachedId] = useState(initial?.transaction_id ?? '')
  const [hideAmount, setHideAmount] = useState(initial?.hide_amount ?? false)
  const [txQuery, setTxQuery] = useState('')

  // Photo editing: pending NEW photos [{file, previewUrl}] plus
  // removedPaths (existing gallery paths marked for removal on Save).
  const [pending, setPending] = useState([])
  const [removedPaths, setRemovedPaths] = useState([])
  const [photoError, setPhotoError] = useState(null)
  const galleryInputRef = useRef(null)
  const cameraInputRef = useRef(null)

  const modalStateRef = useRef({ pending: [], removedPaths: [] })
  useEffect(() => {
    modalStateRef.current = { pending, removedPaths }
  }, [pending, removedPaths])
  useEffect(() => {
    return () => {
      modalStateRef.current.pending.forEach((p) => URL.revokeObjectURL(p.previewUrl))
    }
  }, [])

  const existingPaths = (initial?.photos ?? []).map((p) => p.storage_path ?? p)
  const keptCount = existingPaths.length - removedPaths.length

  // Reset the pending changes when the modal closes (event-driven, not an
  // effect reacting to `open`, to avoid cascading renders).
  function handleModalClose() {
    modalStateRef.current.pending.forEach((p) => URL.revokeObjectURL(p.previewUrl))
    setPending([])
    setRemovedPaths([])
    setPhotoError(null)
    onClose?.()
  }

  function selectPhotos(fileList) {
    setPhotoError(null)
    const files = Array.from(fileList ?? [])
    if (files.length === 0) return
    const accepted = []
    let rejectedMessage = null
    for (const file of files) {
      if (!file.type || (!file.type.startsWith('image/') && !/\.(heic|heif)$/i.test(file.name))) {
        rejectedMessage = 'Please choose image files (JPG, PNG, GIF or WebP).'
        continue
      }
      if (file.size > 10 * 1024 * 1024) {
        rejectedMessage = 'Each photo must be 10 MB or smaller.'
        continue
      }
      if (keptCount + pending.length + accepted.length >= MAX_POST_PHOTOS) {
        rejectedMessage = `A post can have up to ${MAX_POST_PHOTOS} photos.`
        break
      }
      accepted.push({ file, previewUrl: URL.createObjectURL(file) })
    }
    if (accepted.length > 0) setPending((prev) => [...prev, ...accepted])
    if (rejectedMessage) setPhotoError(rejectedMessage)
    if (galleryInputRef.current) galleryInputRef.current.value = ''
    if (cameraInputRef.current) cameraInputRef.current.value = ''
  }

  function removePending(index) {
    setPending((prev) => {
      URL.revokeObjectURL(prev[index].previewUrl)
      return prev.filter((_, i) => i !== index)
    })
    if (galleryInputRef.current) galleryInputRef.current.value = ''
    if (cameraInputRef.current) cameraInputRef.current.value = ''
  }

  function toggleRemoveExisting(path) {
    setRemovedPaths((prev) =>
      prev.includes(path) ? prev.filter((p) => p !== path) : [...prev, path]
    )
  }

  const attachOptions = txQuery.trim()
    ? MY_EXPENSES.filter(
        (t) =>
          (t.title ?? t.description ?? '')
            .toLowerCase()
            .includes(txQuery.trim().toLowerCase()) ||
          (t.description ?? '').toLowerCase().includes(txQuery.trim().toLowerCase()) ||
          t.category_name.toLowerCase().includes(txQuery.trim().toLowerCase())
      )
    : MY_EXPENSES.slice(0, 5)

  const attachedInitial = MY_EXPENSES.find((t) => t.id === initial?.transaction_id)
  const attached = MY_EXPENSES.find((t) => t.id === attachedId)

  function submit(e) {
    e.preventDefault()
    if (!content.trim()) return
    // TC-PR-03: confirm before saving — the parent runs the update and
    // owns the loading/toast states; the modal stays open until success.
    // Photos: files → uploads appended to the gallery, removedPaths →
    // existing photos deleted; empty change leaves the gallery untouched.
    onRequestConfirm({
      content: content.trim(),
      transactionId: attached?.id ?? null,
      hideAmount: !!attached && hideAmount,
      amount: attached ? attached.amount : null,
      snapshot: attached
        ? {
            title: attached.title ?? attached.description ?? null,
            category: attached.category_name ?? null,
            merchant: attached.merchant ?? null,
            amount: attached.amount ?? null,
          }
        : null,
      photoFiles: pending.map((p) => p.file),
      removedPaths,
      photoAction:
        pending.length > 0 ? 'add' : removedPaths.length > 0 ? 'remove' : 'keep',
    })
  }

  const inputClass =
    'w-full rounded-xl border border-primary-light bg-white px-4 py-2.5 text-sm text-ink placeholder-ink/40 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20'

  return (
    <Modal open={open} onClose={handleModalClose} title="Edit Post" maxWidth="max-w-md">
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label htmlFor="edit-post-content" className="mb-1 block text-sm font-medium text-ink/80">
            What's on your mind?
          </label>
          <textarea
            id="edit-post-content"
            rows={4}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            className={`${inputClass} resize-none`}
          />
        </div>

        {/* Photos: current gallery with per-photo remove, pending new
            photos, and multi-select Gallery / camera add controls */}
        <div>
          <p id="edit-post-photo-label" className="mb-1 text-sm font-medium text-ink/80">
            Photos (up to {MAX_POST_PHOTOS})
          </p>
          {photoError && (
            <p role="alert" className="mb-2 rounded-xl bg-expense/10 px-3 py-2 text-xs text-expense">
              {photoError}
            </p>
          )}
          {existingPaths.length > 0 ? (
            <ul aria-label="Current post photos" className="grid grid-cols-3 gap-2">
              {existingPaths.map((path, i) => {
                const removed = removedPaths.includes(path)
                return (
                  <li
                    key={path}
                    className={`relative overflow-hidden rounded-xl border transition ${
                      removed ? 'border-expense/50 opacity-40' : 'border-primary-light'
                    }`}
                  >
                    <MyPostImage
                      pathOrUrl={path}
                      alt={`Current photo ${i + 1}`}
                      className="aspect-square w-full object-cover"
                    />
                    <button
                      type="button"
                      aria-label={removed ? `Keep photo ${i + 1}` : `Remove photo ${i + 1}`}
                      aria-pressed={removed}
                      onClick={() => toggleRemoveExisting(path)}
                      className={`absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full text-white backdrop-blur transition ${
                        removed ? 'bg-primary/80' : 'bg-ink/60 hover:bg-expense'
                      }`}
                    >
                      {removed ? <Check size={14} /> : <X size={14} />}
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="text-sm text-ink/50">No photos — add some below.</p>
          )}
          {removedPaths.length > 0 && (
            <p className="mt-2 text-xs text-expense">
              {removedPaths.length} photo{removedPaths.length === 1 ? '' : 's'} will be removed when you Save Changes.
            </p>
          )}
          {pending.length > 0 && (
            <ul aria-label="New photos to add" className="mt-2 grid grid-cols-3 gap-2">
              {pending.map((p, i) => (
                <li
                  key={p.previewUrl}
                  className="relative overflow-hidden rounded-xl border border-primary/40"
                >
                  <img
                    src={p.previewUrl}
                    alt={`New photo ${i + 1}`}
                    className="aspect-square w-full object-cover"
                  />
                  <button
                    type="button"
                    aria-label={`Remove new photo ${i + 1}`}
                    onClick={() => removePending(i)}
                    className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-ink/60 text-white backdrop-blur transition hover:bg-ink/80"
                  >
                    <X size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {keptCount + pending.length < MAX_POST_PHOTOS && (
            <div className="mt-2 flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                className="flex-1"
                onClick={() => galleryInputRef.current?.click()}
              >
                <ImagePlus size={16} />
                Add from Gallery
              </Button>
              <Button
                type="button"
                variant="secondary"
                className="flex-1"
                onClick={() => cameraInputRef.current?.click()}
              >
                <Camera size={16} />
                Take Photo
              </Button>
              <input
                ref={galleryInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                aria-label="Choose photo from gallery"
                onChange={(e) => selectPhotos(e.target.files)}
              />
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                aria-label="Take a photo"
                onChange={(e) => selectPhotos(e.target.files)}
              />
            </div>
          )}
        </div>

        <div>
          <p id="edit-post-transaction-label" className="mb-1 text-sm font-medium text-ink/80">
            Attach a transaction (optional)
          </p>
          <div
            role="group"
            aria-labelledby="edit-post-transaction-label"
            className="space-y-2 rounded-2xl border border-primary-light bg-primary-light/10 p-3"
          >
            <div className="relative">
              <Search
                size={16}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink/40"
              />
              <input
                type="search"
                value={txQuery}
                onChange={(e) => setTxQuery(e.target.value)}
                placeholder="Search all transactions..."
                aria-label="Search transactions to attach"
                className="w-full rounded-full border border-primary-light bg-white py-2 pl-9 pr-4 text-sm text-ink placeholder-ink/40 outline-none transition focus:border-primary"
              />
            </div>

            <ul aria-label="Transactions to attach" className="max-h-44 space-y-1 overflow-y-auto">
              {attachedInitial && attachedInitial.id !== attached?.id && (
                <li>
                  <button
                    type="button"
                    onClick={() => setAttachedId(attachedInitial.id)}
                    className="flex w-full items-center gap-2 rounded-xl border border-primary/30 bg-periwinkle/40 px-3 py-2 text-left text-sm transition hover:bg-periwinkle/60"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-ink">
                        {attachedInitial.description}
                      </span>
                      <span className="block truncate text-xs text-ink/50">
                        Currently attached · {attachedInitial.category_name}
                      </span>
                    </span>
                    <span className="font-semibold text-expense">
                      {formatCurrency(Number(attachedInitial.amount))}
                    </span>
                  </button>
                </li>
              )}
              {attachOptions.map((t) => {
                const selected = t.id === attachedId
                return (
                  <li key={t.id}>
                    <button
                      type="button"
                      aria-pressed={selected}
                      onClick={() => {
                        setAttachedId(selected ? '' : t.id)
                        setHideAmount(false)
                      }}
                      className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm transition ${
                        selected
                          ? 'bg-primary text-white'
                          : 'bg-white text-ink hover:bg-primary-light/30'
                      }`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">
                          {t.title ?? t.description ?? 'Expense'}
                        </span>
                        <span
                          className={`block truncate text-xs ${
                            selected ? 'text-white/70' : 'text-ink/50'
                          }`}
                        >
                          {t.description ? `${t.description} · ` : ''}
                          {t.category_name} · {t.account_name}
                        </span>
                      </span>
                      <span className={`font-semibold ${selected ? '' : 'text-expense'}`}>
                        {formatCurrency(Number(t.amount))}
                      </span>
                      {selected && <Check size={16} className="shrink-0" />}
                    </button>
                  </li>
                )
              })}
              {attachOptions.length === 0 && (
                <li className="px-3 py-4 text-center text-sm text-ink/50">
                  No transactions match your search.
                </li>
              )}
            </ul>
          </div>
        </div>

        {attached && (
          <label className="flex items-center gap-2 rounded-xl bg-primary-light/20 px-3 py-2 text-sm text-ink/80">
            <input
              type="checkbox"
              checked={hideAmount}
              onChange={(e) => setHideAmount(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            Hide the amount from friends
          </label>
        )}

        <div className="flex gap-2 pt-1">
          <Button type="button" variant="secondary" className="flex-1" onClick={handleModalClose}>
            Cancel
          </Button>
          <Button type="submit" className="flex-1" disabled={!content.trim()}>
            Save Changes
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/** One image in a My Posts row: accepts a post-images storage path
    (renders a signed URL) or a plain public URL, with graceful
    fallback if it can't be loaded. Mirrors Community's PostGalleryImage. */
function MyPostImage({ pathOrUrl, alt, className }) {
  const isPath = pathOrUrl.startsWith('post-images/')
  const [signedUrl, setSignedUrl] = useState(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!isPath) return
    let cancelled = false
    getPostPhotoUrl(pathOrUrl).then((url) => {
      if (!cancelled) {
        if (url) setSignedUrl(url)
        else setFailed(true)
      }
    })
    return () => {
      cancelled = true
    }
  }, [isPath, pathOrUrl])

  if (failed) {
    return (
      <div
        role="img"
        aria-label={`${alt} (preview unavailable)`}
        className={`flex items-center justify-center rounded-xl bg-primary-light/25 py-4 text-xs text-ink/50 ${className}`}
      >
        Photo unavailable
      </div>
    )
  }

  const src = isPath ? signedUrl : pathOrUrl
  if (!src) {
    return <div className={`animate-pulse rounded-xl bg-primary-light/30 ${className}`} />
  }
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      onError={() => setFailed(true)}
      className={`object-cover ${className}`}
    />
  )
}

/** Embedded transaction summary card — same design as the Community
    feed's. Shows a lock pill when the amount is hidden; the amount is
    only rendered when the post actually carries one (never RM 0.00). */
function MyPostTransactionCard({ post }) {
  return (
    <div className="mt-3 rounded-2xl border border-primary-light/60 bg-primary-light/15 px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <span className="text-xs font-medium text-ink/55">
          {post.transaction_category || 'Expense'}
        </span>
        {post.hide_amount ? (
          <span className="flex shrink-0 items-center gap-1 rounded-full bg-ink/5 px-2 py-0.5 text-[11px] font-medium text-ink/50">
            <Lock size={12} />
            Hidden
          </span>
        ) : (
          post.amount != null && (
            <span className="shrink-0 text-base font-bold text-ink">
              {formatCurrency(Number(post.amount))}
            </span>
          )
        )}
      </div>
      <p className="mt-1 text-sm font-semibold text-ink">
        {post.transaction_title || 'Shared transaction'}
      </p>
      {post.transaction_merchant && (
        <p className="mt-1.5 flex items-center gap-1 text-xs text-ink/55">
          <MapPin size={12} className="shrink-0" />
          {post.transaction_merchant}
        </p>
      )}
    </div>
  )
}

/** "My Posts" row styled like the Community feed's cards. Collapsed it
    shows a caption, thumbnail and clean meta footer; expanding reveals
    the full photo gallery, the embedded transaction card and a link to
    the feed. */
function MyPostRow({ post, onEdit, onDelete }) {
  const [expanded, setExpanded] = useState(false)
  const date = new Date(post.created_at).toLocaleDateString('en-MY', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
  const galleryPaths = (post.photos ?? []).map((p) => p.storage_path ?? p)
  const paths = galleryPaths.length > 0 ? galleryPaths : post.image_url ? [post.image_url] : []
  const thumb = paths[0]
  const extraPhotos = Math.max(0, paths.length - 1)
  const hasTransaction = !!post.transaction_id

  return (
    <li className="px-4 py-4 transition hover:bg-primary-light/15">
      <div className="flex items-start gap-3">
        {/* Compact thumbnail with a +N badge when more photos exist */}
        {thumb && (
          <div className="relative shrink-0">
            <MyPostImage
              pathOrUrl={thumb}
              alt={`Photo from post from ${date}`}
              className="h-12 w-12 rounded-xl"
            />
            {extraPhotos > 0 && (
              <span
                aria-hidden="true"
                className="absolute -bottom-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-white shadow-card"
              >
                +{extraPhotos}
              </span>
            )}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            aria-label={`Toggle post from ${date}`}
            className="block w-full text-left"
          >
            <p
              className={`text-sm leading-relaxed text-ink ${
                expanded ? '' : 'line-clamp-2'
              }`}
            >
              {post.content}
            </p>
          </button>
          {/* Status pill: only when a transaction is attached */}
          {hasTransaction && (
            <div className="mt-1.5">
              {post.hide_amount ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-ink/5 px-2 py-0.5 text-[11px] font-medium text-ink/50">
                  <Lock size={11} />
                  Amount hidden
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-light/25 px-2 py-0.5 text-[11px] font-medium text-ink/60">
                  {post.transaction_category || 'Expense'}
                  {post.amount != null && (
                    <>
                      <span aria-hidden="true" className="text-ink/30">·</span>
                      <span className="font-semibold text-ink">
                        {formatCurrency(Number(post.amount))}
                      </span>
                    </>
                  )}
                </span>
              )}
            </div>
          )}
          {/* Meta footer: date · likes · comments, plus the expand chevron */}
          <div className="mt-2 flex items-center gap-3 text-xs text-ink/50">
            <span>{date}</span>
            <span className="flex items-center gap-1">
              <Heart size={11} className="text-ink/40" /> {post.like_count}
            </span>
            <span className="flex items-center gap-1">
              <MessageCircle size={11} className="text-ink/40" /> {post.comment_count}
            </span>
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              aria-label={`${expanded ? 'Collapse' : 'Expand'} post from ${date}`}
              className="ml-auto flex h-6 w-6 items-center justify-center rounded-full text-ink/40 transition hover:bg-primary-light/40 hover:text-ink"
            >
              <ChevronDown
                size={14}
                className={`transition-transform ${expanded ? 'rotate-180' : ''}`}
              />
            </button>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            aria-label="Edit post"
            onClick={onEdit}
            className="flex h-8 w-8 items-center justify-center rounded-full text-ink/40 transition hover:bg-primary-light/30 hover:text-primary"
          >
            <Pencil size={15} />
          </button>
          <button
            type="button"
            aria-label="Delete post"
            onClick={onDelete}
            className="flex h-8 w-8 items-center justify-center rounded-full text-ink/40 transition hover:bg-expense/10 hover:text-expense"
          >
            <Trash2 size={15} />
          </button>
        </div>
      </div>

      {/* Expanded: full gallery + transaction card + feed link */}
      {expanded && (
        <div className="mt-3 ml-0 m:ml-15">
          {paths.length > 1 ? (
            <div className="grid grid-cols-2 gap-2" aria-label={`Photos from post from ${date}`}>
              {paths.map((pathOrUrl, i) => (
                <MyPostImage
                  key={pathOrUrl}
                  pathOrUrl={pathOrUrl}
                  alt={`Photo ${i + 1} of ${paths.length} from post from ${date}`}
                  className="h-40 w-full"
                />
              ))}
            </div>
          ) : paths.length === 1 ? (
            <MyPostImage
              pathOrUrl={paths[0]}
              alt={`Photo from post from ${date}`}
              className="max-h-64 w-full rounded-xl"
            />
          ) : null}

          {hasTransaction && <MyPostTransactionCard post={post} />}

          <div className="mt-3 flex items-center justify-end border-t border-primary-light/40 pt-2">
            <Link
              to={`/community?post=${post.id}`}
              className="flex items-center gap-1 text-xs font-semibold text-primary transition hover:text-primary/80"
            >
              Open in Community
              <ArrowRight size={12} />
            </Link>
          </div>
        </div>
      )}
    </li>
  )
}

/** Read-only public profile card — wired to post authors and group
    members in the Phase 9 polish pass. */
export function PublicProfileCard({ name, memberSince }) {
  return (
    <section
      aria-label={`Profile of ${name}`}
      className="rounded-card border border-primary-light/60 bg-white p-5 shadow-card"
    >
      <div className="flex items-center gap-4">
        <Avatar name={name} size="lg" colorIndex={name.length % 4} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-semibold text-ink">{name}</h2>
          <p className="flex items-center gap-1 text-xs text-ink/50">
            <CalendarDays size={12} />
            Member since {memberSince}
          </p>
        </div>
        <Button size="sm" variant="secondary">
          <Plus size={14} />
          Add Friend
        </Button>
      </div>
    </section>
  )
}

/** Add Account modal — new wallet with name, type and opening balance. */
const ACCOUNT_TYPES = [
  { value: 'cash', label: 'Cash' },
  { value: 'ewallet', label: 'E-Wallet' },
  { value: 'bank', label: 'Bank' },
]

function AddAccountModal({ open, onClose, onSaved }) {
  const [name, setName] = useState('')
  const [type, setType] = useState('cash')
  const [opening, setOpening] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setError('')
    const value = Number(opening || 0)
    if (!name.trim()) {
      setError('Please enter the account name.')
      return
    }
    if (Number.isNaN(value) || value < 0) {
      setError('Opening balance must be zero or a positive number.')
      return
    }
    setSaving(true)
    try {
      await addAccountApi({
        name: name.trim(),
        account_type: type,
        opening_balance: value.toFixed(2),
      })
      onClose()
      onSaved?.()
    } catch (err) {
      setError(err.message ?? 'Could not create the account.')
    } finally {
      setSaving(false)
    }
  }

  const inputClass =
    'w-full rounded-xl border border-primary-light bg-white px-4 py-2.5 text-sm text-ink outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20'

  return (
    <Modal open={open} onClose={onClose} title="Add Account" maxWidth="max-w-sm">
      <form onSubmit={submit} className="space-y-4">
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-expense/30 bg-expense/10 px-3 py-2 text-sm text-expense"
          >
            {error}
          </div>
        )}
        <div>
          <label htmlFor="new-acct-name" className="mb-1 block text-sm font-medium text-ink/80">
            Account name
          </label>
          <input
            id="new-acct-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Touch 'n Go eWallet"
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="new-acct-type" className="mb-1 block text-sm font-medium text-ink/80">
            Type
          </label>
          <select
            id="new-acct-type"
            value={type}
            onChange={(e) => setType(e.target.value)}
            className={inputClass}
          >
            {ACCOUNT_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="new-acct-opening" className="mb-1 block text-sm font-medium text-ink/80">
            Opening balance (RM)
          </label>
          <input
            id="new-acct-opening"
            type="number"
            min="0"
            step="0.01"
            value={opening}
            onChange={(e) => setOpening(e.target.value)}
            placeholder="0.00"
            className={inputClass}
          />
          <p className="mt-1 text-xs text-ink/50">
            The money you already have in this wallet right now. Your balance
            = this + income − expenses.
          </p>
        </div>
        <div className="flex gap-2 pt-1">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" className="flex-1" disabled={saving}>
            {saving ? 'Creating…' : 'Create Account'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/** Edit Account modal — sets the account's opening balance (and name).
    Balances everywhere derive from opening_balance, so this is the
    honest way to seed a wallet (never fake income, which would distort
    analytics). */
function EditAccountModal({ open, onClose, account, currentBalance, onSave }) {
  const [name, setName] = useState(account?.name ?? '')
  // Round to 2 decimals — balance math accumulates binary float noise
  // (e.g. -2.6500000000000057) that must never show in a money input.
  const [targetBalance, setTargetBalance] = useState(
    currentBalance != null
      ? (Math.round(currentBalance * 100) / 100).toFixed(2)
      : ''
  )
  const [error, setError] = useState('')

  // The user enters what the wallet actually holds NOW. Any difference
  // from the tracked balance is recorded as a real adjustment transaction
  // (income if money was added, expense if removed) so the change is
  // visible in Expenses history and analytics — not silently swallowed
  // by an opening-balance edit.
  const adjustment =
    Math.round((Number(targetBalance) - (currentBalance ?? 0)) * 100) / 100

  function submit(e) {
    e.preventDefault()
    setError('')
    const target = Number(targetBalance)
    if (!name.trim()) {
      setError('Please enter the account name.')
      return
    }
    if (Number.isNaN(target) || target < 0) {
      setError('Current balance must be zero or a positive number.')
      return
    }
    onSave({ name: name.trim(), adjustment })
    onClose()
  }

  const inputClass =
    'w-full rounded-xl border border-primary-light bg-white px-4 py-2.5 text-sm text-ink outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20'

  const fmt = (v) => formatCurrency(Number(v ?? 0))
  const diff = Math.round(
    (Number(targetBalance) - (currentBalance ?? 0)) * 100
  ) / 100

  return (
    <Modal open={open} onClose={onClose} title="Edit Account" maxWidth="max-w-sm">
      <form onSubmit={submit} className="space-y-4">
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-expense/30 bg-expense/10 px-3 py-2 text-sm text-expense"
          >
            {error}
          </div>
        )}
        <div>
          <label htmlFor="acct-name" className="mb-1 block text-sm font-medium text-ink/80">
            Account name
          </label>
          <input
            id="acct-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="acct-current" className="mb-1 block text-sm font-medium text-ink/80">
            Current balance (RM)
          </label>
          <input
            id="acct-current"
            type="number"
            min="0"
            step="0.01"
            value={targetBalance}
            onChange={(e) => setTargetBalance(e.target.value)}
            className={inputClass}
          />
          <p className="mt-1 text-xs text-ink/50">
            Duit Mana? thinks this account holds{' '}
            <span className="font-semibold">{fmt(currentBalance)}</span>. Enter
            what it <span className="font-semibold">actually</span> holds —
            useful when you forgot to record a transaction.{' '}
            {Number.isFinite(diff) && diff !== 0 && (
              <span className={diff > 0 ? 'text-income' : 'text-expense'}>
                We'll record a {diff > 0 ? 'RM ' + fmt(Math.abs(diff)).slice(2) + ' income' : 'RM ' + fmt(Math.abs(diff)).slice(2) + ' expense'} adjustment to fix this.
              </span>
            )}
          </p>
        </div>
        <div className="flex gap-2 pt-1">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" className="flex-1">
            Save
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/** Manage Categories — lists the user's custom categories with inline
    rename/delete; adding happens here too. Global defaults are shown
    read-only for reference. Custom categories with transactions attached
    can still be deleted: those transactions keep the category_id (it
    simply no longer joins to a name, rendering as "Uncategorised"). */
function ManageCategoriesSection({ categories, onReload }) {
  const [newName, setNewName] = useState('')
  const [newType, setNewType] = useState('expense')
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState(null)
  const [renamingId, setRenamingId] = useState(null)
  const [renameValue, setRenameValue] = useState('')

  const custom = categories.filter((c) => c.user_id)
  const globals = categories.filter((c) => !c.user_id)

  async function submit(e) {
    e.preventDefault()
    setError('')
    if (!newName.trim()) {
      setError('Please enter a category name.')
      return
    }
    try {
      await addCategoryApi({ name: newName, transaction_type: newType })
      setNewName('')
      onReload()
    } catch (err) {
      setError(
        err.message?.includes('duplicate')
          ? 'You already have a custom category with that name.'
          : err.message ?? 'Could not create the category.'
      )
    }
  }

  async function handleRename(id) {
    setError('')
    if (!renameValue.trim()) {
      setRenamingId(null)
      return
    }
    setBusyId(id)
    try {
      await renameCategoryApi(id, renameValue)
      setRenamingId(null)
      onReload()
    } catch (err) {
      setError(err.message ?? 'Could not rename the category.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleDelete(id) {
    setError('')
    setBusyId(id)
    try {
      await deleteCategoryApi(id)
      onReload()
    } catch (err) {
      setError(err.message ?? 'Could not delete the category.')
    } finally {
      setBusyId(null)
    }
  }

  const inputClass =
    'w-full rounded-xl border border-primary-light bg-white px-4 py-2.5 text-sm text-ink placeholder-ink/40 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20'

  function renderRow(c) {
    const isRenaming = renamingId === c.id
    return (
      <li key={c.id} className="flex items-center gap-2 px-4 py-2.5">
        {isRenaming ? (
          <>
            <input
              type="text"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleRename(c.id)
                if (e.key === 'Escape') setRenamingId(null)
              }}
              aria-label={`Rename category ${c.name}`}
              autoFocus
              className={`${inputClass} min-w-0 flex-1 py-1.5! text-xs`}
            />
            <button
              type="button"
              disabled={busyId === c.id}
              onClick={() => handleRename(c.id)}
              aria-label={`Save rename for ${c.name}`}
              className="shrink-0 rounded-full bg-primary px-3 py-1 text-xs font-semibold text-white disabled:opacity-50"
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => setRenamingId(null)}
              className="shrink-0 text-xs text-ink/50 hover:text-ink"
            >
              Cancel
            </button>
          </>
        ) : (
          <>
            <span className="min-w-0 flex-1 truncate text-sm text-ink">
              {c.name}
              {c.user_id && (
                <span className="ml-2 rounded-full bg-primary-light/40 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-ink/50">
                  custom
                </span>
              )}
            </span>
            <span className="shrink-0 rounded-full bg-primary-light/25 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-ink/50">
              {c.transaction_type}
            </span>
            {c.user_id && (
              <>
                <button
                  type="button"
                  aria-label={`Rename category ${c.name}`}
                  onClick={() => {
                    setRenamingId(c.id)
                    setRenameValue(c.name)
                  }}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-ink/40 transition hover:bg-primary-light/30 hover:text-primary"
                >
                  <Pencil size={13} />
                </button>
                <button
                  type="button"
                  aria-label={`Delete category ${c.name}`}
                  disabled={busyId === c.id}
                  onClick={() => handleDelete(c.id)}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-ink/40 transition hover:bg-expense/10 hover:text-expense disabled:opacity-40"
                >
                  <Trash2 size={13} />
                </button>
              </>
            )}
          </>
        )}
      </li>
    )
  }

  return (
    <section
      aria-labelledby="categories-heading"
      className="overflow-hidden rounded-card border border-primary-light/60 bg-white shadow-card"
    >
      <div className="flex items-center gap-2 border-b border-primary-light/50 bg-primary-light/20 px-4 py-2">
        <Tag size={14} className="text-ink/60" />
        <h2
          id="categories-heading"
          className="text-xs font-semibold uppercase tracking-wide text-ink/60"
        >
          My Categories
        </h2>
      </div>

      {error && (
        <div
          role="alert"
          className="mx-4 mt-3 rounded-xl border border-expense/30 bg-expense/10 px-3 py-2 text-xs text-expense"
        >
          {error}
        </div>
      )}

      <ul className="divide-y divide-primary-light/40">
        {custom.map(renderRow)}
        {custom.length === 0 && (
          <li className="px-4 py-3 text-center text-xs text-ink/50">
            No custom categories yet — add one below.
          </li>
        )}
      </ul>

      <form
        onSubmit={submit}
        className="flex flex-wrap items-center gap-2 border-t border-primary-light/50 px-4 py-3 sm:flex-nowrap"
      >
        <input
          type="text"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          aria-label="New category name"
          placeholder="New category name"
          className={`${inputClass} min-w-0 flex-1 py-1.5! text-xs`}
        />
        <select
          value={newType}
          onChange={(e) => setNewType(e.target.value)}
          aria-label="New category type"
          className="shrink-0 rounded-lg border border-primary-light bg-white px-2 py-1.5 text-xs text-ink outline-none focus:border-primary"
        >
          <option value="expense">Expense</option>
          <option value="income">Income</option>
        </select>
        <button
          type="submit"
          disabled={!newName.trim()}
          aria-label="Add category"
          className="shrink-0 rounded-full bg-primary px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-primary/90 disabled:opacity-50"
        >
          <Plus size={14} />
        </button>
      </form>

      {globals.length > 0 && (
        <details className="border-t border-primary-light/50 px-4 py-2">
          <summary className="cursor-pointer text-xs text-ink/50">
            Default categories ({globals.length}) — read-only
          </summary>
          <ul className="mt-1 space-y-0.5 pb-1">
            {globals.map((g) => (
              <li key={g.id} className="flex items-center justify-between text-xs text-ink/50">
                <span>{g.name}</span>
                <span className="uppercase">{g.transaction_type}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}

const PREFERENCE_PERIODS = [
  { value: 'all', label: 'All Time' },
  { value: 'this-month', label: 'This Month' },
  { value: 'last-month', label: 'Last Month' },
]

/** Inline auto-save status line under the preferences card. */
function SaveStatus({ status }) {
  if (!status) return null
  if (status.error) {
    return (
      <p role="alert" className="mt-3 text-xs font-medium text-expense">
        {status.error}
      </p>
    )
  }
  return (
    <p aria-live="polite" className="mt-3 flex items-center gap-1 text-xs font-medium text-income">
      <Check size={13} />
      {status.message}
    </p>
  )
}

function PrefToggle({ id, label, hint, checked, onChange, disabled }) {
  return (
    <label
      htmlFor={id}
      className="flex items-center justify-between gap-3 rounded-2xl bg-primary-light/20 px-4 py-3"
    >
      <span className="text-sm text-ink">
        {label}
        {hint && <span className="block text-xs text-ink/50">{hint}</span>}
      </span>
      <input
        id={id}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="h-5 w-5 accent-primary"
      />
    </label>
  )
}

/** Preferences — persisted to profiles.preferences (migration 030) with
    auto-save on every change, plus a CSV export of all transactions. */
function PreferencesSection({ accounts, onPreferencesSaved }) {
  const { user, profile, refreshProfile } = useAuth()
  const prefs = getPreferences(profile)
  const [status, setStatus] = useState(null)
  const [savingKey, setSavingKey] = useState(null)
  const [exporting, setExporting] = useState(false)

  async function save(patch, key) {
    if (!user) return
    setSavingKey(key)
    setStatus(null)
    try {
      await updatePreferences(user.id, patch)
      await refreshProfile()
      onPreferencesSaved?.()
      setStatus({ message: 'Preferences saved' })
    } catch (err) {
      setStatus({ error: err.message ?? 'Could not save your preferences.' })
    } finally {
      setSavingKey(null)
    }
  }

  // Monthly budget: auto-save on blur with validation (empty = disabled).
  const [budgetDraft, setBudgetDraft] = useState(null)
  const budgetValue =
    budgetDraft !== null ? budgetDraft : prefs.monthly_budget != null ? String(prefs.monthly_budget) : ''

  function saveBudget(raw) {
    setBudgetDraft(null)
    const trimmed = raw.trim()
    if (trimmed === '') {
      if (prefs.monthly_budget == null) return
      save({ monthly_budget: null }, 'monthly_budget')
      return
    }
    const value = Number(trimmed)
    if (Number.isNaN(value) || value <= 0) {
      setStatus({ error: 'Monthly budget must be a positive number, or empty to disable.' })
      return
    }
    if (value === Number(prefs.monthly_budget)) return
    save({ monthly_budget: value }, 'monthly_budget')
  }

  /** Builds and downloads a CSV of every transaction (date, type, title,
      category, account, to_account, merchant, amount, description). */
  async function exportCsv() {
    setExporting(true)
    setStatus(null)
    try {
      const { getTransactions } = await import('../../services/expenseService')
      const rows = await getTransactions()
      const header = [
        'date', 'type', 'title', 'category', 'account', 'to_account', 'merchant', 'amount', 'description',
      ]
      const cell = (v) => {
        const s = String(v ?? '')
        // Quote cells containing separators/newlines/quotes; double inner quotes
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
      }
      const lines = [header.join(',')]
      for (const t of rows) {
        lines.push(
          [
            new Date(t.transaction_date).toISOString(),
            t.transaction_type,
            t.title ?? t.description ?? '',
            t.categories?.name ?? '',
            t.account?.name ?? '',
            t.to_account?.name ?? '',
            t.merchant ?? '',
            Number(t.amount).toFixed(2),
            t.description ?? '',
          ].map(cell).join(',')
        )
      }
      // UTF-8 BOM so Excel reads non-ASCII text (Chinese, etc.) correctly
      const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'duit-mana-transactions.csv'
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
      setStatus({ message: `Exported ${rows.length} transaction${rows.length === 1 ? '' : 's'}` })
    } catch (err) {
      setStatus({ error: err.message ?? 'Could not export your transactions.' })
    } finally {
      setExporting(false)
    }
  }

  const inputClass =
    'rounded-xl border border-primary-light bg-white px-3 py-2 text-sm text-ink outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20'

  return (
    <section
      aria-labelledby="prefs-heading"
      className="rounded-card border border-primary-light/60 bg-white p-5 shadow-card"
    >
      <h2 id="prefs-heading" className="text-base font-semibold text-ink">
        Preferences
      </h2>
      <p className="mt-1 text-xs text-ink/50">
        Changes save automatically.
      </p>
      <div className="mt-4 space-y-3">
        {/* Default Account */}
        <div className="flex flex-col items-stretch gap-3 rounded-2xl bg-primary-light/20 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-sm text-ink">
            Default Account
            <span className="block text-xs text-ink/50">
              Pre-selected when adding a transaction
            </span>
          </span>
          <select
            id="pref-default-account"
            aria-label="Default Account"
            value={prefs.default_account_id ?? ''}
            disabled={savingKey === 'default_account_id' || accounts.length === 0}
            onChange={(e) =>
              save({ default_account_id: e.target.value || null }, 'default_account_id')
            }
            className={`${inputClass} sm:max-w-[55%]`}
          >
            <option value="">None / Ask every time</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>

        {/* Monthly Budget Target */}
        <div className="flex flex-col items-stretch gap-3 rounded-2xl bg-primary-light/20 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-sm text-ink">
            Monthly Budget Target (RM)
            <span className="block text-xs text-ink/50">
              Optional — shows a progress bar on the Dashboard
            </span>
          </span>
          <input
            id="pref-monthly-budget"
            aria-label="Monthly Budget Target (RM)"
            type="number"
            min="0"
            step="1"
            placeholder="Disabled"
            value={budgetValue}
            disabled={savingKey === 'monthly_budget'}
            onChange={(e) => setBudgetDraft(e.target.value)}
            onBlur={(e) => saveBudget(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                e.currentTarget.blur()
              }
            }}
            className={`${inputClass} w-full sm:w-32`}
          />
        </div>

        {/* Default Expenses Period */}
        <div className="flex flex-col items-stretch gap-3 rounded-2xl bg-primary-light/20 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-sm text-ink">
            Default Expenses Period
            <span className="block text-xs text-ink/50">
              Opening filter on the Expenses page
            </span>
          </span>
          <select
            id="pref-default-period"
            aria-label="Default Expenses Period"
            value={prefs.default_expenses_period}
            disabled={savingKey === 'default_expenses_period'}
            onChange={(e) =>
              save({ default_expenses_period: e.target.value }, 'default_expenses_period')
            }
            className={inputClass}
          >
            {PREFERENCE_PERIODS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </div>

        <PrefToggle
          id="pref-discreet"
          label="Discreet Mode / Hide Balances"
          hint="Masks RM balances on the Dashboard and Profile"
          checked={prefs.discreet_mode}
          disabled={savingKey === 'discreet_mode'}
          onChange={(v) => save({ discreet_mode: v }, 'discreet_mode')}
        />

        <PrefToggle
          id="pref-private-amounts"
          label="Private Amounts by Default"
          hint={'Pre-ticks "Hide the amount from friends" when sharing a transaction'}
          checked={prefs.private_amounts_by_default}
          disabled={savingKey === 'private_amounts_by_default'}
          onChange={(v) => save({ private_amounts_by_default: v }, 'private_amounts_by_default')}
        />

        <PrefToggle
          id="pref-notify-social"
          label="Social notifications"
          hint="Likes, comments and friend activity"
          checked={prefs.notify_social}
          disabled={savingKey === 'notify_social'}
          onChange={(v) => save({ notify_social: v }, 'notify_social')}
        />

        <PrefToggle
          id="pref-notify-budget"
          label="Budget alerts"
          hint="Warns you when spending reaches 80% of your monthly budget"
          checked={prefs.notify_budget}
          disabled={savingKey === 'notify_budget'}
          onChange={(v) => save({ notify_budget: v }, 'notify_budget')}
        />

        {/* CSV export */}
        <div className="flex flex-col items-stretch gap-3 rounded-2xl border border-primary-light/60 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-sm text-ink">
            Export Transactions (CSV)
            <span className="block text-xs text-ink/50">
              Download all transactions as a spreadsheet file
            </span>
          </span>
          <Button variant="secondary" size="sm" className="shrink-0" onClick={exportCsv} disabled={exporting}>
            <Download size={14} />
            {exporting ? 'Exporting…' : 'Export CSV'}
          </Button>
        </div>
      </div>
      <SaveStatus status={status} />
    </section>
  )
}

export default function Profile() {
  const {
    user,
    profile: userProfile,
    loading: authLoading,
    refreshProfile,
  } = useAuth()
  // Mobile FAB: same Add Transaction modal as Dashboard/Expenses.
  const fab = useFab()
  const [fabOpen, setFabOpen] = useState(false)
  const [posts, setPosts] = useState(null) // null = loading, [] = empty
  const [editOpen, setEditOpen] = useState(false)
  const [name, setName] = useState('')
  const [nameError, setNameError] = useState('')
  // Local name override set by the (demo) edit form; the header falls
  // back to the live profile name, then the demo profile.
  const [localName, setLocalName] = useState(null)
  const displayName = localName ?? userProfile?.full_name ?? ME.full_name
  const [editingPost, setEditingPost] = useState(null)
  const [deletingPost, setDeletingPost] = useState(null)
  const [postError, setPostError] = useState(null)
  // TC-PR-03/04: edit confirm payload, in-flight state, top toast.
  const [editDraft, setEditDraft] = useState(null)
  const [savingPost, setSavingPost] = useState(false)
  const [deletingBusy, setDeletingBusy] = useState(false)
  const [toast, setToast] = useState(null)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all')
  const [sort, setSort] = useState('newest')
  const [page, setPage] = useState(1)
  const [editingAccount, setEditingAccount] = useState(null)
  const [addingAccount, setAddingAccount] = useState(false)
  const [deletingAccount, setDeletingAccount] = useState(null)
  const [accounts, setAccounts] = useState([])
  const [balances, setBalances] = useState({})
  const [categories, setCategories] = useState([])

  // Avatar: signed URL of the stored photo (null = initials fallback)
  const [avatarUrl, setAvatarUrl] = useState(null)
  const [avatarBusy, setAvatarBusy] = useState(false)
  const [avatarError, setAvatarError] = useState(null)
  const [editAvatarFile, setEditAvatarFile] = useState(null)
  const [avatarPreview, setAvatarPreview] = useState(null)
  const editAvatarInputRef = useRef(null)
  const [savingProfile, setSavingProfile] = useState(false)
  const avatarInputRef = useRef(null)

  // Resolve the signed URL whenever the stored avatar_url changes
  const storedAvatarPath = userProfile?.avatar_url ?? null
  useEffect(() => {
    if (!storedAvatarPath) {
      Promise.resolve().then(() => setAvatarUrl(null))
      return
    }
    let cancelled = false
    getAvatarUrl(storedAvatarPath).then((url) => {
      if (!cancelled && url) setAvatarUrl(url)
    })
    return () => {
      cancelled = true
    }
  }, [storedAvatarPath])

  async function handleAvatarChange(e) {
    const file = e.target.files?.[0]
    if (!file) return
    setAvatarBusy(true)
    setAvatarError(null)
    try {
      await uploadAvatar(file, user.id, storedAvatarPath)
      await refreshProfile()
      setToast({ message: 'Profile photo updated', tone: 'success' })
    } catch (err) {
      setAvatarError(err.message ?? 'Could not update the photo.')
    } finally {
      setAvatarBusy(false)
      e.target.value = ''
    }
  }

  // Custom-category management data
  async function reloadCategories() {
    setCategories(await getCategories())
  }

  useEffect(() => {
    let cancelled = false
    getCategories()
      .then((rows) => {
        if (!cancelled) setCategories(rows)
      })
      .catch(() => {
        if (!cancelled) setCategories([])
      })
    return () => {
      cancelled = true
    }
  }, [])

  // My module's data: accounts + balances from Supabase
  async function reloadAccounts() {
    const [acctRows, txRows] = await Promise.all([
      getAccounts(),
      getTransactions(),
    ])
    setAccounts(acctRows)
    setBalances(computeBalances(acctRows, txRows))
  }

  useEffect(() => {
    let cancelled = false
    Promise.all([getAccounts(), getTransactions()])
      .then(([acctRows, txRows]) => {
        if (cancelled) return
        setAccounts(acctRows)
        setBalances(computeBalances(acctRows, txRows))
      })
      .catch(() => {
        if (!cancelled) setAccounts([])
      })
    return () => {
      cancelled = true
    }
  }, [])

  // Live My Posts (Step 5): only the logged-in user's own posts.
  // Also loads the user's real expenses for the edit modal's picker.
  const [myExpenses, setMyExpenses] = useState([])
  useEffect(() => {
    if (authLoading || !user) return
    let cancelled = false
    getUserPosts(user.id).then(({ data, error }) => {
      if (cancelled) return
      if (error) setPostError(error)
      else setPosts(data)
    })
    getRecentTransactionsForPost(user.id).then(({ data, error }) => {
      if (cancelled || error) return
      setMyExpenses(data)
    })
    return () => {
      cancelled = true
    }
  }, [authLoading, user])

  // Register the Add Transaction modal as this page's mobile FAB action;
  // a successful save refreshes the account balances on the page.
  useEffect(() => {
    fab?.setAction({
      label: 'Add Transaction',
      content: (
        <AddTransactionModal
          onClose={() => setFabOpen(false)}
          onSaved={reloadAccounts}
        />
      ),
    })
    return () => fab?.setAction(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- register once
  }, [])

  // Use the real profile's name when available.
  const effectiveProfile = userProfile ?? ME

  const memberSince = new Date(effectiveProfile.created_at).toLocaleDateString('en-MY', {
    month: 'long',
    year: 'numeric',
  })

  // Stats (5 tiles — includes the user's post count)
  const totalBalance = accounts.reduce(
    (total, a) => total + currentBalance(a, balances),
    0
  )
  // Discreet Mode: mask RM balances (Dashboard + Profile) with a quick
  // reveal toggle that resets whenever the preference flips back off.
  // Reset happens during render (state-during-render pattern) so the
  // reveal never survives a discreet_mode change.
  const discreet = !!getPreferences(userProfile).discreet_mode
  const [revealed, setRevealed] = useState(false)
  const [prevDiscreet, setPrevDiscreet] = useState(discreet)
  if (discreet !== prevDiscreet) {
    setPrevDiscreet(discreet)
    if (!discreet) setRevealed(false)
  }
  const showMoney = !discreet || revealed
  const money = (v) => (showMoney ? formatCurrency(v) : 'RM ••••')
  const myPostList = posts ?? []
  const stats = [
    { label: 'Total Balance', value: money(totalBalance) },
    { label: 'Transactions', value: String(transactions.length) },
    {
      label: 'Friends',
      value: String(friendsData.filter((f) => f.status === 'accepted').length),
    },
    {
      label: 'Posts',
      value: String(myPostList.length),
    },
  ]

  // My posts: search → filter → sort
  const mine = useMemo(() => {
    const query = search.trim().toLowerCase()
    return myPostList
      .filter((p) => !query || p.content.toLowerCase().includes(query))
      .filter((p) =>
        filter === 'all'
          ? true
          : filter === 'attached'
            ? !!p.transaction_id
            : !!p.transaction_id && p.hide_amount
      )
      .sort((a, b) => {
        if (sort === 'liked') return b.like_count - a.like_count
        const diff = new Date(b.created_at) - new Date(a.created_at)
        return sort === 'oldest' ? -diff : diff
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [posts, search, filter, sort])

  // Clamp during render so deletions never strand the user past the end
  const pageShown = Math.min(page, Math.max(1, Math.ceil(mine.length / POSTS_PER_PAGE)))
  const visible = mine.slice((pageShown - 1) * POSTS_PER_PAGE, pageShown * POSTS_PER_PAGE)

  async function saveProfileName(e) {
    e.preventDefault()
    if (!name.trim()) {
      setNameError('Please enter your name.')
      return
    }
    setSavingProfile(true)
    setNameError('')
    try {
      // Persist the name
      await updateProfileName(user.id, name.trim())
      setLocalName(name.trim())

      // Persist the avatar (upload new / delete removed)
      if (editAvatarFile) {
        const path = await uploadAvatar(
          editAvatarFile,
          user.id,
          storedAvatarPath
        )
        await refreshProfile()
        const url = await getAvatarUrl(path)
        setAvatarUrl(url)
        setEditAvatarFile(null)
        setAvatarPreview(null)
      } else if (avatarPreview === null && !avatarUrl && storedAvatarPath) {
        await deleteAvatar(user.id, storedAvatarPath)
        await refreshProfile()
        setAvatarUrl(null)
      }

      setEditOpen(false)
    } catch (err) {
      setNameError(err.message ?? 'Could not save your profile.')
    } finally {
      setSavingProfile(false)
    }
  }

  // Opening the edit form seeds it with the CURRENT displayed name —
  // event-driven instead of an effect syncing to profile changes.
  function openEditProfile() {
    setName(displayName)
    setNameError('')
    setEditOpen(true)
  }

  // TC-PR-03: update in Supabase AND refresh the list before the
  // loading spinner ends, so the edited post renders as loading finishes.
  // The draft may carry photo changes: new uploads appended to the
  // gallery and/or existing gallery paths removed.
  async function handleSavePost() {
    setSavingPost(true)
    setPostError(null)

    const newFiles = editDraft.photoFiles ?? []
    const removedPaths = editDraft.removedPaths ?? []
    const photoChanged = newFiles.length > 0 || removedPaths.length > 0

    // Upload new photos first. ANY failure aborts — already-uploaded
    // files are cleaned up so nothing is orphaned in Storage.
    const uploaded = [] // {publicUrl, path}
    for (const file of newFiles) {
      const { data, error: uploadError } = await uploadPostImage(user.id, file)
      if (uploadError || !data?.publicUrl) {
        for (const u of uploaded) await deletePostImage(u.path)
        if (data?.path) await deletePostImage(data.path)
        setSavingPost(false)
        setPostError(uploadError ?? { message: 'Photo upload failed — please try again.' })
        setEditDraft(null) // close the confirm dialog, keep the edit modal
        return
      }
      uploaded.push(data)
    }

    // Rewrite the gallery: keep existing minus removed, append new paths
    // (bucket-prefixed so the feed can sign them).
    const kept = (editingPost.photos ?? [])
      .map((p) => p.storage_path ?? p)
      .filter((p) => !removedPaths.includes(p))
    const nextPaths = [...kept, ...uploaded.map((u) => `post-images/${u.path}`)]

    // Primary image: keep image_url when the first gallery slot is
    // unchanged; otherwise point it at the new first photo (or clear it
    // when the gallery became empty).
    let imageUrl
    if (photoChanged) {
      if (nextPaths.length === 0) {
        imageUrl = null
      } else {
        const firstOld = (editingPost.photos ?? [])[0]?.storage_path
        imageUrl =
          nextPaths[0] === firstOld
            ? editingPost.image_url
            : uploaded[0]?.publicUrl ?? editingPost.image_url
      }
    }

    const { error } = await updatePostInDb(editingPost.id, user.id, {
      content: editDraft.content,
      transactionId: editDraft.transactionId,
      hideAmount: editDraft.hideAmount,
      imageUrl,
      snapshot: editDraft.snapshot,
    })
    if (!error) {
      // Gallery rows + Storage cleanup for removed photos
      if (photoChanged) {
        const { error: galleryError } = await setPostPhotos(editingPost.id, user.id, nextPaths)
        if (galleryError) {
          for (const u of uploaded) await deletePostImage(u.path)
          setSavingPost(false)
          setPostError(galleryError)
          setEditDraft(null)
          return
        }
        for (const p of removedPaths) {
          await deletePostImage(p.replace(/^post-images\//, ''))
        }
      }
      const { data: fresh } = await getUserPosts(user.id)
      if (fresh) setPosts(fresh)
    }
    setSavingPost(false)
    if (error) {
      for (const u of uploaded) await deletePostImage(u.path) // no orphans
      setPostError(error)
      // Re-open the edit modal so the user can retry with their draft
      // intact; the confirm dialog itself closes.
      setEditingPost({ ...editingPost, content: editDraft.content })
      setEditDraft(null)
      return
    }
    setEditDraft(null)
    setEditingPost(null)
    setToast({ message: 'Post updated', tone: 'success' })
  }

  // TC-PR-04: delete in Supabase AND refresh before loading ends.
  async function handleDeletePost() {
    setDeletingBusy(true)
    setPostError(null)
    const { error } = await deletePostInDb(deletingPost, user.id)
    if (!error) {
      const { data: fresh } = await getUserPosts(user.id)
      if (fresh) setPosts(fresh)
    }
    setDeletingBusy(false)
    setDeletingPost(null)
    if (error) {
      setPostError(error)
      return
    }
    setToast({ message: 'Post deleted', tone: 'success' })
  }

  return (
    <MainLayout title="Profile">
      {toast && <Toast message={toast.message} tone={toast.tone} onClose={() => setToast(null)} />}
      <div className="mx-auto max-w-2xl space-y-6">
        {/* A. Header hero */}
        <section
          aria-label="Profile header"
          className="overflow-hidden rounded-card bg-linear-to-r from-primary to-primary/70 p-6 text-white shadow-[0_12px_32px_rgba(62,54,176,0.35)]"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            {/* Avatar: click to upload/replace the profile photo */}
            <div className="relative self-center">
              <button
                type="button"
                onClick={() => avatarInputRef.current?.click()}
                disabled={avatarBusy}
                aria-label="Change profile photo"
                className="group relative block rounded-full"
              >
                <Avatar
                  name={displayName}
                  size="lg"
                  url={avatarUrl}
                  colorIndex={1}
                />
                <span className="absolute inset-0 flex items-center justify-center rounded-full bg-ink/50 text-xs font-semibold text-white opacity-0 transition group-hover:opacity-100">
                  {avatarBusy ? '…' : 'Edit'}
                </span>
              </button>
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                aria-hidden="true"
                onChange={handleAvatarChange}
              />
            </div>
            <div className="min-w-0 flex-1 text-center sm:text-left">
              <h2 className="text-xl font-bold sm:truncate">{displayName}</h2>
              <p className="mt-1.5 inline-flex items-center gap-2 rounded-full bg-white/12 px-3 py-1 text-xs font-medium text-white/85 sm:text-sm">
                <CalendarDays size={16} className="shrink-0" />
                Member since {memberSince}
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={openEditProfile}
              className="self-center sm:self-auto"
            >
              <Pencil size={16} />
              Edit Profile
            </Button>
          </div>
          {avatarError && (
            <p role="alert" className="mt-2 text-xs text-white/90">
              {avatarError}
            </p>
          )}
        </section>

        {/* B. Stats strip (5 tiles) */}
        <section aria-label="Your stats" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {discreet && (
            <button
              type="button"
              onClick={() => setRevealed((v) => !v)}
              aria-pressed={revealed}
              aria-label={revealed ? 'Hide balances' : 'Reveal balances'}
              className="col-span-2 flex items-center justify-center gap-2 rounded-2xl border border-primary-light/60 bg-primary-light/20 px-4 py-2 text-xs font-semibold text-ink/70 transition hover:bg-primary-light/40 sm:col-span-4"
            >
              {revealed ? <EyeOff size={14} /> : <Eye size={14} />}
              Discreet Mode — {revealed ? 'balances visible' : 'balances hidden'}
            </button>
          )}
          {stats.map((stat) => (
            <div
              key={stat.label}
              className={`rounded-2xl border border-primary-light/60 p-4 text-center ${
                stat.label === 'Total Balance' ? 'bg-periwinkle/50' : 'bg-white'
              }`}
            >
              <p className="wrap-break-word text-sm font-bold text-ink">{stat.value}</p>
              <p className="mt-0.5 text-[11px] font-medium text-ink/50">{stat.label}</p>
            </div>
          ))}
        </section>

        {/* C. My accounts */}
        <section
          aria-labelledby="accounts-heading"
          className="overflow-hidden rounded-card border border-primary-light/60 bg-white shadow-card"
        >
          <div className="flex items-center gap-2 border-b border-primary-light/50 bg-primary-light/20 px-4 py-2">
            <Wallet size={14} className="text-ink/60" />
            <h2
              id="accounts-heading"
              className="text-xs font-semibold uppercase tracking-wide text-ink/60"
            >
              My Accounts
            </h2>
          </div>
          <ul className="divide-y divide-primary-light/40">
            {accounts.map((account) => (
              <li key={account.id} className="flex items-center justify-between gap-2 px-4 py-3">
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">
                  {account.name}
                  <span className="ml-2 rounded-full bg-primary-light/40 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-ink/50">
                    {account.account_type}
                  </span>
                </span>
                <span className="text-sm font-bold text-ink">
                  {money(currentBalance(account, balances))}
                </span>
                <button
                  type="button"
                  aria-label={`Edit account ${account.name}`}
                  onClick={() => setEditingAccount(account)}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-ink/40 transition hover:bg-primary-light/30 hover:text-primary"
                >
                  <Pencil size={15} />
                </button>
                <button
                  type="button"
                  aria-label={`Delete account ${account.name}`}
                  onClick={() => setDeletingAccount(account)}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-ink/40 transition hover:bg-expense/10 hover:text-expense"
                >
                  <Trash2 size={15} />
                </button>
              </li>
            ))}
            {accounts.length === 0 && (
              <li className="px-4 py-6 text-center text-sm text-ink/50">
                No accounts yet — add one to start tracking.
              </li>
            )}
          </ul>
          <div className="flex gap-2 border-t border-primary-light/50 px-4 py-3">
            <Button
              variant="secondary"
              size="sm"
              className="flex-1"
              onClick={() => setAddingAccount(true)}
            >
              <Plus size={14} />
              Add Account
            </Button>
          </div>
        </section>

        {/* D. Manage categories (custom expense/income categories) */}
        <ManageCategoriesSection
          categories={categories}
          onReload={reloadCategories}
        />

        {/* D2. Preferences — persisted to profiles.preferences */}
        <PreferencesSection
          accounts={accounts}
          onPreferencesSaved={reloadAccounts}
        />


        {/* I. My Posts */}
        <section
          aria-labelledby="myposts-heading"
          className="overflow-hidden rounded-card border border-primary-light/60 bg-white shadow-card"
        >
          <div className="flex items-center justify-between gap-2 border-b border-primary-light/50 bg-primary-light/20 px-4 py-2">
            <h2
              id="myposts-heading"
              className="text-xs font-semibold uppercase tracking-wide text-ink/60"
            >
              My Posts {posts !== null && `(${mine.length})`}
            </h2>
            <Link
              to="/community"
              className="flex shrink-0 items-center gap-1 text-xs font-semibold text-primary transition hover:text-primary/80"
            >
              View Feed
              <ArrowRight size={12} />
            </Link>
            {mine.length > 0 && (
              <Link
                to={`/community?post=${mine[0].id}`}
                className="hidden shrink-0 items-center gap-1 text-xs font-semibold text-ink/50 transition hover:text-primary sm:flex"
              >
                Latest post
                <ArrowRight size={12} />
              </Link>
            )}
          </div>

          {postError && (
            <p role="alert" className="border-b border-expense/20 bg-expense/5 px-4 py-2 text-sm text-expense">
              {postError.message}
            </p>
          )}

          {/* Search + filter chips + sort */}
          <div className="space-y-2 border-b border-primary-light/40 px-4 py-3">
            <div className="relative">
              <Search
                size={16}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink/40"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search my posts"
                aria-label="Search my posts"
                className="w-full rounded-full border border-primary-light/80 bg-white py-2 pl-9 pr-4 text-sm text-ink placeholder-ink/40 outline-none transition focus:border-primary"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                role="tablist"
                aria-label="Filter my posts"
                className="flex gap-1 rounded-full bg-primary-light/25 p-1"
              >
                {POST_FILTERS.map((f) => (
                  <button
                    key={f.value}
                    role="tab"
                    aria-selected={filter === f.value}
                    onClick={() => setFilter(f.value)}
                    className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${
                      filter === f.value ? 'bg-primary text-white' : 'text-ink/60 hover:text-ink'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <Dropdown
                label="Sort my posts"
                options={SORTS}
                value={sort}
                onChange={setSort}
                minWidth="0"
              />
            </div>
          </div>

          {/* Paginated compact rows */}
          {posts === null ? (
            <p className="px-4 py-8 text-center text-sm text-ink/50" aria-live="polite">
              Loading your posts…
            </p>
          ) : visible.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-ink/50">
              {search || filter !== 'all'
                ? 'No posts match your search or filter.'
                : 'You have not posted anything yet — share your first money win in the Community!'}
            </p>
          ) : (
            <ul className="divide-y divide-primary-light/40">
              {visible.map((post) => (
                <MyPostRow
                  key={post.id}
                  post={post}
                  onEdit={() => setEditingPost(post)}
                  onDelete={() => setDeletingPost(post.id)}
                />
              ))}
            </ul>
          )}
          <Pagination
            page={pageShown}
            totalPages={Math.ceil(mine.length / POSTS_PER_PAGE)}
            onPageChange={setPage}
            label="My posts pages"
          />
        </section>

        {/* Edit name modal */}
        <Modal
          open={editOpen}
          onClose={() => setEditOpen(false)}
          title="Edit Profile"
          maxWidth="max-w-sm"
        >
          <form onSubmit={saveProfileName} className="space-y-4">
            {nameError && (
              <div
                role="alert"
                className="rounded-xl border border-expense/30 bg-expense/10 px-3 py-2 text-sm text-expense"
              >
                {nameError}
              </div>
            )}
            <div>
              <label htmlFor="profile-name" className="mb-1 block text-sm font-medium text-ink/80">
                Full name
              </label>
              <input
                id="profile-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-primary-light bg-white px-4 py-2.5 text-sm text-ink outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-ink/80" htmlFor="profile-avatar">
                Profile photo
              </label>
              <div className="flex items-center gap-3">
                {(avatarPreview ?? avatarUrl) && (
                  <img
                    src={avatarPreview ?? avatarUrl}
                    alt="Profile photo preview"
                    className="h-16 w-16 rounded-full border border-primary-light object-cover"
                  />
                )}
                <input
                  ref={editAvatarInputRef}
                  id="profile-avatar"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="min-w-0 flex-1 rounded-xl border border-dashed border-primary-light bg-primary-light/10 px-3 py-2 text-xs text-ink/60 file:mr-2 file:rounded-lg file:border-0 file:bg-primary file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-white"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (!file) return
                    setEditAvatarFile(file)
                    setAvatarPreview(URL.createObjectURL(file))
                  }}
                />
              </div>
              {(avatarPreview || avatarUrl) && (
                <button
                  type="button"
                  onClick={async () => {
                    setEditAvatarFile(null)
                    setAvatarPreview(null)
                    try {
                      await deleteAvatar(user.id, storedAvatarPath)
                      await refreshProfile()
                      setAvatarUrl(null)
                    } catch {
                      /* non-fatal */
                    }
                  }}
                  className="mt-1 text-xs text-expense hover:underline"
                >
                  Remove photo
                </button>
              )}
            </div>
            <div className="flex gap-2 pt-1">
              <Button
                type="button"
                variant="secondary"
                className="flex-1"
                onClick={() => setEditOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" className="flex-1" disabled={savingProfile}>
                {savingProfile ? 'Saving…' : 'Save'}
              </Button>
            </div>
          </form>
        </Modal>

        {/* Edit post modal (shared composer with initial prefill).
            Kept mounted while a draft awaits confirmation but hidden
            (`open={!editDraft}`), so the two modal layers never stack
            visually AND the user's draft (content, attachment, pending
            photo) survives when the save fails and the form re-opens. */}
        {editingPost && (
          <EditPostModal
            open={!editDraft}
            onClose={() => setEditingPost(null)}
            initial={editingPost}
            onRequestConfirm={setEditDraft}
            transactions={myExpenses}
          />
        )}

        {/* TC-PR-03: confirm the edit (green, positive); loading covers
            update + refresh */}
        <ConfirmDialog
          open={!!editDraft}
          variant="positive"
          title="Save changes to this post?"
          message="Your edited post will replace the current version."
          confirmLabel="Save Changes"
          onConfirm={handleSavePost}
          onClose={() => {
            if (!savingPost) setEditDraft(null)
          }}
          loading={savingPost}
        />


        {/* Edit account modal (opening balance — the honest seed) */}
        {editingAccount && (
          <EditAccountModal
            open
            onClose={() => setEditingAccount(null)}
            account={editingAccount}
            currentBalance={currentBalance(editingAccount, balances)}
            onSave={async ({ name, adjustment }) => {
              await updateAccountApi(editingAccount.id, { name })
              if (Math.abs(adjustment) >= 0.005) {
                // Record the balance correction as a real transaction so it
                // shows in Expenses history and analytics.
                const kind =
                  adjustment > 0
                    ? { type: 'income', cat: 'Side Income' }
                    : { type: 'expense', cat: 'Others' }
                await addTransactionApi({
                  transaction_type: kind.type,
                  amount: Math.abs(adjustment).toFixed(2),
                  category_id: await findCategoryId(kind.cat, kind.type),
                  account_id: editingAccount.id,
                  title: 'Balance adjustment',
                  description: '',
                  date: nowLocalInput(),
                  merchant: '',
                  items: [],
                })
              }
              await reloadAccounts()
            }}
          />
        )}

        {/* Add account modal */}
        {addingAccount && (
          <AddAccountModal
            open
            onClose={() => setAddingAccount(false)}
            onSaved={reloadAccounts}
          />
        )}

        {/* Delete account confirmation */}
        <ConfirmDialog
          open={!!deletingAccount}
          title={`Delete ${deletingAccount?.name ?? 'account'}?`}
          message="The account and all of its transactions will be permanently removed. Balances and analytics will update immediately. This cannot be undone."
          confirmLabel="Delete Account"
          onConfirm={async () => {
            try {
              await deleteAccountApi(deletingAccount.id)
            } finally {
              setDeletingAccount(null)
              await reloadAccounts()
            }
          }}
          onClose={() => setDeletingAccount(null)}
        />

        {/* Delete confirmation (app-wide destructive-action rule) */}
        <ConfirmDialog
          open={!!deletingPost}
          title="Delete this post?"
          message="Your post — together with its likes and comments — will be removed permanently. This cannot be undone."
          confirmLabel="Delete Post"
          onConfirm={handleDeletePost}
          onClose={() => {
            if (!deletingBusy) setDeletingPost(null)
          }}
          loading={deletingBusy}
        />

        {/* Mobile FAB target modal (Sidebar clones it with open/onClose) */}
        <AddTransactionModal
          open={fabOpen}
          onClose={() => setFabOpen(false)}
          onSaved={reloadAccounts}
        />
      </div>
    </MainLayout>
  )
}
