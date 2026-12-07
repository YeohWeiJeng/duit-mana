/**
 * Community feed. Live (Supabase): own + friends' posts, newest first
 * (Step 4), and real post creation with the user's actual transactions
 * (Step 5). Likes/comments stay local until Steps 6/7.
 */
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Camera, Check, Heart, ImagePlus, Loader2, Lock, MapPin, MessageCircle, Search, Send, X } from 'lucide-react'
import MainLayout from '../../components/layout/MainLayout'
import Modal from '../../components/common/Modal'
import ConfirmDialog from '../../components/common/ConfirmDialog'
import Toast from '../../components/common/Toast'
import Button from '../../components/common/Button'
import { Avatar } from '../../components/common/Navbar'
import { useFab } from '../../components/common/FabContext'
import { useAuth } from '../../contexts/AuthContext'
import {
  getFeedPosts,
  getRecentTransactionsForPost,
  createPost,
  updatePost,
  setPostPhotos,
  uploadPostImage,
  deletePostImage,
  togglePostLike,
  getPostComments,
  addPostComment,
} from '../../services/socialService'
import { copyTransactionPhotosToPost } from '../../services/transactionPhotoService'
import { getPreferences } from '../../services/profileService'
import { mockProfile } from '../../data/mock'
import { formatCurrency } from '../../utils/formatCurrency'

const ME = mockProfile[0]

const RECENT_LIMIT = 5
// Max photos per post (composer + Edit Photos modal share the cap)
const MAX_POST_PHOTOS = 10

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

/** Displays a post's photo with a graceful fallback if the browser can't
    decode it (e.g. HEIC on desktop Chrome). */
function PostImage({ post, className = 'mt-3 max-h-96 w-full rounded-xl object-cover' }) {
  const [failedIds, setFailedIds] = useState(() => new Set())
  // null = lightbox closed; number = index of the open photo
  const [lightboxIndex, setLightboxIndex] = useState(null)
  // The gallery = all post_photos rows; image_url remains as a fallback
  // for posts created before the gallery existed.
  const galleryPaths = (post.photos ?? []).map((p) => p.storage_path ?? p)
  const paths = galleryPaths.length > 0 ? galleryPaths : post.image_url ? [post.image_url] : []

  if (paths.length === 0) return null

  return (
    <div
      className={paths.length > 1 ? 'mt-3 grid grid-cols-2 gap-2' : className}
      aria-label={`Photos attached by ${post.author_name}`}
    >
      {paths.map((pathOrUrl, i) => (
        <PostGalleryImage
          key={pathOrUrl}
          pathOrUrl={pathOrUrl}
          index={i}
          total={paths.length}
          authorName={post.author_name}
          failedIds={failedIds}
          onFail={(key) =>
            setFailedIds((prev) => new Set(prev).add(key))
          }
          onOpen={() => setLightboxIndex(i)}
          className={paths.length === 1 ? className : undefined}
        />
      ))}
      {lightboxIndex !== null && (
        <PhotoLightbox
          paths={paths.filter((p) => !failedIds.has(p))}
          startIndex={Math.min(lightboxIndex, paths.length - 1)}
          authorName={post.author_name}
          onClose={() => setLightboxIndex(null)}
        />
      )}
    </div>
  )
}

/** Full-screen swipeable lightbox. Arrow buttons / arrow keys navigate;
    click backdrop or press Escape to close. */
