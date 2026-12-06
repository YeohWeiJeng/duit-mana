/**
 * Community feed. Live (Supabase): own + friends' posts, newest first
 * (Step 4), and real post creation with the user's actual transactions
 * (Step 5). Likes/comments stay local until Steps 6/7.
 */
import { useEffect, useState } from 'react'
import { Check, Heart, Lock, MessageCircle, Search, Send, Share2 } from 'lucide-react'
import MainLayout from '../../components/layout/MainLayout'
import Modal from '../../components/common/Modal'
import Button from '../../components/common/Button'
import { Avatar } from '../../components/common/Navbar'
import { useFab } from '../../components/common/FabContext'
import { useAuth } from '../../contexts/AuthContext'
import {
  getFeedPosts,
  getRecentTransactionsForPost,
  createPost,
  togglePostLike,
  getPostComments,
  addPostComment,
} from '../../services/socialService'
import { mockProfile } from '../../data/mock'
import { formatCurrency } from '../../utils/formatCurrency'

const ME = mockProfile[0]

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

function PostCard({ post, currentUserId }) {
  // Step 6: real likes. `post.liked`/`post.like_count` come from Supabase
  // (getFeedPosts). Local state mirrors them so the optimistic toggle can
  // update instantly and roll back if the server rejects it.
  const [liked, setLiked] = useState(!!post.liked)
  const [likeCount, setLikeCount] = useState(post.like_count)
  const [likeBusy, setLikeBusy] = useState(false)
  const [likeError, setLikeError] = useState(null)
  // Step 7: real comments, lazily loaded on first expand.
  // comments === null → not loaded yet; [] → loaded, none exist.
  const [showComments, setShowComments] = useState(false)
  const [comments, setComments] = useState(null)
  const [commentsError, setCommentsError] = useState(null)
  const [commentBusy, setCommentBusy] = useState(false)
  const [commentDraft, setCommentDraft] = useState('')
  // Local count tracks the DB's comment_count plus this session's additions.
  const [commentCount, setCommentCount] = useState(post.comment_count)

  async function toggleComments() {
    const next = !showComments
    setShowComments(next)
    if (next && comments === null) {
      const { data, error } = await getPostComments(post.id)
      if (error) setCommentsError(error)
      else {
        setComments(data)
        setCommentCount(Math.max(data.length, post.comment_count))
      }
    }
  }

  async function addComment(e) {
    e.preventDefault()
    const text = commentDraft.trim()
    if (!text || commentBusy) return
    setCommentBusy(true)
    setCommentsError(null)
    const { data, error } = await addPostComment(post.id, currentUserId, text)
    setCommentBusy(false)
    if (error) {
      setCommentsError(error) // typed text is kept for retry
      return
    }
    setComments((current) => [...(current ?? []), data])
    setCommentCount((c) => c + 1)
    setCommentDraft('')
  }

  async function toggleLike() {
    if (likeBusy) return // in-flight guard: no double-fire spam
    setLikeBusy(true)
    setLikeError(null)

    // Optimistic update: flip immediately, adjust count to match.
    const nextLiked = !liked
    setLiked(nextLiked)
    setLikeCount((c) => c + (nextLiked ? 1 : -1))

    // `liked` (the state BEFORE this click) tells the service which
    // action to take: insert a like vs delete the existing one.
    const { error } = await togglePostLike(post.id, currentUserId, liked)
    setLikeBusy(false)
    if (error) {
      // Rollback: restore the pre-click state and surface the error.
      setLiked(!nextLiked)
      setLikeCount((c) => c + (nextLiked ? -1 : 1))
      setLikeError(error)
    }
  }

  return (
    <article
      aria-label={`Post by ${post.author_name}`}
      className="rounded-card border border-primary-light/60 bg-white p-5 shadow-card"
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
          aria-label={liked ? 'Unlike post' : 'Like post'}
          disabled={likeBusy}
          onClick={toggleLike}
          className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium transition hover:bg-accent/10 disabled:cursor-not-allowed disabled:opacity-60 ${
            liked ? 'text-accent' : 'text-ink/60'
          }`}
        >
          <Heart size={16} fill={liked ? 'currentColor' : 'none'} />
          {likeCount}
        </button>
        {likeError && (
          <span role="alert" className="text-xs text-expense">
            {likeError.message}
          </span>
        )}
        <button
          type="button"
          onClick={toggleComments}
          aria-expanded={showComments}
          aria-label="Toggle comments"
          className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium text-ink/60 transition hover:bg-periwinkle/50"
        >
          <MessageCircle size={16} />
          {commentCount}
        </button>
        <span className="ml-auto flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm text-ink/40">
          <Share2 size={16} />
        </span>
      </div>

      {showComments && (
        <div className="mt-3 space-y-3">
          {commentsError && (
            <p role="alert" className="text-xs text-expense">
              {commentsError.message}
            </p>
          )}
          {comments === null && !commentsError && (
            <p className="text-sm text-ink/50" aria-live="polite">
              Loading comments…
            </p>
          )}
          {comments !== null && comments.length === 0 && !commentsError && (
            <p className="text-sm text-ink/50">No comments yet — start the conversation!</p>
          )}
          {comments?.map((comment) => (
            <div key={comment.id} className="flex items-start gap-2">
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
              disabled={commentBusy}
              className="flex-1 rounded-full border border-primary-light bg-white px-4 py-2 text-sm text-ink placeholder-ink/40 outline-none transition focus:border-primary disabled:opacity-60"
            />
            <button
              type="submit"
              aria-label="Send comment"
              disabled={commentBusy}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-white transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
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
function NewPostModal({ open, onClose, onPost, initial, transactions }) {
  const [content, setContent] = useState(initial?.content ?? '')
  const [attachedId, setAttachedId] = useState(initial?.transaction_id ?? '')
  const [hideAmount, setHideAmount] = useState(initial?.hide_amount ?? false)
  const [txQuery, setTxQuery] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState(null)

  const editing = !!initial
  const MY_EXPENSES = transactions ?? []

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

  async function submit(e) {
    e.preventDefault()
    if (!content.trim() || submitting) return
    setSubmitting(true)
    setSubmitError(null)
    const { error } = await onPost({
      content: content.trim(),
      transactionId: attached?.id ?? null,
      hideAmount: !!attached && hideAmount,
    })
    setSubmitting(false)
    if (error) {
      setSubmitError(error)
      return // keep the form open so nothing typed is lost
    }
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
        {submitError && (
          <p role="alert" className="rounded-xl bg-expense/10 px-3 py-2 text-xs text-expense">
            {submitError.message}
          </p>
        )}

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
              {MY_EXPENSES.length === 0
                ? 'Record an expense first — then it can be shared here.'
                : txQuery.trim()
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
          <Button type="submit" className="flex-1" disabled={!content.trim() || submitting}>
            {submitting ? 'Posting…' : editing ? 'Save Changes' : 'Post'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

export default function Community() {
  const { user, profile, loading: authLoading } = useAuth()
  // Live feed: null = still loading, [] = loaded but empty.
  const [posts, setPosts] = useState(null)
  const [feedError, setFeedError] = useState(null)
  const [composerOpen, setComposerOpen] = useState(false)
  // The user's real expenses for the composer's attach picker.
  const [myExpenses, setMyExpenses] = useState([])
  const fab = useFab()

  // Load the feed and the composer's transaction options once the
  // session check has finished. When there is no user, posts stays null
  // but the page shows the login hint, not a spinner, because
  // authLoading gates the "loading" branch below.
  useEffect(() => {
    if (authLoading || !user) return
    let cancelled = false
    getFeedPosts(user.id).then(({ data, error }) => {
      if (cancelled) return
      if (error) setFeedError(error)
      else setPosts(data)
    })
    getRecentTransactionsForPost(user.id).then(({ data, error }) => {
      if (cancelled || error) return // picker just shows the empty hint
      setMyExpenses(data)
    })
    return () => {
      cancelled = true
    }
  }, [authLoading, user])

  const refreshFeed = async () => {
    const { data, error } = await getFeedPosts(user.id)
    if (error) setFeedError(error)
    else setPosts(data)
  }

  // Real post creation (Step 5): insert, then refresh the feed. The
  // modal receives the result to keep its error + submitting states.
  async function handleCreatePost(payload) {
    const result = await createPost(user.id, payload)
    if (!result.error) await refreshFeed()
    return result
  }

  // Register the New Post composer as this page's mobile FAB action.
  useEffect(() => {
    if (!user) return
    fab?.setAction({
      label: 'New Post',
      content: (
        <NewPostModal
          onClose={() => setComposerOpen(false)}
          onPost={handleCreatePost}
          transactions={myExpenses}
        />
      ),
    })
    return () => fab?.setAction(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, myExpenses])

  const loggedIn = !authLoading && !!user
  const firstName = profile?.full_name?.split(' ')[0] ?? ME.full_name.split(' ')[0]

  return (
    <MainLayout title="Community">
      <div className="mx-auto max-w-2xl space-y-4">
        <Button
          className="hidden w-full md:inline-flex"
          onClick={() => setComposerOpen(true)}
          disabled={!loggedIn}
        >
          What's on your mind, {firstName}? — write a post
        </Button>

        {!loggedIn && (
          <p className="rounded-card border border-primary-light/60 bg-white px-4 py-8 text-center text-sm text-ink/50">
            Please log in to see your community feed.
          </p>
        )}

        {loggedIn && feedError && (
          <div
            role="alert"
            className="rounded-card border border-expense/40 bg-expense/5 px-4 py-3 text-sm text-expense"
          >
            Could not load your feed. Check your connection and refresh the page.
            <p className="mt-1 text-xs text-ink/50">{feedError.message}</p>
          </div>
        )}

        {loggedIn && !feedError && posts === null && (
          <p className="rounded-card border border-primary-light/60 bg-white px-4 py-8 text-center text-sm text-ink/50" aria-live="polite">
            Loading your feed…
          </p>
        )}

        {loggedIn && !feedError && posts !== null && posts.length === 0 && (
          <p className="rounded-card border border-primary-light/60 bg-white px-4 py-8 text-center text-sm text-ink/50">
            No posts yet — share the first one with your friends!
          </p>
        )}

        {posts?.map((post) => (
          <PostCard key={post.id} post={post} currentUserId={user?.id} />
        ))}

        <NewPostModal
          open={composerOpen}
          onClose={() => setComposerOpen(false)}
          onPost={handleCreatePost}
          transactions={myExpenses}
        />
      </div>
    </MainLayout>
  )
}
