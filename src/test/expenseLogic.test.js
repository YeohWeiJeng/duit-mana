import { describe, it, expect } from 'vitest'
import {
  validateTransaction,
  toTransactionRow,
  resolveTax,
} from '../services/expenseService'
import { computeBalances } from '../services/accountService'

describe('validateTransaction', () => {
  const base = {
    transaction_type: 'expense',
    amount: '12.50',
    title: 'Mamak lunch',
    category_id: '1',
    account_id: 'acct-1',
    to_account_id: '',
  }

  it('accepts a valid expense', () => {
    expect(validateTransaction(base)).toBeNull()
  })

  it('rejects zero, negative and non-numeric amounts', () => {
    expect(validateTransaction({ ...base, amount: '0' })).toMatch(/valid amount/)
    expect(validateTransaction({ ...base, amount: '-5' })).toMatch(/valid amount/)
    expect(validateTransaction({ ...base, amount: 'abc' })).toMatch(/valid amount/)
    expect(validateTransaction({ ...base, amount: '' })).toMatch(/valid amount/)
  })

  it('rejects a missing title', () => {
    expect(validateTransaction({ ...base, title: '' })).toMatch(/enter a title/)
    expect(validateTransaction({ ...base, title: '   ' })).toMatch(/enter a title/)
  })

  it('rejects a missing account', () => {
    expect(validateTransaction({ ...base, account_id: '' })).toMatch(/pick an account/)
  })

  it('requires a category for expense/income', () => {
    expect(validateTransaction({ ...base, category_id: '' })).toMatch(/category/)
    expect(
      validateTransaction({ ...base, transaction_type: 'income', category_id: '' })
    ).toMatch(/category/)
  })

  it('requires a destination account for transfers and forbids self-transfer', () => {
    const transfer = { ...base, transaction_type: 'transfer', category_id: '' }
    expect(validateTransaction(transfer)).toMatch(/transfer to/)
    expect(
      validateTransaction({ ...transfer, to_account_id: 'acct-1' })
    ).toMatch(/different account/)
    expect(
      validateTransaction({ ...transfer, to_account_id: 'acct-2' })
    ).toBeNull()
  })

  it('rejects invalid tax input', () => {
    expect(
      validateTransaction({ ...base, tax_mode: 'pct', tax_rate_pct: '120' })
    ).toMatch(/valid tax rate/)
    expect(
      validateTransaction({ ...base, tax_mode: 'pct', tax_rate_pct: 'abc' })
    ).toMatch(/valid tax rate/)
    expect(
      validateTransaction({ ...base, tax_mode: 'rm', tax_amount: '-1' })
    ).toMatch(/valid tax amount/)
    // Valid values pass
    expect(validateTransaction({ ...base, tax_mode: 'pct', tax_rate_pct: '16' })).toBeNull()
    expect(validateTransaction({ ...base, tax_mode: 'rm', tax_amount: '2.30' })).toBeNull()
  })
})

describe('resolveTax', () => {
  const base = { transaction_type: 'expense', amount: '100' }

  it('computes the RM tax from a percentage rate', () => {
    expect(resolveTax({ ...base, tax_mode: 'pct', tax_rate_pct: '16' })).toEqual({
      taxRate: 16,
      taxAmount: 16,
    })
  })

  it('passes through an exact RM tax amount', () => {
    expect(resolveTax({ ...base, tax_mode: 'rm', tax_amount: '2.30' })).toEqual({
      taxRate: null,
      taxAmount: 2.3,
    })
  })

  it('returns nulls when the tax input is empty or invalid', () => {
    expect(resolveTax({ ...base, tax_mode: 'pct', tax_rate_pct: '' })).toEqual({
      taxRate: null,
      taxAmount: null,
    })
    expect(resolveTax({ ...base, tax_mode: 'rm', tax_amount: '' })).toEqual({
      taxRate: null,
      taxAmount: null,
    })
    expect(resolveTax({ ...base, tax_mode: 'pct', tax_rate_pct: '-5' })).toEqual({
      taxRate: null,
      taxAmount: null,
    })
  })

  it('never applies tax to income or transfers', () => {
    expect(
      resolveTax({ transaction_type: 'income', amount: '100', tax_mode: 'pct', tax_rate_pct: '16' })
    ).toEqual({ taxRate: null, taxAmount: null })
    expect(
      resolveTax({ transaction_type: 'transfer', amount: '100', tax_mode: 'rm', tax_amount: '5' })
    ).toEqual({ taxRate: null, taxAmount: null })
  })
})

