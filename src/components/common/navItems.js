// Navigation model shared across the shell.
//
// PRIMARY_TABS: the four destinations in the mobile bottom tab bar.
// (Friends, Analytics and Profile are reachable via the mobile drawer,
// the desktop sidebar, and the navbar avatar.)
export const PRIMARY_TABS = [
  { to: '/', label: 'Dashboard', end: true },
  { to: '/expenses', label: 'Expenses' },
  { to: '/groups', label: 'Groups' },
  { to: '/community', label: 'Community' },
]

// All links shown in the desktop sidebar and the mobile drawer.
export const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', end: true },
  { to: '/expenses', label: 'Expenses' },
  { to: '/groups', label: 'Groups' },
  { to: '/community', label: 'Community' },
  { to: '/friends', label: 'Friends' },
  { to: '/analytics', label: 'Analytics' },
  { to: '/profile', label: 'Profile' },
]

// The floating center button in the mobile bottom bar. Each page's main
// "create" action; hidden on read-only pages. `label` doubles as the
// modal title shown until the module phases implement the real forms.
export const FAB_ACTIONS = {
  '/': { label: 'Add Transaction' },
  '/expenses': { label: 'Add Transaction' },
  '/groups': { label: 'Create Group' },
  '/community': { label: 'New Post' },
  '/friends': { label: 'Add Friend' },
}
