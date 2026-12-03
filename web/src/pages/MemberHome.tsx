import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import QRCode from 'qrcode'
import { Bell, BellOff, LogOut, Moon, Sun } from 'lucide-react'
import { Badge, Button, Card, Empty, ErrorBox, Field, Notice, Select, Textarea, cx } from '../components/ui'
import { useTheme } from '../components/Layout'
import { useAuth } from '../lib/auth'
import { addDays, date, dateTime, money, today } from '../lib/format'
import { callFunction } from '../lib/functions'
import { disablePush, enablePush, pushEnabled, pushSupported } from '../lib/push'
import { q, rpc, supabase } from '../lib/supabase'
import { Stars } from './Feedback'
import { time12, type Session } from './Classes'

type Config = { business: { name: string; phone: string | null; address: string | null; upi_id: string | null }; features: Record<string, boolean>
  online_payments: { enabled: boolean; members_can_renew: boolean }; self_checkin: boolean; classes: { members_can_book?: boolean } | null
  feedback_categories: { value: string; label: string }[] }
type Me = { id: string; name: string; code: string; status: string; current_plan_name: string | null; paid_until: string | null; due_paise: number; last_visit: string | null }

export default function MemberHome() {
  const { signOut } = useAuth()
  const [theme, toggle] = useTheme()
  const [params, setParams] = useSearchParams()
  const cfg = useQuery({ queryKey: ['app-config'], queryFn: () => rpc<Config>('app_config') })
  const me = useQuery({ queryKey: ['me'], queryFn: async () => (await q(supabase.from('member_overview').select('id, name, code, status, current_plan_name, paid_until, due_paise, last_visit').maybeSingle())) as Me | null })
  const c = cfg.data
  const m = me.data

  return (
    <div className="mx-auto max-w-3xl px-4 py-5">
      <header className="mb-5 flex items-center justify-between">
        <img src="/wordmark.jpg" alt={c?.business.name ?? 'AlphaLand'} className="h-9 rounded" />
        <div className="flex gap-1">
          <button onClick={toggle} className="rounded-lg p-2 text-mute hover:text-ink" aria-label="Switch theme">{theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}</button>
          <button onClick={signOut} className="rounded-lg p-2 text-mute hover:text-ink" aria-label="Sign out"><LogOut size={18} /></button>
        </div>
      </header>
      <ErrorBox error={cfg.error ?? me.error} />
      {params.get('paid') && <div className="mb-4"><Notice tone="good">Thank you! Your payment is being confirmed and will show here in a minute.</Notice></div>}
      {params.get('checkin') && m && <SelfCheckIn token={params.get('checkin')!} onDone={() => { params.delete('checkin'); setParams(params, { replace: true }) }} />}
      {m && c && (
        <div className="space-y-4">
          <Card>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h1 className="text-2xl font-bold">Hi {m.name.split(' ')[0]}</h1>
                <div className="mt-1 flex items-center gap-2 text-sm"><Badge>{m.status}</Badge> <span className="text-mute">{m.code}</span></div>
                <div className="mt-3 text-sm">{m.current_plan_name ? <>On <b>{m.current_plan_name}</b></> : 'No current plan'}{m.paid_until && <> till <b>{date(m.paid_until)}</b></>}</div>
                {m.due_paise > 0 && <div className="mt-1 text-sm text-warn">Balance due {money(m.due_paise)}</div>}
                {m.last_visit && <div className="mt-1 text-xs text-mute">Last visit {dateTime(m.last_visit)}</div>}
              </div>
              <MemberQr code={m.code} />
            </div>
          </Card>
          <Pay me={m} cfg={c} />
          {c.features?.classes && <MyClasses canBook={c.classes?.members_can_book !== false} />}
          <Reminders memberId={m.id} />
          <History />
          <GiveFeedback categories={c.feedback_categories} />
          <p className="pb-6 text-center text-xs text-mute">{[c.business.name, c.business.address, c.business.phone].filter(Boolean).join(' · ')}</p>
        </div>
      )}
      {me.isSuccess && !m && <Card><Empty>We could not find your membership. Please ask the front desk.</Empty></Card>}
    </div>
  )
}

function MemberQr({ code }: { code: string }) {
  const [src, setSrc] = useState('')
  useEffect(() => { QRCode.toDataURL(code, { margin: 1, width: 280 }).then(setSrc) }, [code])
  return (
    <div className="text-center">
      {src && <img src={src} alt={`Check-in code ${code}`} className="h-36 w-36 rounded-lg bg-white p-1" />}
      <div className="mt-1 text-xs text-mute">Show at the desk to check in</div>
    </div>
  )
}

