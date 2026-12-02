/**
 * Community feed — demo-only social module. A composer at the top adds a
 * post to a local (in-memory) list; posts support like toggling, expanding
 * the comment list, and commenting. Amounts are hidden for posts flagged
 * hide_amount. The backend phase swaps the local state for Supabase reads
 * and inserts.
 */
import { useEffect, useState } from 'react'
import { Check, Heart, Lock, MessageCircle, Search, Send, Share2 } from 'lucide-react'
import MainLayout from '../../components/layout/MainLayout'
import Modal from '../../components/common/Modal'
import Button from '../../components/common/Button'
import { Avatar } from '../../components/common/Navbar'
import { useFab } from '../../components/common/FabContext'
import { mockProfile, mockTransactions } from '../../data/mock'
import { getPosts, subscribe, addPost } from '../../data/mock/postStore'
import accounts from '../../data/mock/accounts.json'
import categories from '../../data/mock/categories.json'
import { formatCurrency } from '../../utils/formatCurrency'

const ME = mockProfile[0]

/** The user's recent expenses offered for attaching to a post (demo),
    joined with category/account display names. */
const MY_EXPENSES = mockTransactions
  .filter((t) => t.transaction_type === 'expense')
  .sort((a, b) => new Date(b.transaction_date) - new Date(a.transaction_date))
  .map((t) => ({
    ...t,
    category_name: categories.find((c) => c.id === t.category_id)?.name ?? 'Uncategorised',
    account_name: accounts.find((a) => a.id === t.account_id)?.name ?? '—',
  }))

const RECENT_LIMIT = 5

function timeAgo(iso) {
  const seconds = Math.floor((Date.now() - new Date(iso).getTime()) / 1000)
  if (seconds < 60) return 'just now'
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  return `${days}d ago`
}

