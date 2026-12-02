import { cloneElement, useContext, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { LogOut, Plus, Wallet, X } from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import Modal from './Modal'
import { FabContext } from './FabContext'
import { NAV_ITEMS, PRIMARY_TABS, FAB_ACTIONS } from './navItems'

const activeClass =
  'bg-white text-primary shadow-[0_4px_12px_rgba(17,17,17,0.15)]'
const inactiveClass = 'text-white/70 hover:bg-white/10 hover:text-white'

/** Desktop: indigo icon rail (narrow) / full sidebar (wide) with all links. */
export function DesktopSidebar() {
  const { logout } = useAuth()
  const navigate = useNavigate()

  async function onLogout() {
    await logout()
    navigate('/login')
  }

  return (
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-20 flex-col items-center bg-primary py-6 md:flex lg:w-60 lg:items-stretch lg:px-4">
      <NavLink to="/" className="mb-8 flex items-center justify-center gap-3 lg:justify-start lg:px-2">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/15">
          <Wallet className="h-6 w-6 text-white" />
        </div>
        <span className="hidden text-lg font-bold text-white lg:block">
          Duit Mana?
        </span>
      </NavLink>

      <nav aria-label="Main navigation" className="flex flex-1 flex-col gap-2">
        {NAV_ITEMS.map(({ to, label, end, Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `flex items-center justify-center gap-3 rounded-2xl px-3 py-3 text-sm font-medium transition lg:justify-start ${
                isActive ? activeClass : inactiveClass
              }`
            }
          >
            {/* Custom duotone icon beside the word (word hidden on the
                narrow rail, shown on the wide sidebar) */}
            <Icon size={20} className="shrink-0" />
            <span className="hidden lg:inline">{label}</span>
          </NavLink>
        ))}
      </nav>

      <button
        type="button"
        onClick={onLogout}
        className={`mt-4 flex items-center justify-center gap-3 rounded-2xl px-3 py-3 text-sm font-medium transition lg:justify-start ${inactiveClass}`}
      >
        <LogOut size={18} />
        <span className="hidden lg:inline">Log Out</span>
      </button>
    </aside>
  )
}

/**
 * Mobile: bottom tab bar with four destination tabs and a raised center
 * quick-action button (FAB). Pages can override the FAB modal through
 * FabContext (label + content); otherwise a placeholder modal opens.
 */
export function MobileTabBar() {
  const location = useLocation()
  const { action: pageAction } = useContext(FabContext) ?? {}
  const [fabOpen, setFabOpen] = useState(false)
  const defaultAction = FAB_ACTIONS[location.pathname]
  const fabAction = pageAction ?? (defaultAction ? { ...defaultAction, content: null } : null)

  function closeFab() {
    setFabOpen(false)
  }

  return (
    <nav
      aria-label="Mobile navigation"
      className="fixed inset-x-0 bottom-0 z-40 flex items-stretch justify-around bg-primary pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      {PRIMARY_TABS.slice(0, 2).map((item) => (
        <TabLink key={item.to} item={item} />
      ))}

      <div className="relative w-16">
        {fabAction && (
          <button
            type="button"
            aria-label={fabAction.label}
            onClick={() => setFabOpen(true)}
            className="absolute -top-6 left-1/2 flex h-14 w-14 -translate-x-1/2 items-center justify-center rounded-full bg-accent text-white shadow-[0_8px_20px_rgba(246,32,136,0.45)] transition active:scale-95"
          >
            <Plus size={26} />
          </button>
        )}
      </div>

      {PRIMARY_TABS.slice(2).map((item) => (
        <TabLink key={item.to} item={item} />
      ))}

      {fabAction && fabAction.content ? (
        // Page-provided modal (clone keeps its own open/close state working
        // through the context-free copy of onClose).
        cloneElement(fabAction.content, { open: fabOpen, onClose: closeFab })
      ) : (
        <Modal open={fabOpen} onClose={closeFab} title={fabAction?.label}>
          <p className="text-sm text-ink/60">
            This quick action gets its real form in the module phases of the UI build.
          </p>
        </Modal>
      )}
    </nav>
  )
}

function TabLink({ item: { to, label, end, Icon } }) {
  return (
    <NavLink
      to={to}
      end={end}
      aria-label={label}
      className={({ isActive }) =>
        `flex flex-1 flex-col items-center justify-center py-2.5 transition ${
          isActive ? 'bg-white/15 text-white' : 'text-white/70 hover:text-white'
        }`
      }
    >
      {/* Icon-only tab (mobile): the accessible name carries the word;
          currentColor drives the icon's main shape */}
      <Icon size={24} />
    </NavLink>
  )
}

/**
 * Mobile: slide-out drawer opened from the navbar hamburger. Contains every
 * navigation link plus logout; closes on backdrop tap, Escape, or navigate.
 */
export function MobileDrawer({ open, onClose }) {
  const { logout } = useAuth()
  const navigate = useNavigate()
  const drawerRef = useRef(null)

  useEffect(() => {
    if (!open) return
    function handleEscape(e) {
      if (e.key === 'Escape') onClose?.()
    }
    document.addEventListener('keydown', handleEscape)
    return () => document.removeEventListener('keydown', handleEscape)
  }, [open, onClose])

  if (!open) return null

  async function onLogout() {
    onClose?.()
    await logout()
    navigate('/login')
  }

  // Rendered through a portal at the body level: the navbar's backdrop-blur
  // would otherwise become the containing block for this fixed overlay and
  // confine it to the navbar strip instead of the whole viewport.
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Navigation menu"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-sm md:hidden"
    >
      <div
        ref={drawerRef}
        onClick={(e) => e.stopPropagation()}
        className="h-full w-72 max-w-[80%] bg-primary px-4 py-6 shadow-[8px_0_24px_rgba(17,17,17,0.25)]"
      >
        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-white/15">
              <Wallet className="h-5 w-5 text-white" />
            </div>
            <span className="text-lg font-bold text-white">Duit Mana?</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close menu"
            className="flex h-9 w-9 items-center justify-center rounded-full text-white/70 transition hover:bg-white/10 hover:text-white"
          >
            <X size={20} />
          </button>
        </div>

        <nav aria-label="Drawer navigation" className="flex flex-col gap-1">
          {NAV_ITEMS.map(({ to, label, end, Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={onClose}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-2xl px-4 py-3 text-sm font-medium transition ${
                  isActive ? 'bg-white text-primary' : 'text-white/80 hover:bg-white/10 hover:text-white'
                }`
              }
            >
              <Icon size={20} className="shrink-0" />
              {label}
            </NavLink>
          ))}
        </nav>

        <button
          type="button"
          onClick={onLogout}
          className="mt-6 flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-sm font-medium text-white/80 transition hover:bg-white/10 hover:text-white"
        >
          <LogOut size={18} />
          Log Out
        </button>
        </div>
    </div>,
    document.body
  )
}
