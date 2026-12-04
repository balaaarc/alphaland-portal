import { useEffect, useState } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import {
  BarChart3, CalendarCheck, CalendarDays, Cog, Dumbbell, IndianRupee, Inbox, LayoutDashboard, LogOut, Menu, MessageCircle, MessageSquareHeart, Moon, ScanLine,
  ShoppingBag, Sun, Tag, Ticket, UserCog, UserPlus, Users, Wallet, X,
} from 'lucide-react'
import { useAuth } from '../lib/auth'
import { useSettings } from '../lib/settings'
import { Avatar, Brand, cx } from './ui'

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

const GROUPS: { label: string; items: string[] }[] = [
  { label: 'Front desk', items: ['/', '/check-in', '/members', '/leads', '/classes', '/shop'] },
  { label: 'Engage', items: ['/messages', '/inbox', '/feedback'] },
  { label: 'Business', items: ['/plans', '/discounts', '/expenses', '/partners', '/reports'] },
  { label: 'Team & gym', items: ['/staff', '/payroll', '/equipment', '/settings'] },
]

export default function Layout() {
  const { me, can, signOut } = useAuth()
  const [open, setOpen] = useState(false)
  const [theme, toggle] = useTheme()
  const settings = useSettings()
  const features = { ...(settings.data?.features ?? {}), whatsapp_inbox: Boolean(settings.data?.whatsapp_api?.enabled) } as Record<string, unknown>
  // Modules switched off in Settings stay out of the menu.
  const items = NAV.filter((i) => (!i.feature || features[i.feature] !== false && features[i.feature] !== undefined)
    && (!i.perm || (Array.isArray(i.perm) ? i.perm.some(can) : can(i.perm))))
  const byPath = new Map(items.map((i) => [i.to, i]))
  const name = me?.staff?.name ?? ''

  const nav = (
    <nav className="-mr-2 flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto pr-2">
      {GROUPS.map((g) => {
        const list = g.items.map((p) => byPath.get(p)).filter((i): i is Item => Boolean(i))
        if (!list.length) return null
        return (
          <div key={g.label}>
            <div className="mb-1.5 px-3 text-[10px] font-bold tracking-[0.2em] text-mute/80 uppercase">{g.label}</div>
            <div className="flex flex-col gap-0.5">
              {list.map((i) => (
                <NavLink
                  key={i.to}
                  to={i.to}
                  end={i.to === '/'}
                  onClick={() => setOpen(false)}
                  className={({ isActive }) => cx('group flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition',
                    isActive ? 'brand-gradient brand-glow font-semibold' : 'text-mute hover:bg-panel2 hover:text-ink')}
                >
                  <i.icon size={18} className="shrink-0" /> {i.label}
                </NavLink>
              ))}
            </div>
          </div>
        )
      })}
    </nav>
  )

  const footer = (
    <div className="glass flex items-center gap-3 rounded-2xl p-2.5">
      <Avatar name={name || 'Staff'} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-semibold">{name}</div>
        <div className="truncate text-xs text-mute">{me?.staff?.role_name}</div>
      </div>
      <button onClick={toggle} className="rounded-lg p-2 text-mute transition hover:bg-panel2 hover:text-ink" aria-label="Switch theme" title="Switch theme">
        {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
      </button>
      <button onClick={signOut} className="rounded-lg p-2 text-mute transition hover:bg-panel2 hover:text-ink" aria-label="Sign out" title="Sign out">
        <LogOut size={16} />
      </button>
    </div>
  )

  // Phone bottom bar: the things the front desk does all day, one thumb away.
  const tab = (to: string, label: string, Icon: typeof Users) => byPath.has(to) && (
    <NavLink to={to} end={to === '/'} className={({ isActive }) => cx('flex flex-1 flex-col items-center gap-1 py-1 text-[11px] font-medium transition', isActive ? 'text-brand' : 'text-mute')}>
      <Icon size={22} /> {label}
    </NavLink>
  )

  return (
    <div className="min-h-screen lg:flex">
      <aside className="no-print hidden w-72 shrink-0 p-3 lg:sticky lg:top-0 lg:block lg:h-screen">
        <div className="glass flex h-full flex-col gap-6 rounded-3xl p-4">
          <Brand className="px-1 pt-1" />
          {nav}
          {footer}
        </div>
      </aside>

      <header className="no-print glass sticky top-0 z-40 flex items-center justify-between rounded-none border-x-0 border-t-0 px-4 py-2.5 lg:hidden">
        <Brand compact />
        <div className="flex items-center gap-1">
          <button onClick={toggle} className="rounded-xl p-2.5 text-mute" aria-label="Switch theme">{theme === 'dark' ? <Sun size={20} /> : <Moon size={20} />}</button>
          <button aria-label="Menu" className="rounded-xl p-2.5" onClick={() => setOpen(true)}><Menu /></button>
        </div>
      </header>
      {open && (
        <div className="no-print fixed inset-0 z-50 bg-black/50 backdrop-blur-sm lg:hidden" onClick={() => setOpen(false)}>
          <div className="glass-strong animate-rise flex h-full w-80 max-w-[85vw] flex-col gap-5 rounded-r-3xl p-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between"><Brand /><button aria-label="Close menu" className="rounded-xl p-2 text-mute" onClick={() => setOpen(false)}><X /></button></div>
            {nav}
            {footer}
          </div>
        </div>
      )}

      <main className="min-w-0 flex-1 px-4 pt-5 pb-28 lg:px-8 lg:py-8">
        <div className="mx-auto max-w-7xl">
          <Outlet />
        </div>
      </main>

      <nav aria-label="Quick" className="no-print glass-strong fixed inset-x-3 bottom-3 z-40 flex items-end rounded-2xl px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] lg:hidden">
        {tab('/', 'Home', LayoutDashboard)}
        {tab('/members', 'Members', Users)}
        {byPath.has('/check-in') && (
          <NavLink to="/check-in" aria-label="Check-in" className="-mt-7 flex flex-1 flex-col items-center gap-1 text-[11px] font-semibold text-ink">
            <span className="brand-gradient brand-glow flex h-14 w-14 items-center justify-center rounded-2xl ring-4 ring-[var(--bg)]"><ScanLine size={26} /></span>
            Check-in
          </NavLink>
        )}
        {tab('/messages', 'Messages', MessageCircle)}
        <button onClick={() => setOpen(true)} className="flex flex-1 flex-col items-center gap-1 py-1 text-[11px] font-medium text-mute"><Menu size={22} /> More</button>
      </nav>
    </div>
  )
}
