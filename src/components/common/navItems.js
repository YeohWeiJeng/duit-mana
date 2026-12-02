// Primary navigation shared by the desktop sidebar and the mobile bottom
// tab bar. `mobile: true` items appear in the bottom tab bar; the rest are
// desktop-sidebar-only (mobile reaches them from the profile screen).
export const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', end: true, mobile: true },
  { to: '/expenses', label: 'Expenses', mobile: true },
  { to: '/groups', label: 'Groups', mobile: true },
  { to: '/community', label: 'Community', mobile: true },
  { to: '/friends', label: 'Friends', mobile: true },
  { to: '/analytics', label: 'Analytics' },
  { to: '/profile', label: 'Profile' },
]
