import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Routes, Route } from 'react-router-dom'

vi.mock('../lib/supabaseClient', () => ({
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({
        data: { session: { user: { id: MY_USER_ID } } },
      }),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      signOut: vi.fn(),
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: MY_USER_ID } } }),
    },
    from: vi.fn(() => {
      const builder = {}
      const promise = Promise.resolve({ data: [], error: null })
      for (const m of ['select', 'eq', 'in', 'order', 'insert', 'update', 'delete', 'single', 'maybeSingle']) {
        builder[m] = vi.fn(() => builder)
      }
      builder.then = promise.then.bind(promise)
      return builder
    }),
  },
}))

import { AuthProvider } from '../contexts/AuthContext'
import { FabProvider } from '../components/common/FabContext'
import Groups from '../pages/groups/Groups'
import GroupDetails from '../pages/groups/GroupDetails'
import Dashboard from '../pages/dashboard/Dashboard'

// Member row ids (group_members rows)
const ME_MEMBER = 'm-me'
const WJ_MEMBER = 'm-wj'
const PRIYA_MEMBER = 'm-priya'
const GROUP_1 = '44444444-0000-4000-8000-000000000001'

const FRIENDS = [
  { user_id: 'u-wj', full_name: 'Wei Jeng' },
  { user_id: 'u-priya', full_name: 'Priya Raman' },
]

const MY_GROUPS = [
  {
    id: GROUP_1,
    name: 'Frenz Dinner Club',
    description: 'Monthly dinners',
    owner_id: MY_USER_ID,
    status: 'active',
    members: [
      { id: ME_MEMBER, group_id: GROUP_1, user_id: MY_USER_ID, display_name: 'Shou Xian', is_external: false, role: 'owner', status: 'active', net_balance: '-10.00' },
      { id: WJ_MEMBER, group_id: GROUP_1, user_id: 'u-wj', display_name: 'Wei Jeng', is_external: false, role: 'member', status: 'active', net_balance: '10.00' },
    ],
    expenses: [],
    repayments: [],
  },
]

const GROUP_DETAIL = {
  id: GROUP_1,
  name: 'Frenz Dinner Club',
  description: 'Monthly dinners',
  owner_id: MY_USER_ID,
  status: 'active',
  members: MY_GROUPS[0].members,
  expenses: [
    {
      id: 'e1',
      payer_id: WJ_MEMBER,
      payer_name: 'Wei Jeng',
      description: 'Dinner at Restaurant Teoheng',
      amount: '120.00',
      split_mode: 'equal',
      date: new Date(Date.now() - 86400000).toISOString(),
      splits: [
        { member_id: ME_MEMBER, user_id: MY_USER_ID, full_name: 'Shou Xian', amount: '60.00' },
        { member_id: WJ_MEMBER, user_id: 'u-wj', full_name: 'Wei Jeng', amount: '60.00' },
      ],
    },
  ],
  repayments: [
    {
      id: 'r1',
      from_id: ME_MEMBER,
      from_name: 'Shou Xian',
      to_id: WJ_MEMBER,
      to_name: 'Wei Jeng',
      amount: '10.00',
      date: new Date().toISOString(),
    },
  ],
}

const { MY_USER_ID, getMyGroups, getGroupDetail, getFriendOptions, addGroupExpense, addRepayment, deleteGroupExpense, closeGroup, reactivateGroup, addMembers, removeMember, createGroup, inviteMember, cancelInvitation } =
  vi.hoisted(() => ({
    MY_USER_ID: 'a1b2c3d4-0001-4000-8000-000000000001',
    getMyGroups: vi.fn(),
    getGroupDetail: vi.fn(),
    getFriendOptions: vi.fn(),
    addGroupExpense: vi.fn(),
    addRepayment: vi.fn(),
    deleteGroupExpense: vi.fn(),
    closeGroup: vi.fn(),
    reactivateGroup: vi.fn(),
    addMembers: vi.fn(),
    removeMember: vi.fn(),
    createGroup: vi.fn(),
    inviteMember: vi.fn(),
    cancelInvitation: vi.fn(),
  }))