function SelfCheckIn({ token, onDone }: { token: string; onDone: () => void }) {
  const qc = useQueryClient()
  const [r, setR] = useState<{ ok: boolean; reason?: string; already?: boolean } | null>(null)
  useEffect(() => {
    const go = (lat?: number, lng?: number) => rpc<{ ok: boolean; reason?: string; already?: boolean }>('self_check_in', { p_token: token, p_lat: lat ?? null, p_lng: lng ?? null })
      .then((x) => { setR(x); qc.invalidateQueries({ queryKey: ['me'] }) }).catch((e) => setR({ ok: false, reason: e.message }))
    if ('geolocation' in navigator) {
      navigator.geolocation.getCurrentPosition((p) => go(p.coords.latitude, p.coords.longitude), () => go(), { enableHighAccuracy: true, timeout: 10_000 })
    } else go()
  }, [token, qc])
  return (
    <div className={cx('mb-4 rounded-2xl border p-5 text-center', !r ? 'border-line' : r.ok ? 'border-good/50 bg-good/10' : 'border-bad/50 bg-bad/10')} role="status">
      <div className={cx('text-2xl font-bold', r?.ok ? 'text-good' : r ? 'text-bad' : '')}>{!r ? 'Checking you in…' : r.ok ? (r.already ? 'Already checked in' : 'Welcome! Have a great workout.') : 'Could not check you in'}</div>
      {r?.reason && <div className="mt-1 text-sm">{r.reason}</div>}
      {r && <Button size="sm" variant="ghost" className="mt-2" onClick={onDone}>Close</Button>}
    </div>
  )
}

function Pay({ me, cfg }: { me: Me; cfg: Config }) {
  const plans = useQuery({ queryKey: ['member-plans'], enabled: cfg.online_payments.enabled && cfg.online_payments.members_can_renew,
    queryFn: async () => (await q(supabase.from('plan_catalogue').select('id, name, kind, price_paise').eq('active', true).eq('kind', 'membership').order('sort'))) as { id: string; name: string; price_paise: number }[] })
  const open = useQuery({ queryKey: ['my-open-invoices'], enabled: me.due_paise > 0, queryFn: async () =>
    (await q(supabase.from('invoices').select('id, number, total_paise, paid_paise').in('status', ['issued', 'partial']).order('issued_on'))) as { id: string; number: string; total_paise: number; paid_paise: number }[] })
  const [plan, setPlan] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const go = async (body: Record<string, string>) => {
    setBusy(true); setError(null)
    try { const r = await callFunction<{ url: string }>('payment-link', body); window.location.href = r.url } catch (e) { setError(e); setBusy(false) }
  }
  const expiring = me.paid_until && me.paid_until <= addDays(today(), 10)
  if (!cfg.online_payments.enabled) {
    if (!expiring && me.due_paise === 0) return null
    return <Card title="Renew or pay"><p className="text-sm">Pay at the front desk{cfg.business.upi_id ? <> or by UPI to <b>{cfg.business.upi_id}</b> and show the payment at the desk</> : ''}.</p></Card>
  }
  return (
    <Card title="Pay online">
      <div className="space-y-3">
        {(open.data ?? []).map((i) => (
          <div key={i.id} className="flex items-center justify-between gap-2 text-sm">
            <span>Balance on {i.number}: <b>{money(i.total_paise - i.paid_paise)}</b></span>
            <Button size="sm" variant="primary" disabled={busy} onClick={() => go({ invoice_id: i.id })}>Pay now</Button>
          </div>
        ))}
        {cfg.online_payments.members_can_renew && (
          <div className="flex flex-wrap items-end gap-2">
            <Field label={me.paid_until ? `Renew (starts after ${date(me.paid_until)})` : 'Start a plan'} className="min-w-[200px] flex-1">
              <Select value={plan} onChange={(e) => setPlan(e.target.value)}>
                <option value="">Choose a plan</option>
                {(plans.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name} · {money(p.price_paise)}</option>)}
              </Select>
            </Field>
            <Button variant="primary" disabled={!plan || busy} onClick={() => go({ plan_id: plan })}>{busy ? 'Opening…' : 'Pay'}</Button>
          </div>
        )}
        <p className="text-xs text-mute">You pay securely on Razorpay by UPI, card or net banking. Your plan updates here once the payment is confirmed.</p>
        <ErrorBox error={error} />
      </div>
    </Card>
  )
}

function MyClasses({ canBook }: { canBook: boolean }) {
  const qc = useQueryClient()
  const [error, setError] = useState<unknown>(null)
  const s = useQuery({ queryKey: ['my-schedule'], queryFn: () => rpc<Session[]>('class_schedule', { p_from: today(), p_to: addDays(today(), 6) }) })
  const act = async (fn: () => Promise<unknown>) => { setError(null); try { await fn(); qc.invalidateQueries({ queryKey: ['my-schedule'] }) } catch (e) { setError(e) } }
  const rows = s.data ?? []
  return (
    <Card title="Classes this week">
      <ErrorBox error={error} />
      {rows.length === 0 && <Empty>No classes this week.</Empty>}
      <div className="divide-y divide-line">
        {rows.map((x) => (
          <div key={x.class_id + x.class_date} className="flex items-center justify-between gap-2 py-2 text-sm">
            <div><b>{x.name}</b> <span className="text-mute">{new Date(x.class_date + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })} · {time12(x.start_time)}</span>
              <div className="text-xs text-mute">{x.trainer ?? ''} · {Math.max(x.capacity - x.booked, 0)} spaces left</div></div>
            {x.my_booking ? <Button size="sm" onClick={() => act(() => rpc('cancel_booking', { p_booking: x.my_booking }))}>Booked ✓ Cancel</Button>
              : canBook && <Button size="sm" variant="primary" disabled={x.booked >= x.capacity} onClick={() => act(() => rpc('book_class', { p_class: x.class_id, p_date: x.class_date }))}>
                {x.booked >= x.capacity ? 'Full' : 'Book'}</Button>}
          </div>
        ))}
      </div>
    </Card>
  )
}

