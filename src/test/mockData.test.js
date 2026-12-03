import { describe, it, expect } from 'vitest'
import profile from '../data/mock/profile.json'
import accounts from '../data/mock/accounts.json'
import categories from '../data/mock/categories.json'
import transactions from '../data/mock/transactions.json'
import friends from '../data/mock/friends.json'
import posts from '../data/mock/posts.json'
import groups from '../data/mock/groups.json'
import notifications from '../data/mock/notifications.json'

// Guards the mock data that every page will render during the UI phase.
// If a field name changes here, the pages depending on it break silently —
// these tests make that failure loud before it reaches the browser.
describe('mock data files', () => {
  it('profile.json matches the profiles table columns', () => {
    expect(profile).toHaveLength(1)
    expect(profile[0]).toHaveProperty('id')
    expect(profile[0]).toHaveProperty('full_name')
    expect(profile[0]).toHaveProperty('avatar_url')
    expect(profile[0]).toHaveProperty('created_at')
  })

  it('accounts.json rows have user ownership and opening balance', () => {
    expect(accounts.length).toBeGreaterThan(0)
    for (const account of accounts) {
      expect(account).toHaveProperty('id')
      expect(account).toHaveProperty('user_id')
      expect(account).toHaveProperty('name')
      expect(account).toHaveProperty('account_type')
      expect(account).toHaveProperty('opening_balance')
    }
  })

  it('categories.json has ids, names and transaction types', () => {
    expect(categories.length).toBeGreaterThan(0)
    for (const category of categories) {
      expect(category).toHaveProperty('id')
      expect(category).toHaveProperty('name')
      expect(['expense', 'income']).toContain(category.transaction_type)
    }
  })

  it('transactions.json uses valid types and references existing mock rows', () => {
    expect(transactions.length).toBeGreaterThan(0)
    const accountIds = new Set(accounts.map((a) => a.id))
    const categoryIds = new Set(categories.map((c) => c.id))
    for (const tx of transactions) {
      expect(['expense', 'income', 'transfer']).toContain(tx.transaction_type)
      expect(tx).toHaveProperty('amount')
      if (tx.transaction_type === 'transfer') {
        expect(tx).toHaveProperty('from_account_id')
        expect(tx).toHaveProperty('to_account_id')
        expect(accountIds).toContain(tx.from_account_id)
        expect(accountIds).toContain(tx.to_account_id)
      } else {
        expect(accountIds).toContain(tx.account_id)
      }
      if (tx.category_id !== null) {
        expect(categoryIds).toContain(tx.category_id)
      }
    }
  })

  it('friends.json has accepted and pending states', () => {
    expect(friends.length).toBeGreaterThan(0)
    for (const friend of friends) {
      expect(friend).toHaveProperty('friend_id')
      expect(friend).toHaveProperty('full_name')
      expect(['accepted', 'pending_incoming', 'pending_outgoing']).toContain(
        friend.status
      )
    }
  })

  it('posts.json supports hidden-amount privacy flag', () => {
    expect(posts.length).toBeGreaterThan(0)
    for (const post of posts) {
      expect(post).toHaveProperty('id')
      expect(post).toHaveProperty('author_name')
      expect(typeof post.hide_amount).toBe('boolean')
      if (!post.hide_amount && post.transaction_id) {
        expect(post).toHaveProperty('amount')
      }
    }
  })

  it('groups.json members, expenses and repayments are consistent', () => {
    expect(groups.length).toBeGreaterThan(0)
    for (const group of groups) {
      expect(group).toHaveProperty('id')
      expect(group.members.length).toBeGreaterThan(0)
      const memberIds = new Set(group.members.map((m) => m.user_id))
      for (const expense of group.expenses) {
        expect(memberIds).toContain(expense.payer_id)
        expect(expense.splits.length).toBeGreaterThan(0)
      }
      for (const repayment of group.repayments) {
        expect(memberIds).toContain(repayment.from_id)
        expect(memberIds).toContain(repayment.to_id)
      }
    }
  })

  it('notifications.json rows are well formed', () => {
    expect(notifications.length).toBeGreaterThan(0)
    for (const n of notifications) {
      expect(n).toHaveProperty('id')
      expect(n).toHaveProperty('message')
      expect(typeof n.is_read).toBe('boolean')
    }
  })
})
