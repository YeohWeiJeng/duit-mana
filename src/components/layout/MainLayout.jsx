import { Outlet } from 'react-router-dom'
import Navbar from '../common/Navbar'
import { DesktopSidebar, MobileTabBar } from '../common/Sidebar'

/**
 * Shared shell for every logged-in page: fixed indigo sidebar on desktop,
 * bottom tab bar on mobile, sticky navbar on top, and scrollable content.
 * Pages render inside <main> via React Router's <Outlet />.
 * FabProvider lives at App level (MainLayout's children render outside it
 * if it were here), so pages can register FAB actions with useFab().
 */
export default function MainLayout({ title, children }) {
  return (
    <div className="min-h-screen bg-[#F0F7FB]">
      <DesktopSidebar />
      <MobileTabBar />

      {/* Navbar is fixed at every breakpoint — offset the content below
          it (mobile) or shift for the sidebar and remove top padding
          (desktop, where the navbar spans only the content column). */}
      <div className="flex min-h-screen flex-col pt-[3.75rem] md:pl-20 lg:pl-60">
        <Navbar title={title} />
        <main className="flex-1 px-4 pb-24 pt-6 sm:px-6 md:pb-8">
          {children ?? <Outlet />}
        </main>
      </div>
    </div>
  )
}