function Reminders({ memberId }: { memberId: string }) {
  const [on, setOn] = useState<boolean | null>(null)
  const [error, setError] = useState<unknown>(null)
  useEffect(() => { pushEnabled().then(setOn).catch(() => setOn(false)) }, [])
  if (!pushSupported()) return null
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm"><b>Reminders on this phone</b><div className="text-mute">Renewal dates, dues and class bookings, as notifications.</div></div>
        {on ? <Button onClick={async () => { try { await disablePush(); setOn(false) } catch (e) { setError(e) } }}><BellOff size={16} /> Turn off</Button>
          : <Button variant="primary" onClick={async () => { try { await enablePush(memberId); setOn(true) } catch (e) { setError(e) } }}><Bell size={16} /> Turn on</Button>}
      </div>
      <ErrorBox error={error} />
    </Card>
  )
}

function History() {
  const [tab, setTab] = useState<'payments' | 'visits' | 'messages'>('payments')
  const inv = useQuery({ queryKey: ['my-invoices'], enabled: tab === 'payments', queryFn: async () =>
    (await q(supabase.from('invoices').select('id, number, issued_on, total_paise, paid_paise, status').order('issued_on', { ascending: false }).limit(20))) as { id: string; number: string; issued_on: string; total_paise: number; paid_paise: number; status: string }[] })
  const visits = useQuery({ queryKey: ['my-visits'], enabled: tab === 'visits', queryFn: async () =>
    (await q(supabase.from('attendance').select('id, checked_in_at').order('checked_in_at', { ascending: false }).limit(30))) as { id: string; checked_in_at: string }[] })
  const msgs = useQuery({ queryKey: ['my-messages'], enabled: tab === 'messages', queryFn: async () =>
    (await q(supabase.from('notifications').select('id, subject, body, created_at').in('status', ['sent', 'done']).order('created_at', { ascending: false }).limit(20))) as { id: string; subject: string | null; body: string; created_at: string }[] })
  return (
    <Card>
      <div className="mb-3 flex gap-1 text-sm">
        {(['payments', 'visits', 'messages'] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={cx('rounded-lg px-3 py-1.5 capitalize', tab === t ? 'bg-panel2 text-ink' : 'text-mute')}>{t}</button>
        ))}
      </div>
      {tab === 'payments' && ((inv.data ?? []).length === 0 ? <Empty>No invoices yet.</Empty> : (inv.data ?? []).map((i) => (
        <div key={i.id} className="flex justify-between border-b border-line py-2 text-sm last:border-0">
          <span><Link to={`/invoices/${i.id}`} className="text-brand">{i.number}</Link> <span className="text-mute">{date(i.issued_on)}</span></span>
          <span>{money(i.total_paise)} <Badge>{i.status}</Badge></span>
        </div>)))}
      {tab === 'visits' && ((visits.data ?? []).length === 0 ? <Empty>No visits yet.</Empty> : <div className="text-sm">{(visits.data ?? []).map((v) => <div key={v.id} className="border-b border-line py-1.5 last:border-0">{dateTime(v.checked_in_at)}</div>)}</div>)}
      {tab === 'messages' && ((msgs.data ?? []).length === 0 ? <Empty>No messages yet.</Empty> : (msgs.data ?? []).map((n) => (
        <div key={n.id} className="border-b border-line py-2 text-sm last:border-0">{n.subject && <b>{n.subject}. </b>}{n.body}<div className="text-xs text-mute">{dateTime(n.created_at)}</div></div>)))}
    </Card>
  )
}

function GiveFeedback({ categories }: { categories: { value: string; label: string }[] }) {
  const [f, setF] = useState({ kind: 'feedback', category: '', message: '', rating: 0 })
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<unknown>(null)
  if (sent) return <Card><Notice tone="good">Thank you! The gym team will look into it.</Notice></Card>
  return (
    <Card title="Tell us how we're doing">
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })} aria-label="Type">
            <option value="feedback">Feedback</option><option value="suggestion">Suggestion</option><option value="complaint">Complaint</option><option value="praise">Praise</option></Select>
          <Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} aria-label="About"><option value="">About…</option>{categories.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</Select>
        </div>
        <Textarea rows={3} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} placeholder="What's on your mind?" aria-label="Message" />
        <Stars value={f.rating} onChange={(rating) => setF({ ...f, rating })} />
        <ErrorBox error={error} />
        <Button variant="primary" disabled={!f.message.trim()} onClick={async () => {
          try { await q(supabase.from('feedback').insert({ kind: f.kind, category: f.category || null, message: f.message.trim(), rating: f.rating || null })); setSent(true) } catch (e) { setError(e) }
        }}>Send</Button>
      </div>
    </Card>
  )
}
