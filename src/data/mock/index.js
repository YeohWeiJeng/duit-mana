import transactions from './transactions.json'
import groups from './groups.json'
import posts from './posts.json'
import profile from './profile.json'
import notifications from './notifications.json'

/**
 * Demo data is normalised to "now" so period summaries (today / this week /
 * this month) always have something to show, no matter when the app runs.
 * The dates stay fixed only relative to each other, preserving ordering.
 */

function daysAgo(days, hour = 12, minute = 30) {
  const d = new Date()
  d.setDate(d.getDate() - days)
  d.setHours(hour, minute, 0, 0)
  return d.toISOString()
}

export const mockProfile = profile

export const mockTransactions = transactions.map((tx) => {
  const { _days_ago, _hour, _minute, ...rest } = tx
  return {
    ...rest,
    transaction_date: daysAgo(_days_ago ?? 0, _hour ?? 12, _minute ?? 30),
    created_at: daysAgo(_days_ago ?? 0, _hour ?? 12, (_minute ?? 30) + 5),
  }
})

export const mockGroups = groups.map((group) => ({
  ...group,
  expenses: group.expenses.map(({ _days_ago, ...expense }) => ({
    ...expense,
    date: daysAgo(_days_ago ?? 0),
  })),
  repayments: group.repayments.map(({ _days_ago, ...repayment }) => ({
    ...repayment,
    date: daysAgo(_days_ago ?? 0),
  })),
}))

export const mockNotifications = notifications.map((n, index) => ({
  ...n,
  created_at: daysAgo(index === 0 ? 0 : index * 2, 9),
}))

// Posts are hours/days old so the feed looks fresh. _days_ago supported
// for posts that should be older (my-post seeds span weeks).
export const mockPosts = posts.map((post) => {
  const { _days_ago, _hour, _minute, ...rest } = post
  return {
    ...rest,
    created_at: daysAgo(_days_ago ?? 0, _hour ?? 12, _minute ?? 30),
  }
})
