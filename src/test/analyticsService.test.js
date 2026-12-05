import { describe, it, expect, vi } from 'vitest'

vi.mock('../lib/supabaseClient', () => ({
  supabase: {
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'user-amy' } } }),
    },
    from: vi.fn(),
  },
}))

import { supabase } from '../lib/supabaseClient'
import { getTransactions, getAccountsWithBalances, getMyGroupBalances } from '../services/analyticsService'

/** Builds a chainable query builder resolving with the given rows. */
function fromMock(rows) {
  const builder = {
    select: vi.fn(() => builder),
    eq: vi.fn(() => builder),
    order: vi.fn(() => builder),
    then(resolve) {
      resolve({ data: rows, error: null })
    },
  }
  return builder
}

describe('analyticsService', () => {
  it('flattens embedded category/account names onto transactions', async () => {
    const rows = [
      {
        id: 'tx-1', transaction_type: 'expense', amount: '8.50',
        category_id: 1, account_id: 'a1', to_account_id: null,
        category: { name: 'Food & Drinks' },
        account: { name: 'Cash', account_type: 'cash' },
        to_account: null,
      },
      {
        id: 'tx-2', transaction_type: 'transfer', amount: '100.00',
        category_id: null, account_id: 'a1', to_account_id: 'a3',
        category: null,
        account: { name: 'Cash', account_type: 'cash' },
        to_account: { name: 'Maybank' },
      },
    ]
    supabase.from.mockReturnValue(fromMock(rows))

    const result = await getTransactions()

    expect(result).toHaveLength(2)
    expect(result[0].category_name).toBe('Food & Drinks')
    expect(result[0].account_name).toBe('Cash')
    expect(result[0].account_type).toBe('cash')
    expect(result[0].to_account_name).toBeNull()
    expect(result[1].to_account_name).toBe('Maybank')
    expect(result[1].category_name).toBeNull()
    // Original fields preserved (pages Number() amounts themselves)
    expect(result[0].amount).toBe('8.50')
  })

  it('keeps transactions whose embeds come back null', async () => {
    const rows = [
      {
        id: 'tx-3', transaction_type: 'expense', amount: '5.00',
        category: null, account: null, to_account: null,
      },
    ]
    supabase.from.mockReturnValue(fromMock(rows))

    const [tx] = await getTransactions()

    expect(tx.category_name).toBeNull()
    expect(tx.account_name).toBeNull()
    expect(tx.account_type).toBeNull()
    expect(tx.to_account_name).toBeNull()
  })

  it('returns accounts rows untouched (pages derive balances)', async () => {
    const rows = [
      { id: 'a1', name: 'Cash', opening_balance: '150.00', account_type: 'cash' },
    ]
    supabase.from.mockReturnValue(fromMock(rows))

    const accounts = await getAccountsWithBalances()

    expect(accounts).toEqual(rows)
  })

  it('maps the balances view rows to flat group-balance objects', async () => {
    const rows = [
      {
        member_id: 'm1', group_id: 'g1', user_id: 'user-amy',
        display_name: 'Shou Xian', is_external: false, net_balance: '-26.50',
        group: { id: 'g1', name: 'FYP Group 4', status: 'active' },
      },
      {
        member_id: 'm2', group_id: 'g2', user_id: 'user-amy',
        display_name: 'Shou Xian', is_external: false, net_balance: '10.00',
        group: { id: 'g2', name: 'Dinner Club', status: 'closed' },
      },
      { member_id: 'm3', group_id: 'g3', user_id: 'user-amy', group: null },
    ]
    supabase.from.mockReturnValue(fromMock(rows))

    const balances = await getMyGroupBalances()

    // The orphaned membership (group row missing) is dropped
    expect(balances).toHaveLength(2)
    expect(balances[0]).toEqual({
      member_id: 'm1', group_id: 'g1', group_name: 'FYP Group 4',
      group_status: 'active', net_balance: '-26.50',
    })
    expect(balances[1].group_status).toBe('closed')
  })

  it('returns an empty list when not logged in', async () => {
    supabase.auth.getUser.mockResolvedValueOnce({ data: { user: null } })

    expect(await getMyGroupBalances()).toEqual([])
  })
})
