import { useEffect, useState } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import {
  BarChart3, CalendarCheck, CalendarDays, Cog, Dumbbell, IndianRupee, Inbox, LayoutDashboard, LogOut, Menu, MessageCircle, MessageSquareHeart, Moon, ScanLine,
  ShoppingBag, Sun, Tag, Ticket, UserCog, UserPlus, Users, Wallet, X,
} from 'lucide-react'
import { useAuth } from '../lib/auth'
import { useSettings } from '../lib/settings'
import { cx } from './ui'

type Item = { to: string; label: string; icon: typeof Users; perm?: string | string[]; feature?: string }
const NAV: Item[] = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/check-in', label: 'Check-in', icon: ScanLine, perm: 'attendance.write' },
  { to: '/members', label: 'Members', icon: Users, perm: 'members.read' },
  { to: '/leads', label: 'Enquiries', icon: UserPlus, perm: 'leads.read', feature: 'leads' },
  { to: '/messages', label: 'Messages', icon: MessageCircle, perm: 'messages.send' },
  { to: '/inbox', label: 'WhatsApp inbox', icon: Inbox, perm: 'inbox.reply', feature: 'whatsapp_inbox' },
  { to: '/classes', label: 'Classes', icon: CalendarDays, perm: ['attendance.read', 'classes.write'], feature: 'classes' },
  { to: '/shop', label: 'Shop', icon: ShoppingBag, perm: ['shop.sell', 'shop.manage'], feature: 'shop' },
  { to: '/plans', label: 'Plans & prices', icon: Ticket, perm: ['plans.write', 'sales.create'] },
  { to: '/discounts', label: 'Discounts', icon: Tag, perm: 'plans.write' },
  { to: '/expenses', label: 'Expenses', icon: Wallet, perm: 'expenses.read' },
  { to: '/partners', label: 'Partners', icon: IndianRupee, perm: 'finance.read' },
  { to: '/equipment', label: 'Equipment', icon: Dumbbell, feature: 'equipment' },
  { to: '/feedback', label: 'Feedback', icon: MessageSquareHeart, perm: ['members.read', 'feedback.manage'], feature: 'feedback' },
  { to: '/staff', label: 'Staff', icon: UserCog, perm: ['staff.read', 'staff_attendance.write'] },
  { to: '/payroll', label: 'Payroll', icon: CalendarCheck, perm: ['payroll.read', 'payroll.write'] },
  { to: '/reports', label: 'Reports', icon: BarChart3, perm: ['reports.read', 'payments.read'] },
  { to: '/settings', label: 'Settings', icon: Cog, perm: 'settings.write' },
]

export function useTheme(): [string, () => void] {
  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem('theme') ?? 'dark' } catch { return 'dark' }
  })
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try { localStorage.setItem('theme', theme) } catch { /* private mode */ }
  }, [theme])
  return [theme, () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))]
}

export default function Layout() {
  const { me, can, signOut } = useAuth()
  const [open, setOpen] = useState(false)
  const [theme, toggle] = useTheme()
  const settings = useSettings()
  const features = { ...(settings.data?.features ?? {}), whatsapp_inbox: Boolean(settings.data?.whatsapp_api?.enabled) } as Record<string, unknown>
  // Modules switched off in Settings stay out of the menu.
  const items = NAV.filter((i) => (!i.feature || features[i.feature] !== false && features[i.feature] !== undefined)
    && (!i.perm || (Array.isArray(i.perm) ? i.perm.some(can) : can(i.perm))))

  const nav = (
    <nav className="flex flex-col gap-1">
      {items.map((i) => (
        <NavLink
          key={i.to}
          to={i.to}
          end={i.to === '/'}
          onClick={() => setOpen(false)}
          className={({ isActive }) => cx('flex items-center gap-3 rounded-lg px-3 py-2 text-sm',
            isActive ? 'bg-brand text-brandink font-semibold' : 'text-mute hover:bg-panel2 hover:text-ink')}
        >
          <i.icon size={18} /> {i.label}
        </NavLink>
      ))}
    </nav>
  )

  const footer = (
    <div className="mt-auto border-t border-line pt-3 text-sm">
      <div className="truncate font-medium">{me?.staff?.name}</div>
      <div className="text-xs text-mute">{me?.staff?.role_name}</div>
      <div className="mt-2 flex gap-2">
        <button onClick={toggle} className="rounded-lg p-2 text-mute hover:bg-panel2 hover:text-ink" aria-label="Switch theme">
          {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
        </button>
        <button onClick={signOut} className="flex items-center gap-2 rounded-lg px-2 py-2 text-mute hover:bg-panel2 hover:text-ink">
          <LogOut size={16} /> Sign out
        </button>
      </div>
    </div>
  )

  return (
    <div className="min-h-screen lg:flex">
      <aside className="no-print hidden w-60 shrink-0 flex-col gap-4 border-r border-line bg-panel p-4 lg:sticky lg:top-0 lg:flex lg:h-screen">
        <img src="/wordmark.jpg" alt="AlphaLand Unisex Gym" className="w-full rounded" />
        {nav}
        {footer}
      </aside>

      <header className="no-print sticky top-0 z-40 flex items-center justify-between border-b border-line bg-panel px-4 py-2 lg:hidden">
        <img src="/wordmark.jpg" alt="AlphaLand" className="h-8" />
        <button aria-label="Menu" className="p-2" onClick={() => setOpen(true)}><Menu /></button>
      </header>
      {open && (
        <div className="no-print fixed inset-0 z-50 bg-black/70 lg:hidden" onClick={() => setOpen(false)}>
          <div className="flex h-full w-72 flex-col gap-4 bg-panel p-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-end"><button aria-label="Close menu" onClick={() => setOpen(false)}><X /></button></div>
            {nav}
            {footer}
          </div>
        </div>
      )}

      <main className="min-w-0 flex-1 px-4 py-5 lg:px-8 lg:py-8">
        <Outlet />
      </main>
    </div>
  )
}