function PostCard({ post }) {
  const [liked, setLiked] = useState(false)
  const [showComments, setShowComments] = useState(false)
  const [comments, setComments] = useState(post.comments ?? [])
  const [commentDraft, setCommentDraft] = useState('')

  const likeCount = post.like_count + (liked ? 1 : 0)

  function addComment(e) {
    e.preventDefault()
    if (!commentDraft.trim()) return
    setComments([
      ...comments,
      { author_name: ME.full_name, content: commentDraft.trim() },
    ])
    setCommentDraft('')
  }

  return (
    <article
      aria-label={`Post by ${post.author_name}`}
      className="rounded-card border border-primary-light/60 bg-white p-5 shadow-[0_8px_24px_rgba(17,17,17,0.08)]"
    >
      <div className="flex items-center gap-3">
        <Avatar name={post.author_name} colorIndex={post.author_name.length % 4} />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-ink">{post.author_name}</p>
          <p className="text-xs text-ink/50">{timeAgo(post.created_at)}</p>
        </div>
      </div>

      <p className="mt-3 text-sm leading-relaxed text-ink">{post.content}</p>

      {/* Attached transaction amount, unless the author chose to hide it */}
      {post.transaction_id && !post.hide_amount && (
        <p className="mt-2 text-xs font-medium text-ink/60">
          Spent <span className="font-bold text-expense">{formatCurrency(Number(post.amount))}</span>
        </p>
      )}
      {post.hide_amount && (
        <p className="mt-2 flex items-center gap-1 text-xs text-ink/50">
          <Lock size={12} />
          Shared this transaction privately
        </p>
      )}

      <div className="mt-4 flex items-center gap-1 border-t border-primary-light/50 pt-3">
        <button
          type="button"
          aria-pressed={liked}
          onClick={() => setLiked((v) => !v)}
          className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium transition hover:bg-accent/10 ${
            liked ? 'text-accent' : 'text-ink/60'
          }`}
        >
          <Heart size={16} fill={liked ? 'currentColor' : 'none'} />
          {likeCount}
        </button>
        <button
          type="button"
          onClick={() => setShowComments((v) => !v)}
          aria-expanded={showComments}
          className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium text-ink/60 transition hover:bg-periwinkle/50"
        >
          <MessageCircle size={16} />
          {post.comment_count + comments.length}
        </button>
        <span className="ml-auto flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm text-ink/40">
          <Share2 size={16} />
        </span>
      </div>

      {showComments && (
        <div className="mt-3 space-y-3">
          {comments.map((comment, index) => (
            <div key={index} className="flex items-start gap-2">
              <Avatar name={comment.author_name} colorIndex={comment.author_name.length % 4} />
              <div className="min-w-0 flex-1 rounded-2xl bg-primary-light/20 px-3 py-2">
                <p className="text-xs font-semibold text-ink">{comment.author_name}</p>
                <p className="text-sm text-ink/80">{comment.content}</p>
              </div>
            </div>
          ))}
          <form onSubmit={addComment} className="flex items-center gap-2">
            <input
              type="text"
              value={commentDraft}
              onChange={(e) => setCommentDraft(e.target.value)}
              placeholder="Write a comment..."
              aria-label="Write a comment"
              className="flex-1 rounded-full border border-primary-light bg-white px-4 py-2 text-sm text-ink placeholder-ink/40 outline-none transition focus:border-primary"
            />
            <button
              type="submit"
              aria-label="Send comment"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-white transition hover:bg-primary/90"
            >
              <Send size={16} />
            </button>
          </form>
        </div>
      )}
    </article>
  )
}

/** Composer modal shared by the desktop button and the mobile FAB.
    With `initial` (an existing post) it becomes the Edit form: fields
    prefilled, and the currently attached transaction is pinned at the
    top of the picker so it stays visible even outside the recent 5. */
function NewPostModal({ open, onClose, onPost, initial }) {
  const [content, setContent] = useState(initial?.content ?? '')
  const [attachedId, setAttachedId] = useState(initial?.transaction_id ?? '')
  const [hideAmount, setHideAmount] = useState(initial?.hide_amount ?? false)
  const [txQuery, setTxQuery] = useState('')

  const editing = !!initial

  // Recent five by default; searching looks across ALL transactions so
  // older ones stay reachable.
  const attachOptions = txQuery.trim()
    ? MY_EXPENSES.filter(
        (t) =>
          t.description.toLowerCase().includes(txQuery.trim().toLowerCase()) ||
          t.category_name.toLowerCase().includes(txQuery.trim().toLowerCase()) ||
          t.account_name.toLowerCase().includes(txQuery.trim().toLowerCase())
      )
    : MY_EXPENSES.slice(0, RECENT_LIMIT)

  // The post's currently attached transaction, pinned above the options
  // during editing so it never silently disappears from the list.
  const attachedInitial = MY_EXPENSES.find((t) => t.id === initial?.transaction_id)
  const attached = MY_EXPENSES.find((t) => t.id === attachedId)

  function submit(e) {
    e.preventDefault()
    if (!content.trim()) return
    onPost({
      content: content.trim(),
      transactionId: attached?.id ?? null,
      hideAmount: !!attached && hideAmount,
      amount: attached ? attached.amount : null,
    })
    setContent('')
    setAttachedId('')
    setHideAmount(false)
    setTxQuery('')
    onClose()
  }

  const inputClass =
    'w-full rounded-xl border border-primary-light bg-white px-4 py-2.5 text-sm text-ink placeholder-ink/40 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20'

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? 'Edit Post' : 'New Post'}
      maxWidth="max-w-md"
    >
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label htmlFor="post-content" className="mb-1 block text-sm font-medium text-ink/80">
            What's on your mind?
          </label>
          <textarea
            id="post-content"
            rows={4}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Share a money win, a saving tip, or ask for advice..."
            className={`${inputClass} resize-none`}
          />
        </div>

        {/* Attach one of your transactions so friends see what you shared:
            recent five by default, searchable across all of them. Rendered
            as tappable rows instead of a <select> — native dropdowns can
            overflow the viewport inside a modal on small screens. */}
        <div>
          <p id="post-transaction-label" className="mb-1 text-sm font-medium text-ink/80">
            Attach a transaction (optional)
          </p>
          <div
            role="group"
            aria-labelledby="post-transaction-label"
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

            <ul
              aria-label="Transactions to attach"
              className="max-h-44 space-y-1 overflow-y-auto"
            >
              {/* Editing: pin the currently attached transaction so it is
                  visible even outside the recent-5 list */}
              {editing && attachedInitial && attachedInitial.id !== attached?.id && (
                <li>
                  <button
                    type="button"
                    onClick={() => {
                      setAttachedId(attachedInitial.id)
                    }}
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
                        <span className="block truncate font-medium">{t.description}</span>
                        <span
                          className={`block truncate text-xs ${
                            selected ? 'text-white/70' : 'text-ink/50'
                          }`}
                        >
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

            <p className="text-xs text-ink/50">
              {txQuery.trim()
                ? `${attachOptions.length} matching transaction${attachOptions.length === 1 ? '' : 's'}`
                : `Showing ${attachOptions.length} most recent — search to find older ones`}
            </p>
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
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" className="flex-1" disabled={!content.trim()}>
            {editing ? 'Save Changes' : 'Post'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

export default function Community() {
  const [posts, setPosts] = useState(getPosts)
  useEffect(() => subscribe(setPosts), [])
  const [composerOpen, setComposerOpen] = useState(false)
  const fab = useFab()

  // Register the New Post composer as this page's mobile FAB action.
  useEffect(() => {
    fab?.setAction({
      label: 'New Post',
      content: (
        <NewPostModal
          onClose={() => setComposerOpen(false)}
          onPost={(data) => addPost(data)}
        />
      ),
    })
    return () => fab?.setAction(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <MainLayout title="Community">
      <div className="mx-auto max-w-2xl space-y-4">
        <Button className="hidden w-full md:inline-flex" onClick={() => setComposerOpen(true)}>
          What's on your mind, {ME.full_name.split(' ')[0]}? — write a post
        </Button>

        {posts.map((post) => (
          <PostCard key={post.id} post={post} />
        ))}

        <NewPostModal
          open={composerOpen}
          onClose={() => setComposerOpen(false)}
          onPost={(data) => addPost(data)}
        />
      </div>
    </MainLayout>
  )
}
