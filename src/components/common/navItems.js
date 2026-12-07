// Navigation model shared across the shell.
//
// Each destination carries its custom duotone icon (navIcons.jsx) used in
// the desktop sidebar (icon beside the word) and the mobile bottom bar
// (icon only, word removed).
//
// PRIMARY_TABS: the four destinations in the mobile bottom tab bar.
// (Friends and Profile are reachable via the mobile drawer, the desktop
// sidebar, and the navbar avatar.)
import {
  DashboardIcon,
  ExpensesIcon,
  CommunityIcon,
  FriendsIcon,
  AnalyticsIcon,
  ProfileIcon,
} from '../icons/navIcons'

export const PRIMARY_TABS = [
  { to: '/', label: 'Dashboard', end: true, Icon: DashboardIcon },
  { to: '/expenses', label: 'Expenses', Icon: ExpensesIcon },
  { to: '/community', label: 'Community', Icon: CommunityIcon },
  { to: '/analytics', label: 'Analytics', Icon: AnalyticsIcon },
]

// All links shown in the desktop sidebar and the mobile drawer.
export const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', end: true, Icon: DashboardIcon },
  { to: '/expenses', label: 'Expenses', Icon: ExpensesIcon },
  { to: '/community', label: 'Community', Icon: CommunityIcon },
  { to: '/friends', label: 'Friends', Icon: FriendsIcon },
  { to: '/analytics', label: 'Analytics', Icon: AnalyticsIcon },
  { to: '/profile', label: 'Profile', Icon: ProfileIcon },
]

// The floating center button in the mobile bottom bar. Each page's main
// "create" action; hidden on read-only pages. `label` doubles as the
// modal title shown until the module phases implement the real forms.
export const FAB_ACTIONS = {
  '/': { label: 'Add Transaction' },
  '/expenses': { label: 'Add Transaction' },
  '/community': { label: 'New Post' },
  '/friends': { label: 'Add Friend' },
}