vi.mock('../services/accountService', () => ({
  getAccounts: vi.fn(async () => [
    { id: 'acct-1', name: 'Cash' },
    { id: 'acct-2', name: 'Maybank' },
  ]),
}))
vi.mock('../services/expenseService', async (importOriginal) => ({
  ...(await importOriginal()),
  getCategories: vi.fn(async () => [
    { id: 1, name: 'Food & Drinks', transaction_type: 'expense' },
    { id: 2, name: 'Transport', transaction_type: 'expense' },
  ]),
}))
vi.mock('../services/groupService', async (importOriginal) => ({
  ...(await importOriginal()),
  getMyGroups,
  getGroupDetail,
  getFriendOptions,
  addGroupExpense,
  addRepayment,
  deleteGroupExpense,
  closeGroup,
  reactivateGroup,
  addMembers,
  removeMember,
  createGroup,
  inviteMember,
  cancelInvitation,
}))

beforeEach(() => {
  getMyGroups.mockReset().mockResolvedValue(MY_GROUPS)
  getGroupDetail.mockReset().mockResolvedValue(GROUP_DETAIL)
  getFriendOptions.mockReset().mockResolvedValue(FRIENDS)
  addGroupExpense.mockReset().mockResolvedValue({})
  addRepayment.mockReset().mockResolvedValue({})
  deleteGroupExpense.mockReset().mockResolvedValue()
  closeGroup.mockReset().mockResolvedValue({ ok: true })
  reactivateGroup.mockReset().mockResolvedValue({ ok: true })
  addMembers.mockReset().mockResolvedValue()
  removeMember.mockReset().mockResolvedValue()
  inviteMember.mockReset().mockResolvedValue()
  cancelInvitation.mockReset().mockResolvedValue()
  createGroup.mockReset().mockResolvedValue({ id: 'new-group', name: 'Test Trip' })
})

function withProviders(ui, initialEntries = ['/groups']) {
  return (
    <MemoryRouter initialEntries={initialEntries}>
      <AuthProvider>
        <FabProvider>
          <Routes>
            <Route path="/groups" element={ui} />
            <Route path="/groups/:id" element={<GroupDetails />} />
            <Route path="/" element={<Dashboard />} />
          </Routes>
        </FabProvider>
      </AuthProvider>
    </MemoryRouter>
  )
}

describe('Groups list', () => {
  it('renders group cards with my balance and settlement hint', async () => {
    render(withProviders(<Groups />))

    expect(await screen.findByText('Frenz Dinner Club')).toBeInTheDocument()
    expect(
      screen.getAllByText((_, el) => el?.textContent === '−RM 10.00').length
    ).toBeGreaterThan(0)
    expect(screen.getByText(/pays wei jeng/i)).toBeInTheDocument()
  })

  it('searches groups by name and filters by status', async () => {
    const user = userEvent.setup()
    render(withProviders(<Groups />))
    await screen.findByText('Frenz Dinner Club')

    await user.type(screen.getByLabelText('Search groups'), 'frenz')
    expect(screen.getByText('Frenz Dinner Club')).toBeInTheDocument()

    await user.clear(screen.getByLabelText('Search groups'))
    await user.click(screen.getByRole('tab', { name: 'Closed' }))
    expect(screen.queryByText('Frenz Dinner Club')).not.toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'Active' }))
    expect(screen.getByText('Frenz Dinner Club')).toBeInTheDocument()
  })

  it('creates a group with a friend and an external member', async () => {
    const user = userEvent.setup()
    render(withProviders(<Groups />))
    await screen.findByText('Frenz Dinner Club')

    await user.click(screen.getAllByRole('button', { name: /create group/i })[0])
    const dialog = screen.getByRole('dialog', { name: 'Create Group' })

    await user.click(within(dialog).getByRole('button', { name: 'Create Group' }))
    expect(screen.getByRole('alert')).toHaveTextContent(/give the group a name/i)

    await user.type(within(dialog).getByLabelText('Group name'), 'Test Trip')
    await user.click(within(dialog).getByRole('button', { name: 'Create Group' }))
    expect(screen.getByRole('alert')).toHaveTextContent(/at least one friend or add a guest/i)

    await user.click(within(dialog).getByRole('button', { name: /wei jeng/i }))
    await user.type(within(dialog).getByLabelText(/not using the app/i), 'Ah Chong')

    // After creation the page reloads — include the new group. Friends
    // are INVITED (they accept later); external guests join directly.
    getMyGroups.mockResolvedValue([
      { id: 'new-group', name: 'Test Trip', description: '', owner_id: MY_USER_ID, status: 'active', members: [], expenses: [], repayments: [] },
      ...MY_GROUPS,
    ])
    await user.click(within(dialog).getByRole('button', { name: 'Create Group' }))
    expect(createGroup).toHaveBeenCalledWith(
      'Test Trip',
      '',
      { users: [{ user_id: 'u-wj', full_name: 'Wei Jeng' }], externalNames: ['Ah Chong'] }
    )
    await waitFor(() =>
      expect(screen.getByText('Test Trip')).toBeInTheDocument()
    )
  })
})

