import { useEffect, type ButtonHTMLAttributes, type ComponentProps, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { Inbox, X, type LucideIcon } from 'lucide-react'

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ')
}

/** The AlphaLand mark and wordmark, drawn so it works on light and dark glass. */
export function Brand({ compact, className }: { compact?: boolean; className?: string }) {
  return (
    <div className={cx('flex items-center gap-2.5', className)}>
      <img src="/logo-mark.png" alt="" className="h-10 w-10 shrink-0 rounded-xl bg-black p-1 ring-1 ring-brand/40 shadow-[0_0_24px_-6px_rgb(255_196_0/0.6)]" />
      <div className="leading-none">
        <div className="font-display text-[1.6rem] font-extrabold italic tracking-wide uppercase">AlphaLand</div>
        {!compact && <div className="mt-0.5 text-[10px] font-semibold tracking-[0.28em] text-mute uppercase">Unisex <span className="text-brand">| Gym</span></div>}
      </div>
    </div>
  )
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'danger' | 'subtle'; size?: 'sm' | 'md' }
export function Button({ variant = 'subtle', size = 'md', className, ...p }: BtnProps) {
  return (
    <button
      {...p}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-xl font-semibold whitespace-nowrap transition duration-150 select-none active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50',
        'focus-visible:ring-2 focus-visible:ring-brand/70 focus-visible:outline-none',
        size === 'sm' ? 'h-8 px-3 text-xs' : 'h-11 px-4 text-sm',
        variant === 'primary' && 'brand-gradient brand-glow hover:brightness-105 hover:-translate-y-px',
        variant === 'subtle' && 'glass text-ink hover:border-[var(--line-strong)] hover:bg-panel2',
        variant === 'ghost' && 'text-mute hover:bg-panel2 hover:text-ink',
        variant === 'danger' && 'border border-bad/40 bg-bad/12 text-bad hover:bg-bad/20',
        className,
      )}
    />
  )
}

const fieldBase = 'rounded-xl border border-line bg-panel2 px-3.5 text-ink shadow-[inset_0_1px_2px_rgb(0_0_0/0.15)] backdrop-blur-md transition placeholder:text-mute/70 hover:border-[var(--line-strong)] focus:border-brand/70 focus:ring-4 focus:ring-brand/15 focus:outline-none'
const field = fieldBase + ' h-11'
// Full width unless the caller sets its own width (w-auto, w-32…).
const width = (c?: string) => (c && /(^|\s)w-/.test(c) ? '' : 'w-full')
export function Input(p: ComponentProps<'input'>) {
  const box = p.type === 'checkbox' || p.type === 'radio'
  return <input {...p} className={box ? cx('accent-[var(--brand)]', p.className) : cx(field, width(p.className), p.className)} />
}
export function Select(p: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...p} className={cx(field, 'cursor-pointer pr-8 [&>option]:bg-[var(--panel-solid)]', width(p.className), p.className)} />
}
export function Textarea(p: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...p} className={cx(fieldBase, 'min-h-24 py-2.5', width(p.className), p.className)} />
}

export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cx('block', className)}>
      <span className="mb-1.5 block text-xs font-semibold tracking-wide text-mute uppercase">{label}</span>
      {children}
      {hint && <span className="mt-1.5 block text-xs text-mute">{hint}</span>}
    </label>
  )
}

export function Card({ title, actions, children, className }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx('glass animate-rise rounded-2xl p-4 sm:p-5', className)}>
      {(title || actions) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          {title && (
            <h2 className="flex items-center gap-2.5 font-semibold">
              <span aria-hidden className="h-4 w-1 -skew-x-12 rounded-sm bg-brand" />
              {title}
            </h2>
          )}
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  )
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="font-display text-4xl leading-none font-extrabold tracking-wide uppercase italic sm:text-5xl">
          {title}
        </h1>
        <div aria-hidden className="mt-2 flex gap-1"><span className="h-1 w-10 -skew-x-[30deg] rounded-sm bg-brand" /><span className="h-1 w-3 -skew-x-[30deg] rounded-sm bg-brand/50" /></div>
        {subtitle && <p className="mt-2.5 max-w-2xl text-sm text-mute">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}

const good = 'bg-good/12 text-good border-good/25'
const warn = 'bg-warn/12 text-warn border-warn/25'
const bad = 'bg-bad/12 text-bad border-bad/25'
const statusTone: Record<string, string> = {
  active: good, paid: good, approved: good, done: good, sent: good, present: good,
  expiring: warn, partial: warn, pending: warn, draft: warn, issued: warn,
  upcoming: 'bg-brand/12 text-brand border-brand/30',
  frozen: 'bg-info/12 text-info border-info/25',
  expired: bad, cancelled: bad, failed: bad, suspended: bad, rejected: bad, absent_unpaid: bad,
}
export function Badge({ children, tone }: { children: ReactNode; tone?: string }) {
  const key = tone ?? String(children)
  return (
    <span className={cx('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap capitalize', statusTone[key] ?? 'border-line bg-panel2 text-mute')}>
      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current opacity-80" />
      {String(children).replace(/_/g, ' ')}
    </span>
  )
}