function PhotoLightbox({ paths, startIndex, authorName, onClose }) {
  const [index, setIndex] = useState(startIndex)
  const [url, setUrl] = useState(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const path = paths[index]
  const isPath = path?.startsWith('post-images/')

  // Resolve the signed URL whenever the current photo changes
  useEffect(() => {
    if (!path) {
      Promise.resolve().then(() => {
        setUrl(null)
        setLoading(false)
      })
      return
    }
    if (!isPath) {
      Promise.resolve().then(() => {
        setUrl(path)
        setLoading(false)
        setFailed(false)
      })
      return
    }
    Promise.resolve().then(() => {
      setLoading(true)
      setFailed(false)
    })
    let cancelled = false
    import('../../services/socialService').then(({ getPostPhotoUrl }) =>
      getPostPhotoUrl(path)
    ).then((signed) => {
      if (cancelled) return
      if (signed) setUrl(signed)
      else setFailed(true)
      setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [path, isPath])

  function prev() {
    setIndex((i) => (i > 0 ? i - 1 : paths.length - 1))
  }
  function next() {
    setIndex((i) => (i < paths.length - 1 ? i + 1 : 0))
  }

  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Escape') onClose?.()
      if (e.key === 'ArrowLeft' && paths.length > 1) prev()
      if (e.key === 'ArrowRight' && paths.length > 1) next()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paths.length, onClose])

  return (
    <div
      role="dialog"
      aria-label={`Photo ${index + 1} of ${paths.length} attached by ${authorName}`}
      onClick={onClose}
      className="fixed inset-0 z-60 flex flex-col items-center justify-center bg-ink/90 p-3 backdrop-blur-sm"
    >
      {/* Close button */}
      <button
        type="button"
        aria-label="Close photo view"
        onClick={onClose}
        className="absolute right-4 top-4 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white transition hover:bg-white/30"
      >
        <X size={20} />
      </button>

      {/* Counter */}
      <p className="absolute left-4 top-4 text-sm font-medium text-white/80">
        {index + 1} / {paths.length}
      </p>

      {/* Image area */}
      <div
        className="flex min-h-[70vh] w-full items-center justify-center"
        onClick={(e) => e.stopPropagation()}
      >
        {loading ? (
          <div className="h-64 w-96 animate-pulse rounded-2xl bg-white/10" />
        ) : failed ? (
          <p className="text-sm text-white/70">Photo unavailable.</p>
        ) : (
          <img
            src={url}
            alt={`Photo ${index + 1} attached by ${authorName}`}
            className="max-h-[88vh] max-w-full rounded-xl object-contain shadow-[0_24px_64px_rgba(0,0,0,0.5)]"
          />
        )}
      </div>

      {/* Prev / Next controls — only with multiple photos */}
      {paths.length > 1 && (
        <>
          <button
            type="button"
            aria-label="Previous photo"
            onClick={(e) => {
              e.stopPropagation()
              prev()
            }}
            className="absolute left-4 flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white transition hover:bg-white/30"
          >
            ‹
          </button>
          <button
            type="button"
            aria-label="Next photo"
            onClick={(e) => {
              e.stopPropagation()
              next()
            }}
            className="absolute right-4 flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white transition hover:bg-white/30"
          >
            ›
          </button>
        </>
      )}
    </div>
  )
}

/** One image in a post gallery: accepts a post-images storage path
    (renders a signed URL) or a plain public URL. Clicking opens the
    lightbox at its position. */
function PostGalleryImage({ pathOrUrl, index, total, authorName, failedIds, onFail, onOpen, className }) {
  const isPath = pathOrUrl.startsWith('post-images/')
  const [signedUrl, setSignedUrl] = useState(null)
  const failed = failedIds.has(pathOrUrl)
  const label = `Photo ${index + 1} of ${total} attached by ${authorName}`

  useEffect(() => {
    if (!isPath || signedUrl) return
    let cancelled = false
    import('../../services/socialService').then(({ getPostPhotoUrl }) =>
      getPostPhotoUrl(pathOrUrl)
    ).then((url) => {
      if (!cancelled && url) setSignedUrl(url)
      else if (!cancelled) onFail(pathOrUrl)
    })
    return () => {
      cancelled = true
    }
  }, [isPath, pathOrUrl, signedUrl, onFail])

  if (failed) {
    return (
      <div
        role="img"
        aria-label={`Photo attached by ${authorName} (preview unavailable)`}
        className={`flex items-center justify-center rounded-xl bg-primary-light/25 py-6 text-xs text-ink/50 ${
          className ?? 'h-40 w-full object-cover'
        }`}
      >
        Photo attached — preview unavailable
      </div>
    )
  }

  const src = isPath ? signedUrl : pathOrUrl
  if (!src) {
    return (
      <div className="h-40 w-full animate-pulse rounded-xl bg-primary-light/30" />
    )
  }

  return (
    <button
      type="button"
      onClick={() => onOpen?.()}
      aria-label={`View photo full size: ${label}`}
      className="block overflow-hidden rounded-xl transition hover:opacity-90"
    >
      <img
        src={src}
        alt={`Photo attached by ${authorName}`}
        loading="lazy"
        onError={() => onFail(pathOrUrl)}
        className={className ?? 'h-40 w-full rounded-xl object-cover'}
      />
    </button>
  )
}

/** Author-only modal for managing a post's photos (multi-photo): add new
    ones via gallery/camera and remove existing ones. The parent runs the
    upload + gallery rewrite + refresh behind the confirm dialog's
    spinner and reports success via toast. */
function EditPhotoModal({
  open,
  onClose,
  post,
  onSaveRequest, // (change: {files: File[], previews: string[], removedPaths: string[]}) => void
}) {
  const [photoError, setPhotoError] = useState(null)
  // Pending NEW photos: [{file, previewUrl}]; removed EXISTING paths.
  const [pending, setPending] = useState([])
  const [removedPaths, setRemovedPaths] = useState([])
  const modalStateRef = useRef({ pending: [], removedPaths: [] })
  useEffect(() => {
    modalStateRef.current = { pending, removedPaths }
  }, [pending, removedPaths])
  useEffect(() => {
    return () => {
      modalStateRef.current.pending.forEach((p) => URL.revokeObjectURL(p.previewUrl))
    }
  }, [])
  const galleryInputRef = useRef(null)
  const cameraInputRef = useRef(null)

  const existingPaths = (post.photos ?? []).map((p) => p.storage_path ?? p)
  const keptCount = existingPaths.length - removedPaths.length

  function handleClose() {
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

  const hasChange = pending.length > 0 || removedPaths.length > 0

  return (
    <Modal open={open} onClose={handleClose} title="Edit Photos" maxWidth="max-w-md">
      <div className="space-y-4">
        {photoError && (
          <p role="alert" className="rounded-xl bg-expense/10 px-3 py-2 text-xs text-expense">
            {photoError}
          </p>
        )}

        {existingPaths.length > 0 ? (
          <div className="space-y-2">
            <p className="text-sm font-medium text-ink/80">
              Current photos ({keptCount} of {existingPaths.length} kept)
            </p>
            <ul
              aria-label="Current post photos"
              className="grid grid-cols-3 gap-2"
            >
              {existingPaths.map((path, i) => {
                const removed = removedPaths.includes(path)
                return (
                  <li
                    key={path}
                    className={`relative overflow-hidden rounded-xl border transition ${
                      removed ? 'border-expense/50 opacity-40' : 'border-primary-light'
                    }`}
                  >
                    <CurrentPostPhoto path={path} index={i} />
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
            <p className="text-xs text-ink/50">
              Tap a photo's × to mark it for removal (Save applies it). Removed photos are deleted from storage too.
            </p>
          </div>
        ) : (
          <p className="text-sm text-ink/50">This post has no photos yet — add some below.</p>
        )}

        {pending.length > 0 && (
          <ul aria-label="New photos to add" className="grid grid-cols-3 gap-2">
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
          <div className="flex flex-wrap gap-2">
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

        <div className="flex gap-2 pt-1">
          <Button type="button" variant="secondary" className="flex-1" onClick={handleClose}>
            Cancel
          </Button>
          <Button
            type="button"
            className="flex-1"
            disabled={!hasChange}
            onClick={() =>
              onSaveRequest({
                files: pending.map((p) => p.file),
                previews: pending.map((p) => p.previewUrl),
                removedPaths,
              })
            }
          >
            Save
          </Button>
        </div>
      </div>
    </Modal>
  )
}

/** Renders one EXISTING post photo (signed from its storage path) inside
    the Edit Photos modal. Falls back to a placeholder when signing fails. */
function CurrentPostPhoto({ path, index }) {
  const isPath = path.startsWith('post-images/')
  const [url, setUrl] = useState(isPath ? null : path)
  useEffect(() => {
    if (!isPath) return
    let cancelled = false
    import('../../services/socialService').then(({ getPostPhotoUrl }) =>
      getPostPhotoUrl(path)
    ).then((signed) => {
      if (!cancelled) setUrl(signed)
    })
    return () => {
      cancelled = true
    }
  }, [isPath, path])

  if (!url) {
    return (
      <div className="aspect-square flex items-center justify-center bg-primary-light/25 text-[10px] text-ink/50">
        Photo {index + 1}
      </div>
    )
  }
  return (
    <img
      src={url}
      alt={`Current photo ${index + 1}`}
      className="aspect-square w-full object-cover"
    />
  )
}

function PostCard({ post, currentUserId, highlighted, onCommentAdded, onPhotoChanged }) {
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

  // Author-only photo editing (Pass 2 #2)
  const isAuthor = !!currentUserId && post.author_id === currentUserId
  const [editPhotoOpen, setEditPhotoOpen] = useState(false)
  const [photoConfirm, setPhotoConfirm] = useState(null) // pending {files, previews, removedPaths}
  const [photoBusy, setPhotoBusy] = useState(false)
  const [photoError, setPhotoError] = useState(null)

  async function savePhotoChange() {
    setPhotoBusy(true)
    setPhotoError(null)
    const change = photoConfirm
    const newFiles = change.files ?? (change.file ? [change.file] : [])
    const removedPaths = change.removedPaths ?? []

    // Upload new photos first. ANY failure aborts — already-uploaded
    // files are cleaned up so nothing is orphaned in Storage.
    const uploaded = [] // {publicUrl, path}
    for (const file of newFiles) {
      const { data, error: uploadError } = await uploadPostImage(currentUserId, file)
      if (uploadError || !data?.publicUrl) {
        for (const u of uploaded) await deletePostImage(u.path)
        if (data?.path) await deletePostImage(data.path)
        setPhotoBusy(false)
        setPhotoError(uploadError ?? { message: 'Photo upload failed — please try again.' })
        setPhotoConfirm(null)
        return
      }
      uploaded.push(data)
    }

    // Rewrite the gallery: keep existing minus removed, append new paths
    // (bucket-prefixed so the feed can sign them).
    const kept = (post.photos ?? [])
      .map((p) => p.storage_path ?? p)
      .filter((p) => !removedPaths.includes(p))
    const nextPaths = [...kept, ...uploaded.map((u) => `post-images/${u.path}`)]

    // Primary image: keep the existing image_url if the first gallery
    // slot is unchanged; otherwise point it at the new first photo (or
    // clear it when the gallery became empty).
    let newUrl
    if (nextPaths.length === 0) {
      newUrl = null
    } else {
      const firstOld = (post.photos ?? [])[0]?.storage_path
      newUrl =
        nextPaths[0] === firstOld ? post.image_url : uploaded[0]?.publicUrl ?? post.image_url
    }

    const { error } = await updatePost(post.id, currentUserId, {
      content: post.content,
      transactionId: post.transaction_id,
      hideAmount: post.hide_amount,
      imageUrl: newUrl,
    })
    if (error) {
      for (const u of uploaded) await deletePostImage(u.path) // no orphans
      setPhotoBusy(false)
      setPhotoError(error)
      setPhotoConfirm(null)
      return
    }

    // Gallery rows + Storage cleanup for removed photos
    const { error: galleryError } = await setPostPhotos(post.id, currentUserId, nextPaths)
    if (galleryError) {
      for (const u of uploaded) await deletePostImage(u.path)
      setPhotoBusy(false)
      setPhotoError(galleryError)
      setPhotoConfirm(null)
      return
    }
    for (const p of removedPaths) {
      await deletePostImage(p.replace(/^post-images\//, ''))
    }

    setPhotoBusy(false)
    setPhotoConfirm(null)
    setEditPhotoOpen(false)
    onPhotoChanged?.(
      nextPaths.length === 0
        ? 'Post photos removed'
        : `Post photos updated (${nextPaths.length} total)`
    )
  }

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
    onCommentAdded?.() // parent shows the "Comment added" toast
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
      id={`post-${post.id}`}
      aria-label={`Post by ${post.author_name}`}
      className={`scroll-mt-24 rounded-card border bg-white p-5 shadow-card transition ${
        highlighted
          ? 'border-primary ring-2 ring-primary/30'
          : 'border-primary-light/60'
      }`}
    >
      <div className="flex items-center gap-3">
        <Avatar
          name={post.author_name}
          url={post.avatar_url}
          colorIndex={post.author_name.length % 4}
        />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-ink">{post.author_name}</p>
          <p className="text-xs text-ink/50">{timeAgo(post.created_at)}</p>
        </div>
        {isAuthor && (
          <button
            type="button"
            aria-label="Edit photo"
            title="Edit photo"
            onClick={() => setEditPhotoOpen(true)}
            className="ml-auto flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-ink/40 transition hover:bg-primary-light/30 hover:text-primary"
          >
            <Camera size={16} />
          </button>
        )}
      </div>

      <p className="mt-3 text-sm leading-relaxed text-ink">{post.content}</p>

      {/* Attached photo: responsive width, capped height so tall phone
          photos don't dominate the card, lazy-loaded, with a graceful
          fallback if the browser can't decode it (HEIC on desktop). */}
      <PostImage post={post} />

      {/* Attached transaction: embedded summary card. The amount is shown
          only when the author didn't hide it; hidden posts keep the card
          layout but swap the amount for a lock pill. */}
      {post.transaction_id && (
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
              <span className="shrink-0 text-base font-bold text-ink">
                {post.amount != null && formatCurrency(Number(post.amount))}
              </span>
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
          {likeBusy ? (
            <Loader2 size={16} className="animate-spin" />
          ) : (
            <Heart size={16} fill={liked ? 'currentColor' : 'none'} />
          )}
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
              <Avatar
                name={comment.author_name}
                url={comment.avatar_url}
                colorIndex={comment.author_name.length % 4}
              />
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
              {commentBusy ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
            </button>
          </form>
        </div>
      )}

      {/* Author-only photo editing (Pass 2 #2). Save → green (or red when
          removing) confirm → loading covers upload + updatePost + the
          parent's feed refresh → toast. */}
      {isAuthor && (
        <>
          <EditPhotoModal
            open={editPhotoOpen}
            onClose={() => setEditPhotoOpen(false)}
            post={post}
            onSaveRequest={(change) => setPhotoConfirm(change)}
          />
          <ConfirmDialog
            open={!!photoConfirm}
            variant={photoConfirm?.removedPaths?.length > 0 ? 'danger' : 'positive'}
            title={
              photoConfirm?.removedPaths?.length > 0
                ? 'Update this post\u2019s photos?'
                : 'Update this post\u2019s photo?'
            }
            message={
              photoConfirm?.removedPaths?.length > 0
                ? `The marked photos will be removed from the post. This cannot be undone.${
                    photoConfirm?.files?.length
                      ? ` ${photoConfirm.files.length} new photo${photoConfirm.files.length === 1 ? '' : 's'} will be added.`
                      : ''
                  }`
                : 'New photos will be added to the post.'
            }
            confirmLabel="Save Photo"
            onConfirm={savePhotoChange}
            onClose={() => {
              if (!photoBusy) setPhotoConfirm(null)
            }}
            loading={photoBusy}
          />
          {photoError && (
            <p role="alert" className="mt-3 text-xs text-expense">
              {photoError.message}
            </p>
          )}
        </>
      )}
    </article>
  )
}

/** Composer modal shared by the desktop button and the mobile FAB.
    With `initial` (an existing post) it becomes the Edit form: fields
    prefilled, and the currently attached transaction is pinned at the
    top of the picker so it stays visible even outside the recent 5. */
function NewPostModal({
  open,
  onClose,
  onRequestConfirm,
  confirmingPost,
  onConfirmPost,
  onConfirmClose,
  posting,
  submitError,
  initial,
  transactions,
}) {
  const { profile } = useAuth()
  const [content, setContent] = useState(initial?.content ?? '')
  const [attachedId, setAttachedId] = useState(initial?.transaction_id ?? '')
  // New posts pre-tick "Hide the amount from friends" when the user has
  // Private Amounts by Default enabled (editing keeps the post's value).
  const [hideAmount, setHideAmount] = useState(
    initial ? (initial.hide_amount ?? false) : !!getPreferences(profile).private_amounts_by_default
  )
  const [txQuery, setTxQuery] = useState('')

  // Photo attachments: one entry per File with a preview object-URL. The
  // URLs are revoked on removal/unmount so the browser can free memory.
  const [photos, setPhotos] = useState([])
  const photosRef = useRef(photos)
  useEffect(() => {
    photosRef.current = photos
  }, [photos])
  // Photos from the attached transaction: URLs fetched when a transaction
  // is picked; the user chooses whether to include them in the post.
  const [txPhotos, setTxPhotos] = useState([])
  const [includeTxPhotos, setIncludeTxPhotos] = useState(true)
  const [photoError, setPhotoError] = useState(null)
  const galleryInputRef = useRef(null)
  const cameraInputRef = useRef(null)

  useEffect(() => {
    return () => {
      photosRef.current.forEach((p) => URL.revokeObjectURL(p.previewUrl))
    }
  }, [])

  function selectPhotos(fileList) {
    setPhotoError(null)
    const files = Array.from(fileList ?? [])
    if (files.length === 0) return
    const accepted = []
    let rejectedMessage = null
    for (const file of files) {
      if (!file.type || !file.type.startsWith('image/')) {
        rejectedMessage = 'Please choose image files (JPG, PNG, GIF or WebP).'
        continue
      }
      if (file.size > 10 * 1024 * 1024) {
        rejectedMessage = 'Each photo must be 10 MB or smaller.'
        continue
      }
      if (photos.length + accepted.length >= MAX_POST_PHOTOS) {
        rejectedMessage = `You can attach up to ${MAX_POST_PHOTOS} photos.`
        break
      }
      accepted.push({ file, previewUrl: URL.createObjectURL(file) })
    }
    if (accepted.length > 0) setPhotos((prev) => [...prev, ...accepted])
    if (rejectedMessage) setPhotoError(rejectedMessage)
    // Reset the hidden inputs so picking the same file again re-fires change
    if (galleryInputRef.current) galleryInputRef.current.value = ''
    if (cameraInputRef.current) cameraInputRef.current.value = ''
  }

  function removePhoto(index) {
    setPhotos((prev) => {
      URL.revokeObjectURL(prev[index].previewUrl)
      return prev.filter((_, i) => i !== index)
    })
    // Reset the hidden inputs so picking the same file again re-fires change
    if (galleryInputRef.current) galleryInputRef.current.value = ''
    if (cameraInputRef.current) cameraInputRef.current.value = ''
  }

  const editing = !!initial
  const MY_EXPENSES = transactions ?? []

  // Recent five by default; searching looks across ALL transactions so
  // older ones stay reachable.
  const attachOptions = txQuery.trim()
    ? MY_EXPENSES.filter(
        (t) =>
          (t.title ?? t.description ?? '')
            .toLowerCase()
            .includes(txQuery.trim().toLowerCase()) ||
          (t.description ?? '').toLowerCase().includes(txQuery.trim().toLowerCase()) ||
          t.category_name.toLowerCase().includes(txQuery.trim().toLowerCase()) ||
          t.account_name.toLowerCase().includes(txQuery.trim().toLowerCase())
      )
    : MY_EXPENSES.slice(0, RECENT_LIMIT)

  // The post's currently attached transaction, pinned above the options
  // during editing so it never silently disappears from the list.
  const attachedInitial = MY_EXPENSES.find((t) => t.id === initial?.transaction_id)
  const attached = MY_EXPENSES.find((t) => t.id === attachedId)

  // When a transaction gets attached, load its photos so the user can
  // choose to publish them with the post
  useEffect(() => {
    if (!attached) {
      Promise.resolve().then(() => setTxPhotos([]))
      return
    }
    let cancelled = false
    import('../../services/transactionPhotoService').then(({ getTransactionPhotos }) =>
      getTransactionPhotos(attached.id)
    ).then((rows) => {
      if (cancelled) return
      // Resolve signed URLs for the preview thumbnails
      Promise.all(
        rows.map((r) =>
          import('../../services/transactionPhotoService').then(({ getTransactionPhotoUrl }) =>
            getTransactionPhotoUrl(r.storage_path).then((url) => ({ id: r.id, url }))
          )
        )
      ).then((resolved) => {
        if (!cancelled) setTxPhotos(resolved.filter((r) => r.url))
      })
    })
    return () => {
      cancelled = true
    }
  }, [attached])

  async function submit(e) {
    e.preventDefault()
    if (!content.trim() || posting) return
    // TC-FD-05: confirm before publishing — the parent runs the upload
    // (if a photo is attached) + insert + feed refresh behind the
    // confirm dialog's loading spinner.
    onRequestConfirm({
      content: content.trim(),
      transactionId: attached?.id ?? null,
      hideAmount: !!attached && hideAmount,
      photos: photos.map((p) => p.file),
      includeTxPhotos: !!attached && includeTxPhotos,
      // Snapshot of the attached transaction's display fields (migration
      // 026) so friends can see them without touching private tables
      snapshot: attached
        ? {
            title: attached.title ?? attached.description ?? null,
            category: attached.category_name ?? null,
            merchant: attached.merchant ?? null,
            amount: attached.amount ?? null,
          }
        : null,
    })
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

        {/* Photo attachments: gallery picker (multi-select) or camera
            capture, with a thumbnail grid and per-photo Remove. Hidden
            inputs triggered by styled buttons (native file inputs can't
            be styled reliably). */}
        <div>
          <p id="post-photo-label" className="mb-1 text-sm font-medium text-ink/80">
            Add photos (optional, up to {MAX_POST_PHOTOS})
          </p>
          {photoError && (
            <p role="alert" className="mb-2 rounded-xl bg-expense/10 px-3 py-2 text-xs text-expense">
              {photoError}
            </p>
          )}
          {photos.length > 0 && (
            <ul
              aria-label="Photos to attach"
              className="mb-2 grid grid-cols-3 gap-2"
            >
              {photos.map((p, i) => (
                <li
                  key={p.previewUrl}
                  className="relative overflow-hidden rounded-xl border border-primary-light"
                >
                  <img
                    src={p.previewUrl}
                    alt={`Photo ${i + 1} to attach`}
                    className="aspect-square w-full object-cover"
                  />
                  <button
                    type="button"
                    aria-label={`Remove photo ${i + 1}`}
                    onClick={() => removePhoto(i)}
                    className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-ink/60 text-white backdrop-blur transition hover:bg-ink/80"
                  >
                    <X size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {photos.length < MAX_POST_PHOTOS && (
            <div className="flex gap-2">
              <Button
                type="button"
                variant="secondary"
                className="flex-1"
                onClick={() => galleryInputRef.current?.click()}
              >
                <ImagePlus size={16} />
                {photos.length > 0 ? 'Add from Gallery' : 'Gallery'}
              </Button>
              <Button
                type="button"
                variant="secondary"
                className="flex-1"
                onClick={() => cameraInputRef.current?.click()}
              >
                <Camera size={16} />
                {photos.length > 0 ? 'Take Another Photo' : 'Take Photo'}
              </Button>
            </div>
          )}
          {/* Hidden file inputs live outside the conditional so the refs
              stay valid whether or not previews are showing. */}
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
                        setHideAmount(
                          selected ? false : !!getPreferences(profile).private_amounts_by_default
                        )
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

        {attached && txPhotos.length > 0 && (
          <label className="flex items-center gap-2 rounded-xl bg-primary-light/20 px-3 py-2 text-sm text-ink/80">
            <input
              type="checkbox"
              checked={includeTxPhotos}
              onChange={(e) => setIncludeTxPhotos(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            <span className="min-w-0 flex-1">
              Include the transaction&apos;s photos
              <span className="block text-xs text-ink/50">
                {txPhotos.length} photo{txPhotos.length === 1 ? '' : 's'} attached to this transaction
              </span>
            </span>
            {/* Thumbnails preview */}
            <span className="flex shrink-0 gap-1">
              {txPhotos.slice(0, 3).map((p) => (
                <img
                  key={p.id}
                  src={p.url}
                  alt="Transaction photo"
                  className="h-10 w-10 rounded-lg border border-primary-light object-cover"
                />
              ))}
            </span>
          </label>
        )}

        <div className="flex gap-2 pt-1">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" className="flex-1" disabled={!content.trim() || posting}>
            {editing ? 'Save Changes' : 'Post'}
          </Button>
        </div>
      </form>

      {/* TC-FD-05: confirm publishing (green, positive). `loading` stays
          up until the insert AND the feed refresh finish. */}
      <ConfirmDialog
        open={confirmingPost}
        variant="positive"
        title={editing ? 'Save changes to this post?' : 'Publish this post?'}
        message={
          editing
            ? 'Your edited post will replace the current version.'
            : 'Your post will be visible to your friends in the Community feed.'
        }
        confirmLabel={editing ? 'Save Changes' : 'Post'}
        onConfirm={onConfirmPost}
        onClose={onConfirmClose}
        loading={posting}
      />
    </Modal>
  )
}

export default function Community() {
  const { user, profile, loading: authLoading } = useAuth()
  // Deep link from Profile ("Open in Community"): ?post=<id> scrolls that
  // post into view and highlights it for a few seconds.
  const [searchParams, setSearchParams] = useSearchParams()
  const highlightedPostId = searchParams.get('post')
  // Live feed: null = still loading, [] = loaded but empty.
  const [posts, setPosts] = useState(null)
  const [feedError, setFeedError] = useState(null)
  const [composerOpen, setComposerOpen] = useState(false)
  // The user's real expenses for the composer's attach picker.
  const [myExpenses, setMyExpenses] = useState([])
  // TC-FD-05: create-post confirmation + in-flight state + top toast.
  const [draft, setDraft] = useState(null) // payload awaiting confirmation
  const [posting, setPosting] = useState(false)
  const [composerError, setComposerError] = useState(null)
  const [toast, setToast] = useState(null)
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

  // Deep-linked post: once the feed has rendered, scroll it into view and
  // clear the ?post= param so a later manual visit doesn't re-highlight.
  useEffect(() => {
    if (!highlightedPostId || posts === null) return
    const el = document.getElementById(`post-${highlightedPostId}`)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      const timer = setTimeout(() => setSearchParams({}, { replace: true }), 4000)
      return () => clearTimeout(timer)
    }
    // Post not in the feed (e.g. friends-only visibility changed) — clean
    // the URL after a short wait so we don't loop waiting for it.
    const timer = setTimeout(() => setSearchParams({}, { replace: true }), 2500)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-run only when the feed or target changes
  }, [highlightedPostId, posts])

  // TC-FD-05: the composer hands over its draft; run on confirm. The
  // loading spinner covers the photo upload (if any) + createPost +
  // refreshFeed, so the new post is on screen the moment it ends. If the
  // insert fails after an upload, the orphaned file is best-effort
  // deleted and the composer keeps the caption + photo for retry.
  async function handleCreatePost() {
    setPosting(true)
    setComposerError(null)

    let imageUrl = null
    let firstPath = null
    const extraPaths = []
    const draftPhotos = draft.photos ?? (draft.photo ? [draft.photo] : [])
    for (const photoFile of draftPhotos) {
      const { data, error: uploadError } = await uploadPostImage(user.id, photoFile)
      // ANY upload failure (or a malformed result) aborts the publish —
      // a post with attached photos must NEVER be silently published
      // photoless. Already-uploaded files are cleaned up too.
      if (uploadError || !data?.publicUrl) {
        if (firstPath) await deletePostImage(firstPath)
        for (const p of extraPaths) await deletePostImage(p) // no orphan files
        if (data?.path) await deletePostImage(data.path)
        setPosting(false)
        setComposerError(uploadError ?? { message: 'Photo upload failed — please try again.' })
        setDraft(null)
        return
      }
      // First photo is the primary (image_url); the rest join the gallery.
      if (imageUrl === null) {
        imageUrl = data.publicUrl
        firstPath = data.path
      } else {
        extraPaths.push(data.path)
      }
    }

    // Include the attached transaction's photos (copied into post-images
    // so friends can view them — expense-photos files are private)
    let txPhotoUrls = []
    if (draft.includeTxPhotos && draft.transactionId) {
      try {
        txPhotoUrls = await copyTransactionPhotosToPost(draft.transactionId, user.id)
      } catch {
        /* non-fatal: post publishes without the transaction photos */
      }
    }

    // Photo split: a directly uploaded photo is the primary (imageUrl);
    // ALL transaction photos go into photoPaths for the gallery. If no
    // direct photo, the first copied URL serves as primary and the rest
    // as extras — no duplicates.
    const primaryUrl = imageUrl ?? txPhotoUrls[0] ?? null
    const extraUrls =
      imageUrl != null ? txPhotoUrls : txPhotoUrls.slice(1)
    // Directly uploaded photos beyond the first: raw storage paths must
    // carry the bucket prefix or the feed can't resolve them into signed
    // URLs (createPost derives 'post-images/' paths only from URLs).
    const directPaths =
      imageUrl != null ? extraPaths.map((p) => `post-images/${p}`) : []
    const { error } = await createPost(user.id, {
      content: draft.content,
      transactionId: draft.transactionId,
      hideAmount: draft.hideAmount,
      imageUrl: primaryUrl,
      photoPaths: [...directPaths, ...extraUrls],
      snapshot: draft.snapshot,
    })
    if (error) {
      if (firstPath) await deletePostImage(firstPath)
      for (const p of extraPaths) await deletePostImage(p) // no orphans
      setPosting(false)
      setComposerError(error) // draft stays in the modal for retry
      setDraft(null)
      return
    }
    // Feed refresh comes straight from the server, so the new post (and
    // its photo) render from DB truth immediately.
    await refreshFeed()
    setPosting(false)
    setDraft(null)
    setComposerOpen(false) // close the New Post modal too
    setToast({ message: 'Post shared successfully', tone: 'success' })
  }

  // Register the New Post composer as this page's mobile FAB action.
  useEffect(() => {
    if (!user) return
    fab?.setAction({
      label: 'New Post',
      content: (
        <NewPostModal
          onClose={() => setComposerOpen(false)}
          onRequestConfirm={setDraft}
          confirmingPost={!!draft}
          onConfirmPost={handleCreatePost}
          onConfirmClose={() => setDraft(null)}
          posting={posting}
          submitError={composerError}
          transactions={myExpenses}
        />
      ),
    })
    return () => fab?.setAction(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, myExpenses, draft, posting, composerError])

  const loggedIn = !authLoading && !!user
  const firstName = profile?.full_name?.split(' ')[0] ?? ME.full_name.split(' ')[0]

  return (
    <MainLayout title="Community">
      {toast && <Toast message={toast.message} tone={toast.tone} onClose={() => setToast(null)} />}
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
          <PostCard
            key={post.id}
            post={post}
            currentUserId={user?.id}
            highlighted={post.id === highlightedPostId}
            onCommentAdded={() => setToast({ message: 'Comment added', tone: 'success' })}
            onPhotoChanged={async (message) => {
              await refreshFeed()
              setToast({ message, tone: 'success' })
            }}
          />
        ))}

        <NewPostModal
          open={composerOpen}
          onClose={() => setComposerOpen(false)}
          onRequestConfirm={setDraft}
          confirmingPost={!!draft}
          onConfirmPost={handleCreatePost}
          onConfirmClose={() => setDraft(null)}
          posting={posting}
          submitError={composerError}
          transactions={myExpenses}
        />
      </div>
    </MainLayout>
  )
}
