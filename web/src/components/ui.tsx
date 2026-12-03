import { useEffect, type ButtonHTMLAttributes, type ComponentProps, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { X } from 'lucide-react'

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ')
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'danger' | 'subtle'; size?: 'sm' | 'md' }
export function Button({ variant = 'subtle', size = 'md', className, ...p }: BtnProps) {
  return (
    <button
      {...p}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition disabled:opacity-50 disabled:cursor-not-allowed',
        size === 'sm' ? 'px-2.5 py-1.5 text-sm' : 'px-4 py-2.5 text-sm',
        variant === 'primary' && 'bg-brand text-brandink hover:brightness-110',
        variant === 'subtle' && 'bg-panel2 text-ink border border-line hover:border-mute',
        variant === 'ghost' && 'text-mute hover:text-ink',
        variant === 'danger' && 'bg-bad/15 text-bad border border-bad/40 hover:bg-bad/25',
        className,
      )}
    />
  )
}

const field = 'rounded-lg border border-line bg-panel2 px-3 py-2 text-ink placeholder:text-mute focus:outline-none focus:ring-2 focus:ring-brand/60'
// Full width unless the caller sets its own width (w-auto, w-32…).
const width = (c?: string) => (c && /(^|\s)w-/.test(c) ? '' : 'w-full')
export function Input(p: ComponentProps<'input'>) {
  return <input {...p} className={cx(field, width(p.className), p.className)} />
}
export function Select(p: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...p} className={cx(field, width(p.className), p.className)} />
}
export function Textarea(p: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...p} className={cx(field, width(p.className), p.className)} />
}

export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cx('block', className)}>
      <span className="mb-1 block text-sm text-mute">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-mute">{hint}</span>}
    </label>
  )
}

export function Card({ title, actions, children, className }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx('rounded-xl border border-line bg-panel p-4', className)}>
      {(title || actions) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="font-semibold">{title}</h2>}
          {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  )
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-mute">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}

const statusTone: Record<string, string> = {
  active: 'bg-good/15 text-good', paid: 'bg-good/15 text-good', approved: 'bg-good/15 text-good', done: 'bg-good/15 text-good', sent: 'bg-good/15 text-good', present: 'bg-good/15 text-good',
  expiring: 'bg-warn/15 text-warn', partial: 'bg-warn/15 text-warn', pending: 'bg-warn/15 text-warn', draft: 'bg-warn/15 text-warn', upcoming: 'bg-brand/15 text-brand',
  frozen: 'bg-sky-500/15 text-sky-400', issued: 'bg-warn/15 text-warn',
  expired: 'bg-bad/15 text-bad', cancelled: 'bg-bad/15 text-bad', failed: 'bg-bad/15 text-bad', suspended: 'bg-bad/15 text-bad', rejected: 'bg-bad/15 text-bad', absent_unpaid: 'bg-bad/15 text-bad',
}
export function Badge({ children, tone }: { children: ReactNode; tone?: string }) {
  const key = tone ?? String(children)
  return (
    <span className={cx('inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium capitalize', statusTone[key] ?? 'bg-panel2 text-mute')}>
      {String(children).replace(/_/g, ' ')}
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
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cx('max-h-[92vh] w-full overflow-y-auto rounded-t-2xl border border-line bg-panel p-5 sm:rounded-2xl', wide ? 'sm:max-w-3xl' : 'sm:max-w-lg')}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button aria-label="Close" className="text-mute hover:text-ink" onClick={onClose}><X size={20} /></button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function ErrorBox({ error }: { error: unknown }) {
  if (!error) return null
  const msg = error instanceof Error ? error.message : String(error)
  return <div role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-3 py-2 text-sm text-bad">{msg}</div>
}

export function Notice({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'good' | 'warn' }) {
  return (
    <div className={cx('rounded-lg border px-3 py-2 text-sm',
      tone === 'good' && 'border-good/40 bg-good/10 text-good',
      tone === 'warn' && 'border-warn/40 bg-warn/10 text-warn',
      tone === 'info' && 'border-line bg-panel2 text-mute')}>
      {children}
    </div>
  )
}

export function Loading() {
  return <div className="py-10 text-center text-mute">Loading…</div>
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="py-8 text-center text-sm text-mute">{children}</div>
}

export function Stat({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: 'good' | 'warn' | 'bad' }) {
  return (
    <div className="rounded-xl border border-line bg-panel p-4">
      <div className="text-sm text-mute">{label}</div>
      <div className={cx('num mt-1 text-2xl font-bold', tone === 'good' && 'text-good', tone === 'warn' && 'text-warn', tone === 'bad' && 'text-bad')}>{value}</div>
      {hint && <div className="mt-1 text-xs text-mute">{hint}</div>}
    </div>
  )
}

export function Table({ head, children, empty }: { head: ReactNode[]; children: ReactNode; empty?: ReactNode }) {
  return (
    <div className="-mx-4 overflow-x-auto px-4">
      <table className="w-full min-w-[560px] text-sm">
        <thead>
          <tr className="border-b border-line text-left text-mute">
            {head.map((h, i) => <th key={i} className="px-2 py-2 font-medium whitespace-nowrap">{h}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">{children}</tbody>
      </table>
      {empty}
    </div>
  )
}

export function Td({ children, className, ...rest }: { children?: ReactNode; className?: string; colSpan?: number }) {
  return <td {...rest} className={cx('px-2 py-2.5 align-middle', className)}>{children}</td>
}

export function Tabs<T extends string>({ value, onChange, tabs }: { value: T; onChange: (v: T) => void; tabs: { value: T; label: string }[] }) {
  return (
    <div className="mb-4 flex gap-1 overflow-x-auto border-b border-line">
      {tabs.map((t) => (
        <button
          key={t.value}
          onClick={() => onChange(t.value)}
          className={cx('whitespace-nowrap border-b-2 px-3 py-2 text-sm', value === t.value ? 'border-brand text-ink' : 'border-transparent text-mute hover:text-ink')}
        >
          {t.label}
        </button>
      ))}
    </div>
  )
}