describe('GroupDetails', () => {
  it('shows members, expenses, who-owes-whom and repayments', async () => {
    render(withProviders(<GroupDetails />, [`/groups/${GROUP_1}`]))

    expect(await screen.findByText('Dinner at Restaurant Teoheng')).toBeInTheDocument()
    expect(screen.getByText(/members \(2\)/i)).toBeInTheDocument()
    expect(screen.getByText(/who owes whom/i)).toBeInTheDocument()
    expect(screen.getAllByText(/you paid wei jeng/i).length).toBeGreaterThan(0)
  })

  it('adds an item-based expense: member amounts = their item sums', async () => {
    const user = userEvent.setup()
    render(withProviders(<GroupDetails />, [`/groups/${GROUP_1}`]))
    await screen.findByText('Dinner at Restaurant Teoheng')

    await user.click(screen.getAllByRole('button', { name: /add expense/i })[0])
    const dialog = screen.getByRole('dialog', { name: 'Add Group Expense' })

    await user.type(within(dialog).getByLabelText('Title'), 'Taxi back')
    await user.selectOptions(
      within(dialog).getByLabelText('Category'),
      within(dialog).getByRole('option', { name: 'Food & Drinks' }).value
    )
    await user.click(within(dialog).getByRole('tab', { name: 'Per-member items' }))

    // My items: two entries
    await user.click(within(dialog).getByRole('button', { name: /add what you ate/i }))
    await user.type(within(dialog).getByLabelText('Item 1 name for You'), 'Nasi lemak')
    await user.type(within(dialog).getByLabelText('Item 1 price for You'), '8')
    await user.click(within(dialog).getByRole('button', { name: /another item/i }))
    await user.type(within(dialog).getByLabelText('Item 2 name for You'), 'Teh tarik')
    await user.type(within(dialog).getByLabelText('Item 2 price for You'), '3')

    // Wei Jeng's items
    await user.click(within(dialog).getByRole('button', { name: /add what wei jeng ate/i }))
    await user.type(within(dialog).getByLabelText('Item 1 name for Wei Jeng'), 'Roti canai')
    await user.type(within(dialog).getByLabelText('Item 1 price for Wei Jeng'), '6')

    await user.click(within(dialog).getByRole('button', { name: 'Add Expense' }))

    await waitFor(() => expect(addGroupExpense).toHaveBeenCalled())
    const call = addGroupExpense.mock.calls[0]
    expect(call[0]).toBe(GROUP_1)
    expect(call[1].title).toBe('Taxi back')
    // My member sums to 11 (8+3); Wei Jeng 6
    const mine = call[1].members.find((mm) => mm.member_id === ME_MEMBER)
    const wjs = call[1].members.find((mm) => mm.member_id === WJ_MEMBER)
    expect(mine.items).toHaveLength(2)
    expect(wjs.items).toHaveLength(1)
    expect(Number(wjs.items[0].price)).toBe(6)
  })

  it('deletes an expense only after confirmation', async () => {
    const user = userEvent.setup()
    render(withProviders(<GroupDetails />, [`/groups/${GROUP_1}`]))
    await screen.findByText('Dinner at Restaurant Teoheng')

    await user.click(screen.getByLabelText('Delete expense Dinner at Restaurant Teoheng'))
    const dialog = screen.getByRole('alertdialog')
    expect(within(dialog).getByText(/will be removed and everyone's balance/i)).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Delete Expense' }))
    await waitFor(() => expect(deleteGroupExpense).toHaveBeenCalledWith('e1'))
  })

  it('blocks closing an unsettled group', async () => {
    render(withProviders(<GroupDetails />, [`/groups/${GROUP_1}`]))
    await screen.findByText('Dinner at Restaurant Teoheng')

    expect(screen.getByRole('button', { name: /close group/i })).toBeDisabled()
    expect(screen.getByText(/settle all balances first/i)).toBeInTheDocument()
  })

  it('owner closes a settled group and reactivates it', async () => {
    const user = userEvent.setup()
    // Settled detail view (zero balances)
    const settled = {
      ...GROUP_DETAIL,
      members: GROUP_DETAIL.members.map((m) => ({ ...m, net_balance: '0.00' })),
      expenses: [],
      repayments: [],
    }
    getGroupDetail.mockResolvedValue(settled)
    render(withProviders(<GroupDetails />, [`/groups/${GROUP_1}`]))
    await screen.findByText(/done with this group/i)
    // After close + reload, the group comes back closed
    getGroupDetail.mockResolvedValue({ ...settled, status: 'closed' })

    const closeButton = screen.getByRole('button', { name: /close group/i })
    expect(closeButton).toBeEnabled()
    await user.click(closeButton)
    const confirmDialog = screen.getByRole('alertdialog')
    expect(within(confirmDialog).getByText(/becomes read-only/i)).toBeInTheDocument()
    await user.click(within(confirmDialog).getByRole('button', { name: 'Close Group' }))

    await waitFor(() => expect(closeGroup).toHaveBeenCalledWith(GROUP_1))
    // Both the closed banner and the lifecycle card mention the closed state
    await screen.findByText(/history is read-only/i)
    expect(screen.getByRole('button', { name: /reactivate group/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /add$/i })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /reactivate group/i })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /reactivate group/i }))
    expect(reactivateGroup).toHaveBeenCalledWith(GROUP_1)
  })

  it('invites a friend and adds external guests via the modal', async () => {
    const user = userEvent.setup()
    render(withProviders(<GroupDetails />, [`/groups/${GROUP_1}`]))
    await screen.findByText('Dinner at Restaurant Teoheng')

    await user.click(screen.getByRole('button', { name: /add$/i }))
    const dialog = screen.getByRole('dialog', { name: 'Invite Members' })

    // Inviting a friend sends a group_invitations row (they accept later)
    await user.click(within(dialog).getByRole('button', { name: 'Invite' }))
    await waitFor(() =>
      expect(inviteMember).toHaveBeenCalledWith(GROUP_1, 'u-priya')
    )

    // External guests are added directly by name
    await user.type(within(dialog).getByLabelText(/not using the app/i), 'Ah Chong')
    await user.click(within(dialog).getByRole('button', { name: 'Add Guests' }))
    await waitFor(() =>
      expect(addMembers).toHaveBeenCalledWith(GROUP_1, {
        externalNames: ['Ah Chong'],
      })
    )
  })

  it('records a repayment from the who-owes-whom panel', async () => {
    const user = userEvent.setup()
    render(withProviders(<GroupDetails />, [`/groups/${GROUP_1}`]))
    await screen.findByText('Dinner at Restaurant Teoheng')

    await user.click(screen.getByRole('button', { name: /record a repayment/i }))
    const dialog = screen.getByRole('dialog', { name: 'Record Repayment' })

    // Owner view: both From and To are selectable (the owner declares
    // who paid whom). A member view would lock From to themselves.
    const fromSelect = within(dialog).getByLabelText(/from \(who paid back\)/i)
    await user.selectOptions(
      fromSelect,
      within(fromSelect).getByRole('option', { name: 'You' }).value
    )
    const toSelect = within(dialog).getByLabelText(/to \(who received the payment\)/i)
    await user.selectOptions(
      toSelect,
      within(toSelect).getByRole('option', { name: 'Wei Jeng' }).value
    )
    await user.type(within(dialog).getByLabelText('Amount (RM)'), '5')
    await user.click(within(dialog).getByRole('button', { name: 'Record Repayment' }))

    await waitFor(() =>
      expect(addRepayment).toHaveBeenCalledWith(
        GROUP_1,
        expect.objectContaining({
          fromMemberId: ME_MEMBER,
          toMemberId: WJ_MEMBER,
          amount: 5,
        })
      )
    )
  })
})

describe('Dashboard group debts', () => {
  it('renders group debts from the analytics service, not the mock store', async () => {
    render(withProviders(<Dashboard />, ['/']))

    expect(await screen.findByText('Spent Today')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /group debts/i })).toBeInTheDocument()
    expect(screen.queryByText(/Frenz Dinner Club/)).not.toBeInTheDocument()
  })
})