/** Initials in a tinted circle, coloured from the name so each member looks different. */
export function Avatar({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' | 'lg' }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase()
  const hue = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7)
  return (
    <span aria-hidden className={cx('inline-flex shrink-0 items-center justify-center rounded-full font-bold ring-1 ring-white/15',
      size === 'sm' && 'h-8 w-8 text-xs', size === 'md' && 'h-10 w-10 text-sm', size === 'lg' && 'h-16 w-16 text-xl')}
      style={{ background: `linear-gradient(135deg, hsl(${hue} 70% 55% / 0.35), hsl(${(hue + 40) % 360} 70% 45% / 0.2))`, color: `hsl(${hue} 80% var(--avatar-l))` }}>
      {initials || '?'}
    </span>
  )
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cx('glass-strong animate-rise max-h-[92vh] w-full overflow-y-auto rounded-t-3xl p-5 sm:rounded-3xl sm:p-6', wide ? 'sm:max-w-3xl' : 'sm:max-w-lg')}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto -mt-2 mb-3 h-1 w-10 rounded-full bg-[var(--line-strong)] sm:hidden" aria-hidden />
        <div className="mb-5 flex items-center justify-between gap-3">
          <h2 className="font-display text-2xl font-bold tracking-wide uppercase italic">{title}</h2>
          <button aria-label="Close" className="rounded-full p-2 text-mute transition hover:bg-panel2 hover:text-ink" onClick={onClose}><X size={20} /></button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function ErrorBox({ error }: { error: unknown }) {
  if (!error) return null
  const msg = error instanceof Error ? error.message : String(error)
  return <div role="alert" className="rounded-xl border border-bad/35 bg-bad/10 px-3.5 py-2.5 text-sm text-bad backdrop-blur-md">{msg}</div>
}

export function Notice({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'good' | 'warn' }) {
  return (
    <div className={cx('rounded-xl border px-3.5 py-2.5 text-sm backdrop-blur-md',
      tone === 'good' && 'border-good/35 bg-good/10 text-good',
      tone === 'warn' && 'border-warn/35 bg-warn/10 text-warn',
      tone === 'info' && 'border-line bg-panel2 text-mute')}>
      {children}
    </div>
  )
}

export function Loading() {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-16 text-sm text-mute" role="status">
      <span className="relative flex h-12 w-12 items-center justify-center">
        <span className="absolute inset-0 animate-spin rounded-full border-2 border-brand/20 border-t-brand" />
        <img src="/logo-mark.png" alt="" className="h-7 w-7 rounded-md" />
      </span>
      Loading…
    </div>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 py-10 text-center text-sm text-mute">
      <span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-line bg-panel2"><Inbox size={20} /></span>
      {children}
    </div>
  )
}

const statTone = {
  good: { text: 'text-good', glow: 'from-good/25' },
  warn: { text: 'text-warn', glow: 'from-warn/25' },
  bad: { text: 'text-bad', glow: 'from-bad/25' },
  brand: { text: 'text-brand', glow: 'from-brand/25' },
}
export function Stat({ label, value, hint, tone, icon: Icon }: { label: string; value: ReactNode; hint?: ReactNode; tone?: 'good' | 'warn' | 'bad' | 'brand'; icon?: LucideIcon }) {
  const t = tone ? statTone[tone] : null
  return (
    <div className="glass animate-rise group relative overflow-hidden rounded-2xl p-4 transition hover:-translate-y-0.5 sm:p-5">
      <div aria-hidden className={cx('pointer-events-none absolute -top-10 -right-10 h-28 w-28 rounded-full bg-gradient-to-br to-transparent blur-2xl', t?.glow ?? 'from-white/10')} />
      <div className="relative flex items-start justify-between gap-2">
        <div className="text-xs font-semibold tracking-wide text-mute uppercase">{label}</div>
        {Icon && <span className={cx('flex h-8 w-8 items-center justify-center rounded-xl border border-line bg-panel2', t?.text ?? 'text-mute')}><Icon size={16} /></span>}
      </div>
      <div className={cx('num relative mt-2 font-display text-4xl leading-none font-bold', t?.text)}>{value}</div>
      {hint && <div className="relative mt-2 text-xs text-mute">{hint}</div>}
    </div>
  )
}

export function Table({ head, children, empty }: { head: ReactNode[]; children: ReactNode; empty?: ReactNode }) {
  return (
    <div className="-mx-4 overflow-x-auto px-4 sm:-mx-5 sm:px-5">
      <table className="w-full min-w-[560px] border-separate border-spacing-0 text-sm">
        <thead>
          <tr className="text-left text-[11px] tracking-wider text-mute uppercase">
            {head.map((h, i) => <th key={i} className="border-b border-line px-3 py-2.5 font-semibold whitespace-nowrap first:pl-2">{h}</th>)}
          </tr>
        </thead>
        <tbody className="[&>tr]:transition-colors [&>tr:hover]:bg-white/[0.04] [&>tr>td]:border-b [&>tr>td]:border-line [&>tr:last-child>td]:border-b-0">{children}</tbody>
      </table>
      {empty}
    </div>
  )
}

export function Td({ children, className, ...rest }: { children?: ReactNode; className?: string; colSpan?: number }) {
  return <td {...rest} className={cx('px-3 py-3 align-middle first:pl-2', className)}>{children}</td>
}

export function Tabs<T extends string>({ value, onChange, tabs }: { value: T; onChange: (v: T) => void; tabs: { value: T; label: string }[] }) {
  return (
    <div className="mb-5 overflow-x-auto pb-1">
      <div role="tablist" className="glass inline-flex gap-1 rounded-2xl p-1">
        {tabs.map((t) => (
          <button
            key={t.value}
            role="tab"
            aria-selected={value === t.value}
            onClick={() => onChange(t.value)}
            className={cx('rounded-xl px-3.5 py-2 text-sm font-medium whitespace-nowrap transition',
              value === t.value ? 'brand-gradient shadow-[0_4px_16px_-6px_rgb(255_180_0/0.6)]' : 'text-mute hover:bg-panel2 hover:text-ink')}
          >
            {t.label}
          </button>
        ))}
      </div>
    </div>
  )
}