describe('toTransactionRow', () => {
  it('shapes an expense row: numeric amount, category set, no to_account', () => {
    const row = toTransactionRow({
      transaction_type: 'expense',
      amount: '12.5',
      category_id: '3',
      account_id: 'acct-1',
      title: '  Mamak lunch  ',
      date: '2026-12-05T13:00',
      merchant: 'Mamak Baiduri',
    })
    expect(row.amount).toBe('12.50')
    expect(row.category_id).toBe(3)
    expect(row.to_account_id).toBeNull()
    expect(row.title).toBe('Mamak lunch')
    expect(row.merchant).toBe('Mamak Baiduri')
    expect(new Date(row.transaction_date).toISOString()).toBeTruthy()
  })

  it('adds tax to the amount and stores the resolved tax columns', () => {
    const row = toTransactionRow({
      transaction_type: 'expense',
      amount: '100',
      tax_mode: 'pct',
      tax_rate_pct: '16',
      category_id: '3',
      account_id: 'acct-1',
      title: 'Groceries',
      date: '2026-12-05T13:00',
    })
    // Final amount = subtotal + tax
    expect(row.amount).toBe('116.00')
    expect(row.tax_rate_pct).toBe(16)
    expect(row.tax_amount).toBe(16)
  })

  it('stores the RM-mode tax and adds it to the amount', () => {
    const row = toTransactionRow({
      transaction_type: 'expense',
      amount: '100',
      tax_mode: 'rm',
      tax_amount: '2.30',
      category_id: '3',
      account_id: 'acct-1',
      title: 'Lunch',
      date: '2026-12-05T13:00',
    })
    expect(row.amount).toBe('102.30')
    expect(row.tax_rate_pct).toBeNull()
    expect(row.tax_amount).toBe(2.3)
  })

  it('leaves the amount and tax columns untouched when tax is empty', () => {
    const row = toTransactionRow({
      transaction_type: 'expense',
      amount: '12.50',
      tax_mode: 'pct',
      tax_rate_pct: '',
      tax_amount: '',
      category_id: '3',
      account_id: 'acct-1',
      title: 'Mamak lunch',
      date: '2026-12-05T13:00',
    })
    expect(row.amount).toBe('12.50')
    expect(row.tax_rate_pct).toBeNull()
    expect(row.tax_amount).toBeNull()
  })

  it('shapes a transfer row: no category, destination kept', () => {
    const row = toTransactionRow({
      transaction_type: 'transfer',
      amount: '100',
      category_id: '',
      account_id: 'acct-1',
      to_account_id: 'acct-2',
      title: 'Top up',
      date: '2026-12-05T13:00',
      merchant: '',
    })
    expect(row.category_id).toBeNull()
    expect(row.to_account_id).toBe('acct-2')
    expect(row.merchant).toBeNull()
  })
})

describe('computeBalances', () => {
  const accounts = [
    { id: 'cash', opening_balance: 120 },
    { id: 'bank', opening_balance: 1000 },
  ]

  it('starts from opening balances with no transactions', () => {
    expect(computeBalances(accounts, [])).toEqual({ cash: 120, bank: 1000 })
  })

  it('applies expenses, income and transfers over active transactions', () => {
    const txs = [
      { transaction_type: 'expense', amount: '8.50', account_id: 'cash' },
      { transaction_type: 'income', amount: '800.00', account_id: 'bank' },
      { transaction_type: 'transfer', amount: '100.00', account_id: 'cash', to_account_id: 'bank' },
    ]
    const result = computeBalances(accounts, txs)
    expect(result.cash).toBeCloseTo(120 - 8.5 - 100, 2)
    expect(result.bank).toBeCloseTo(1000 + 800 + 100, 2)
  })

  it('handles string amounts from numeric(12,2) columns', () => {
    const result = computeBalances(accounts, [
      { transaction_type: 'expense', amount: 7.25, account_id: 'cash' },
    ])
    expect(result.cash).toBeCloseTo(112.75, 2)
  })
})
