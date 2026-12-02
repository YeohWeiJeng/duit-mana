/**
 * Demo post store — module-level mutable state shared by the Community
 * feed and the Profile "My Posts" section, so created/edited/deleted
 * posts survive navigation between pages within a session. The backend
 * phase replaces every exported function with a Supabase query; pages
 * otherwise stay unchanged.
 *
 * Model mirrors the recommended posts schema (DATABASE_STRUCTURE_PLAN.md
 * §9): author_id + author-owned edit/delete. `amount` is kept only on
 * rows that actually carry a transaction (Phase 5 cleanup rule).
 */
import { mockPosts as seedPosts } from './index'
import { mockProfile } from './index'

export const MY_ID = mockProfile[0].id
export const MY_NAME = mockProfile[0].full_name

let posts = seedPosts
const listeners = new Set()

function notify() {
  for (const listener of listeners) listener(posts)
}

export function getPosts() {
  return posts
}

export function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Adds a post authored by the current user (Community composer). */
export function addPost({ content, transactionId = null, hideAmount = false, amount = null }) {
  const post = {
    id: `post-demo-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    author_id: MY_ID,
    author_name: MY_NAME,
    content,
    transaction_id: transactionId,
    hide_amount: hideAmount,
    amount: transactionId ? amount : null,
    like_count: 0,
    comment_count: 0,
    comments: [],
    created_at: new Date().toISOString(),
  }
  posts = [post, ...posts]
  notify()
  return post
}

/** Author-only edit: content, attachment and privacy flag. */
export function updatePost(postId, { content, transactionId, hideAmount, amount }) {
  posts = posts.map((p) =>
    p.id === postId && p.author_id === MY_ID
      ? {
          ...p,
          content,
          transaction_id: transactionId,
          hide_amount: hideAmount,
          amount: transactionId ? amount : null,
        }
      : p
  )
  notify()
  return posts.find((p) => p.id === postId)
}

/** Author-only delete (demo: no ownership error needed — only my posts
    expose edit/delete affordances). */
export function deletePost(postId) {
  posts = posts.filter((p) => !(p.id === postId && p.author_id === MY_ID))
  notify()
}

export function myPosts() {
  return posts.filter((p) => p.author_id === MY_ID)
}
