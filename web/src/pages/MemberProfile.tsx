import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import QRCode from 'qrcode'
import { MessageCircle, Pencil, QrCode, ScanLine, ShoppingCart, Snowflake, Wallet } from 'lucide-react'
import MemberForm, { type MemberRow } from '../components/MemberForm'
import SellPlan from '../components/SellPlan'
import { Avatar, Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, Modal, Notice, Select, Table, Tabs, Td, Textarea } from '../components/ui'
import { useAuth } from '../lib/auth'
import { addDays, date, dateTime, money, rupees, today, toPaise, whatsappLink } from '../lib/format'
import { callFunction } from '../lib/functions'
import { useLookup, useSettings } from '../lib/settings'
import { q, rpc, supabase } from '../lib/supabase'

type Overview = MemberRow & { id: string; code: string; status: string; current_plan_name: string | null; current_subscription_id: string | null; paid_until: string | null; due_paise: number; last_visit: string | null; created_at: string; flag: string | null }
type Sub = { id: string; start_date: string; end_date: string; original_end_date: string; status: string; price_paise: number; cancel_reason: string | null; plans: { name: string; kind: string; freeze_max_days: number }; subscription_freezes: { from_date: string; days: number; reason: string | null }[]; trainer: { name: string } | null }
type Inv = { id: string; number: string; issued_on: string; total_paise: number; paid_paise: number; refunded_paise: number; status: string; payments: { id: string; receipt_number: string; paid_on: string; amount_paise: number; mode: string }[]
  refunds: { id: string; number: string; refunded_on: string; amount_paise: number; mode: string; reason: string }[] }
type Tab = 'plans' | 'payments' | 'visits' | 'messages' | 'progress' | 'notes'

export default function MemberProfile() {
  const { id = '' } = useParams()
  const { can } = useAuth()
  const qc = useQueryClient()
  const [params, setParams] = useSearchParams()
  const [tab, setTab] = useState<Tab>('plans')
  const [modal, setModal] = useState<'' | 'sell' | 'edit' | 'pay' | 'freeze' | 'qr' | 'wa' | 'refund' | 'link'>(params.get('sell') ? 'sell' : '')
  const settings = useSettings()
  const [refundInv, setRefundInv] = useState<Inv | null>(null)
  const onlinePay = Boolean(settings.data?.online_payments?.enabled)

  const m = useQuery({ queryKey: ['member', id], queryFn: async () => (await q(supabase.from('member_overview').select('*').eq('id', id).single())) as Overview })
  const subs = useQuery({
    queryKey: ['member', id, 'subs'],
    queryFn: async () => (await q(supabase.from('subscriptions').select('*, plans(name, kind, freeze_max_days), subscription_freezes(from_date, days, reason), trainer:staff(name)')
      .eq('member_id', id).order('start_date', { ascending: false }))) as unknown as Sub[],
  })
  const invs = useQuery({
    queryKey: ['member', id, 'invoices'],
    enabled: can('payments.create') || can('payments.read'),
    queryFn: async () => (await q(supabase.from('invoices').select('id, number, issued_on, total_paise, paid_paise, refunded_paise, status, payments(id, receipt_number, paid_on, amount_paise, mode), refunds(id, number, refunded_on, amount_paise, mode, reason)')
      .eq('member_id', id).order('issued_on', { ascending: false }))) as Inv[],
  })

  function close() {
    setModal('')
    if (params.get('sell')) { params.delete('sell'); setParams(params, { replace: true }) }
  }

  if (m.isLoading) return <Loading />
  if (m.error || !m.data) return <ErrorBox error={m.error ?? 'Member not found'} />
  const mem = m.data
  const openInv = (invs.data ?? []).filter((i) => i.status === 'issued' || i.status === 'partial')
  const currentSub = (subs.data ?? []).find((s) => s.id === mem.current_subscription_id)

  async function checkIn() {
    const res = await rpc<{ ok: boolean; reason?: string }>('check_in', { p_member: id, p_method: 'manual' })
    alertBox(res.ok ? `${mem.name} checked in.` : `Not allowed: ${res.reason}`)
    qc.invalidateQueries({ queryKey: ['member', id] })
  }

  return (
    <>
      <section className="glass animate-rise relative mb-6 overflow-hidden rounded-3xl p-5 sm:p-6">
        <div aria-hidden className="pointer-events-none absolute -top-20 -right-10 h-56 w-56 rounded-full bg-brand/20 blur-3xl" />
        <div className="relative flex flex-wrap items-start gap-4 sm:gap-5">
          <Avatar name={mem.name} size="lg" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-4xl leading-none font-extrabold uppercase italic">{mem.name}</h1>
              <Badge>{mem.status}</Badge>
            </div>
            <div className="mt-2 text-sm text-mute">
              {mem.code} · {mem.phone}{mem.email ? ` · ${mem.email}` : ''} · joined {date(mem.created_at)}
            </div>
            <div className="mt-3 flex flex-wrap gap-2 text-sm">
              <span className="rounded-xl border border-line bg-panel2 px-3 py-1.5">{mem.current_plan_name ? <>On <b>{mem.current_plan_name}</b></> : 'No current plan'}</span>
              {mem.paid_until && <span className="rounded-xl border border-line bg-panel2 px-3 py-1.5">Paid until <b>{date(mem.paid_until)}</b></span>}
              {mem.due_paise > 0 && <span className="rounded-xl border border-warn/30 bg-warn/10 px-3 py-1.5 text-warn">Due <b>{money(mem.due_paise)}</b></span>}
            </div>
          </div>
        </div>
        <div className="relative mt-5 flex flex-wrap gap-2">
          {can('sales.create') && <Button variant="primary" onClick={() => setModal('sell')}><ShoppingCart size={16} /> {mem.paid_until ? 'Renew / sell' : 'Sell plan'}</Button>}
          {can('payments.create') && openInv.length > 0 && <Button onClick={() => setModal('pay')}><Wallet size={16} /> Collect dues</Button>}
          {can('attendance.write') && <Button onClick={checkIn}><ScanLine size={16} /> Check in</Button>}
          {can('members.write') && currentSub && <Button onClick={() => setModal('freeze')}><Snowflake size={16} /> Freeze</Button>}
          <Button onClick={() => setModal('wa')}><MessageCircle size={16} /> WhatsApp</Button>
          <Button onClick={() => setModal('qr')}><QrCode size={16} /> QR card</Button>
          {can('members.write') && <Button onClick={() => setModal('edit')}><Pencil size={16} /> Edit</Button>}
        </div>
      </section>

      <Tabs<Tab> value={tab} onChange={setTab} tabs={[
        { value: 'plans', label: 'Plans' }, { value: 'payments', label: 'Invoices & payments' }, { value: 'visits', label: 'Visits' },
        { value: 'messages', label: 'Messages' }, { value: 'progress', label: 'Progress' }, { value: 'notes', label: 'Details & notes' },
      ]} />

      {tab === 'plans' && (
        <Card>
          <Table head={['Plan', 'From', 'To', 'Amount', 'Trainer', 'Status', '']} empty={subs.data?.length === 0 && <Empty>No plans yet.</Empty>}>
            {(subs.data ?? []).map((s) => (
              <tr key={s.id}>
                <Td className="font-medium">{s.plans.name}
                  {s.subscription_freezes.map((f, i) => <div key={i} className="text-xs text-info">Frozen {date(f.from_date)} for {f.days} days{f.reason ? ` (${f.reason})` : ''}</div>)}
                </Td>
                <Td>{date(s.start_date)}</Td>
                <Td>{date(s.end_date)}{s.end_date !== s.original_end_date && <div className="text-xs text-mute">was {date(s.original_end_date)}</div>}</Td>
                <Td className="num">{money(s.price_paise)}</Td>
                <Td>{s.trainer?.name ?? '—'}</Td>
                <Td><Badge>{s.status}</Badge>{s.cancel_reason && <div className="text-xs text-mute">{s.cancel_reason}</div>}</Td>
                <Td>{can('sales.cancel') && s.status === 'active' && <CancelSub id={s.id} />}</Td>
              </tr>
            ))}
          </Table>
        </Card>
      )}

      {tab === 'payments' && (
        <Card>
          {!invs.data ? <Empty>You can't see payments.</Empty> : (
            <Table head={['Invoice', 'Date', 'Total', 'Paid', 'Status', 'Payments', '']} empty={invs.data.length === 0 && <Empty>No invoices yet.</Empty>}>
              {invs.data.map((i) => (
                <tr key={i.id}>
                  <Td><Link className="font-medium text-brand" to={`/invoices/${i.id}`} target="_blank">{i.number}</Link></Td>
                  <Td>{date(i.issued_on)}</Td>
                  <Td className="num">{money(i.total_paise)}</Td>
                  <Td className="num">{money(i.paid_paise)}</Td>
                  <Td><Badge>{i.status}</Badge></Td>
                  <Td className="text-xs text-mute">{i.payments.map((p) => <div key={p.id}>{date(p.paid_on)} · {p.mode} · {money(p.amount_paise)}</div>)}
                    {i.refunds.map((r) => <div key={r.id} className="text-bad">{date(r.refunded_on)} · refund {r.number} · {money(r.amount_paise)} ({r.reason})</div>)}</Td>
                  <Td className="whitespace-nowrap">
                    {can('sales.cancel') && i.paid_paise - i.refunded_paise > 0 && <Button size="sm" variant="ghost" onClick={() => { setRefundInv(i); setModal('refund') }}>Refund</Button>}
                    {can('payments.create') && onlinePay && ['issued', 'partial'].includes(i.status) && <Button size="sm" variant="ghost" onClick={() => { setRefundInv(i); setModal('link') }}>Pay link</Button>}
                  </Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      )}

      {tab === 'visits' && <Visits memberId={id} />}
      {tab === 'messages' && <MemberMessages memberId={id} />}
      {tab === 'progress' && <Progress memberId={id} />}
      {tab === 'notes' && <Notes member={mem} />}

      <Modal open={modal === 'sell'} onClose={close} title={`Sell a plan to ${mem.name}`} wide>
        <SellPlan member={mem} onDone={close} />
      </Modal>
      <Modal open={modal === 'edit'} onClose={close} title="Edit member" wide>
        <MemberForm initial={mem} onSaved={close} />
      </Modal>
      <Modal open={modal === 'pay'} onClose={close} title="Collect dues">
        <CollectDues invoices={openInv} onDone={() => { close(); qc.invalidateQueries() }} />
      </Modal>
      <Modal open={modal === 'freeze'} onClose={close} title="Freeze plan">
        {currentSub && <Freeze sub={currentSub} onDone={() => { close(); qc.invalidateQueries() }} />}
      </Modal>
      <Modal open={modal === 'qr'} onClose={close} title="Member QR card">
        <QrCard code={mem.code} name={mem.name} gym={String(settings.data?.business?.name ?? 'AlphaLand')} />
      </Modal>
      <Modal open={modal === 'refund'} onClose={close} title={`Refund on ${refundInv?.number ?? ''}`}>
        {refundInv && <Refund inv={refundInv} onDone={() => { close(); qc.invalidateQueries() }} />}
      </Modal>
      <Modal open={modal === 'link'} onClose={close} title="Online payment link">
        {refundInv && <PayLink invoiceId={refundInv.id} phone={mem.phone} name={mem.name} />}
      </Modal>
      <Modal open={modal === 'wa'} onClose={close} title="Send on WhatsApp">
        <WhatsAppComposer member={mem} />
      </Modal>
    </>
  )
}

function Refund({ inv, onDone }: { inv: Inv; onDone: () => void }) {
  const modes = useLookup('payment_mode')
  const reasons = useLookup('refund_reason')
  const left = inv.paid_paise - inv.refunded_paise
  const [amount, setAmount] = useState(rupees(left))
  const [mode, setMode] = useState('cash')
  const [reason, setReason] = useState('')
  const [cancel, setCancel] = useState(false)
  const [error, setError] = useState<unknown>(null)
  return (
    <div className="space-y-3">
      <p className="text-sm text-mute">Paid {money(inv.paid_paise)}{inv.refunded_paise > 0 && `, already refunded ${money(inv.refunded_paise)}`}. A credit note is numbered and kept with the invoice.</p>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Refund ₹"><Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Paid back by"><Select value={mode} onChange={(e) => setMode(e.target.value)}>{(modes.data ?? []).map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</Select></Field>
      </div>
      <Field label="Reason">
        <Select value={reason} onChange={(e) => setReason(e.target.value)}>
          <option value="">Choose…</option>{(reasons.data ?? []).map((r) => <option key={r.value} value={r.label}>{r.label}</option>)}
        </Select>
      </Field>
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={cancel} onChange={(e) => setCancel(e.target.checked)} /> Also cancel the plan on this invoice (nothing more will be due)</label>
      <ErrorBox error={error} />
      <Button variant="danger" className="w-full" disabled={!reason} onClick={async () => {
        try {
          const paise = toPaise(amount) ?? 0
          const r = await rpc<{ number: string | null }>('refund_invoice', { p_invoice: inv.id, p_amount_paise: paise, p_mode: mode, p_reason: reason, p_cancel_plan: cancel })
          alertBox(r.number ? `Refund saved as ${r.number}.` : 'Plan cancelled.'); onDone()
        } catch (e) { setError(e) }
      }}>Save refund</Button>
    </div>
  )
}

function PayLink({ invoiceId, phone, name }: { invoiceId: string; phone: string; name: string }) {
  const [link, setLink] = useState<{ url: string; amount_paise: number; description: string } | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  if (link) {
    const text = `Hi ${name.split(' ')[0]}, here is the link to pay ${money(link.amount_paise)} (${link.description}): ${link.url}`
    return (
      <div className="space-y-3">
        <Notice tone="good">Link ready. It is marked paid here automatically when the member pays.</Notice>
        <Input readOnly value={link.url} onFocus={(e) => e.target.select()} />
        <a href={whatsappLink(phone, text)} target="_blank" rel="noreferrer"><Button variant="primary" className="w-full">Send on WhatsApp</Button></a>
      </div>
    )
  }
  return (
    <div className="space-y-3">
      <p className="text-sm text-mute">Creates a Razorpay link for the balance on this invoice. Razorpay keeps about 2% as its fee, which is added to expenses.</p>
      <ErrorBox error={error} />
      <Button variant="primary" className="w-full" disabled={busy} onClick={async () => {
        setBusy(true)
        try { setLink(await callFunction('payment-link', { invoice_id: invoiceId })) } catch (e) { setError(e) } finally { setBusy(false) }
      }}>{busy ? 'Creating…' : 'Create payment link'}</Button>
    </div>
  )
}

function alertBox(msg: string) {
  // Lightweight toast without a library
  const el = document.createElement('div')
  el.textContent = msg
  el.className = 'glass-strong animate-rise fixed bottom-24 left-1/2 z-[60] -translate-x-1/2 rounded-2xl px-4 py-3 text-sm font-medium lg:bottom-6'
  document.body.appendChild(el)
  setTimeout(() => el.remove(), 3500)
}

function CancelSub({ id }: { id: string }) {
  const qc = useQueryClient()
  const reasons = useLookup('cancel_reason')
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<unknown>(null)
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>Cancel</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Cancel plan">
        <div className="space-y-3">
          <Notice tone="warn">Cancelling stops the plan now. An unpaid invoice is cancelled too; refunds of money already paid are handled separately.</Notice>
          <Field label="Reason">
            <Select value={reason} onChange={(e) => setReason(e.target.value)}>
              <option value="">Choose…</option>
              {(reasons.data ?? []).map((r) => <option key={r.value} value={r.label}>{r.label}</option>)}
            </Select>
          </Field>
          <ErrorBox error={error} />
          <Button variant="danger" className="w-full" disabled={!reason} onClick={async () => {
            try { await rpc('cancel_subscription', { p_subscription: id, p_reason: reason }); setOpen(false); qc.invalidateQueries() } catch (e) { setError(e) }
          }}>Cancel plan</Button>
        </div>
      </Modal>
    </>
  )
}

export function CollectDues({ invoices, onDone }: { invoices: { id: string; number: string; total_paise: number; paid_paise: number }[]; onDone: () => void }) {
  const modes = useLookup('payment_mode')
  const [inv, setInv] = useState(invoices[0]?.id ?? '')
  const current = invoices.find((i) => i.id === inv)
  const [amount, setAmount] = useState(current ? rupees(current.total_paise - current.paid_paise) : '')
  const [mode, setMode] = useState('cash')
  const [ref, setRef] = useState('')
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (current) setAmount(rupees(current.total_paise - current.paid_paise)) }, [inv]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="space-y-3">
      <Field label="Invoice">
        <Select value={inv} onChange={(e) => setInv(e.target.value)}>
          {invoices.map((i) => <option key={i.id} value={i.id}>{i.number} · due {money(i.total_paise - i.paid_paise)}</option>)}
        </Select>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Amount ₹"><Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Mode">
          <Select value={mode} onChange={(e) => setMode(e.target.value)}>{(modes.data ?? []).map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</Select>
        </Field>
      </div>
      <Field label="Reference (optional)"><Input value={ref} onChange={(e) => setRef(e.target.value)} /></Field>
      <ErrorBox error={error} />
      <Button variant="primary" className="w-full" disabled={busy} onClick={async () => {
        const p = toPaise(amount)
        if (!p || p <= 0) return setError(new Error('Enter an amount.'))
        setBusy(true)
        try { await rpc('record_payment', { p_invoice: inv, p_amount_paise: p, p_mode: mode, p_reference: ref || null }); onDone() } catch (e) { setError(e) } finally { setBusy(false) }
      }}>Record payment</Button>
    </div>
  )
}

function Freeze({ sub, onDone }: { sub: Sub; onDone: () => void }) {
  const reasons = useLookup('freeze_reason')
  const used = sub.subscription_freezes.reduce((s, f) => s + f.days, 0)
  const [from, setFrom] = useState(today())
  const [days, setDays] = useState('7')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<unknown>(null)
  return (
    <div className="space-y-3">
      <Notice>{sub.plans.name}: {sub.plans.freeze_max_days} freeze days allowed, {used} used. The end date moves by the frozen days.</Notice>
      <div className="grid grid-cols-2 gap-3">
        <Field label="From"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="Days" hint={days && Number(days) > 0 ? `Back on ${date(addDays(from, Number(days)))}` : undefined}><Input inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ''))} /></Field>
      </div>
      <Field label="Reason">
        <Select value={reason} onChange={(e) => setReason(e.target.value)}>
          <option value="">—</option>{(reasons.data ?? []).map((r) => <option key={r.value} value={r.label}>{r.label}</option>)}
        </Select>
      </Field>
      <ErrorBox error={error} />
      <Button variant="primary" className="w-full" onClick={async () => {
        try { await rpc('freeze_subscription', { p_subscription: sub.id, p_from: from, p_days: Number(days), p_reason: reason || null }); onDone() } catch (e) { setError(e) }
      }}>Freeze plan</Button>
    </div>
  )
}

function QrCard({ code, name, gym }: { code: string; name: string; gym: string }) {
  const [src, setSrc] = useState('')
  useEffect(() => { QRCode.toDataURL(code, { margin: 1, width: 320 }).then(setSrc) }, [code])
  return (
    <div className="space-y-3 text-center">
      <div className="mx-auto w-64 rounded-xl bg-white p-4 text-black">
        {src && <img src={src} alt={`QR code for ${code}`} className="mx-auto w-48" />}
        <div className="mt-2 font-bold">{name}</div>
        <div className="text-sm">{code}</div>
        <div className="text-xs text-gray-600">{gym}</div>
      </div>
      <p className="text-sm text-mute">Members show this at the desk to check in. Send it on WhatsApp as an image, or print it.</p>
      <div className="flex justify-center gap-2">
        {src && <a href={src} download={`${code}.png`}><Button>Download</Button></a>}
        <Button onClick={() => window.print()}>Print</Button>
      </div>
    </div>
  )
}

function WhatsAppComposer({ member }: { member: Overview }) {
  const settings = useSettings()
  const templates = useQuery({
    queryKey: ['templates', 'whatsapp'],
    queryFn: async () => (await q(supabase.from('message_templates').select('event, body').eq('channel', 'whatsapp').eq('active', true))) as { event: string; body: string }[],
  })
  const [text, setText] = useState('')
  const vars = {
    member_name: member.name.split(' ')[0], member_full_name: member.name, member_code: member.code, plan: member.current_plan_name ?? '',
    expiry_date: date(member.paid_until), due_amount: rupees(member.due_paise), gym_name: String(settings.data?.business?.name ?? ''),
    upi_id: String(settings.data?.business?.upi_id ?? ''),
    days_left: member.paid_until ? Math.max(0, Math.round((new Date(member.paid_until).getTime() - new Date(today()).getTime()) / 86400000)) : 0,
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {(templates.data ?? []).map((t) => (
          <Button key={t.event} size="sm" onClick={() => setText(t.body.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String((vars as Record<string, unknown>)[k] ?? '')))}>
            {t.event.replace(/_/g, ' ')}
          </Button>
        ))}
      </div>
      <Textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder="Type a message or pick a template" />
      <a href={whatsappLink(member.phone, text)} target="_blank" rel="noreferrer" className="block"><Button variant="primary" className="w-full" disabled={!text}>Open WhatsApp</Button></a>
      <p className="text-xs text-mute">Opens WhatsApp on this device with the message filled in. Free: it is sent from the gym phone, not through the paid API.</p>
    </div>
  )
}

function Visits({ memberId }: { memberId: string }) {
  const v = useQuery({
    queryKey: ['member', memberId, 'visits'],
    queryFn: async () => (await q(supabase.from('attendance').select('id, checked_in_at, method, overridden').eq('member_id', memberId).order('checked_in_at', { ascending: false }).limit(100))) as { id: string; checked_in_at: string; method: string; overridden: boolean }[],
  })
  return (
    <Card title={`Last ${v.data?.length ?? 0} visits`}>
      <Table head={['When', 'How', '']} empty={v.data?.length === 0 && <Empty>No visits yet.</Empty>}>
        {(v.data ?? []).map((a) => <tr key={a.id}><Td>{dateTime(a.checked_in_at)}</Td><Td className="uppercase text-mute">{a.method}</Td><Td>{a.overridden && <Badge tone="pending">let in by manager</Badge>}</Td></tr>)}
      </Table>
    </Card>
  )
}

function MemberMessages({ memberId }: { memberId: string }) {
  const n = useQuery({
    queryKey: ['member', memberId, 'messages'],
    queryFn: async () => (await q(supabase.from('notifications').select('id, event, channel, body, status, created_at').eq('member_id', memberId).order('created_at', { ascending: false }).limit(100))) as { id: string; event: string; channel: string; body: string; status: string; created_at: string }[],
  })
  return (
    <Card>
      <Table head={['When', 'Message', 'Channel', 'Status']} empty={n.data?.length === 0 && <Empty>No messages yet.</Empty>}>
        {(n.data ?? []).map((x) => <tr key={x.id}><Td className="whitespace-nowrap">{dateTime(x.created_at)}</Td><Td className="max-w-md text-mute">{x.body}</Td><Td>{x.channel.replace('_', ' ')}</Td><Td><Badge>{x.status}</Badge></Td></tr>)}
      </Table>
    </Card>
  )
}

function Progress({ memberId }: { memberId: string }) {
  const { can } = useAuth()
  const qc = useQueryClient()
  type M = { id: string; measured_on: string; weight_kg: number | null; height_cm: number | null; body_fat_percent: number | null; chest_cm: number | null; waist_cm: number | null; arms_cm: number | null }
  const list = useQuery({ queryKey: ['member', memberId, 'measurements'], queryFn: async () => (await q(supabase.from('measurements').select('*').eq('member_id', memberId).order('measured_on', { ascending: false }))) as M[] })
  const [f, setF] = useState<Record<string, string>>({ measured_on: today() })
  const [error, setError] = useState<unknown>(null)
  const bmi = (m: M) => (m.weight_kg && m.height_cm ? (m.weight_kg / (m.height_cm / 100) ** 2).toFixed(1) : '—')
  const fields: [string, string][] = [['weight_kg', 'Weight kg'], ['height_cm', 'Height cm'], ['body_fat_percent', 'Body fat %'], ['chest_cm', 'Chest cm'], ['waist_cm', 'Waist cm'], ['arms_cm', 'Arms cm']]
  return (
    <div className="space-y-4">
      {(can('members.write') || can('pt.write')) && (
        <Card title="Add measurement">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Field label="Date"><Input type="date" value={f.measured_on} onChange={(e) => setF({ ...f, measured_on: e.target.value })} /></Field>
            {fields.map(([k, l]) => <Field key={k} label={l}><Input inputMode="decimal" value={f[k] ?? ''} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>)}
          </div>
          <ErrorBox error={error} />
          <Button className="mt-3" variant="primary" onClick={async () => {
            try {
              const row: Record<string, unknown> = { member_id: memberId, measured_on: f.measured_on }
              for (const [k] of fields) if (f[k]) row[k] = Number(f[k])
              await q(supabase.from('measurements').insert(row)); setF({ measured_on: today() }); qc.invalidateQueries({ queryKey: ['member', memberId, 'measurements'] })
            } catch (e) { setError(e) }
          }}>Save</Button>
        </Card>
      )}
      <Card>
        <Table head={['Date', 'Weight', 'BMI', 'Body fat', 'Chest', 'Waist', 'Arms']} empty={list.data?.length === 0 && <Empty>No measurements yet.</Empty>}>
          {(list.data ?? []).map((m) => (
            <tr key={m.id} className="num"><Td>{date(m.measured_on)}</Td><Td>{m.weight_kg ?? '—'}</Td><Td>{bmi(m)}</Td><Td>{m.body_fat_percent ?? '—'}</Td><Td>{m.chest_cm ?? '—'}</Td><Td>{m.waist_cm ?? '—'}</Td><Td>{m.arms_cm ?? '—'}</Td></tr>
          ))}
        </Table>
      </Card>
    </div>
  )
}

function Notes({ member }: { member: Overview }) {
  const { can } = useAuth()
  const qc = useQueryClient()
  const notes = useQuery({ queryKey: ['member', member.id, 'notes'], queryFn: async () => (await q(supabase.from('member_notes').select('id, body, created_at').eq('member_id', member.id).order('created_at', { ascending: false }))) as { id: string; body: string; created_at: string }[] })
  const [body, setBody] = useState('')
  const rows: [string, string | null | undefined][] = [
    ['Gender', member.gender], ['Date of birth', member.dob ? date(member.dob) : null], ['Category', member.category], ['Address', member.address],
    ['Emergency contact', [member.emergency_name, member.emergency_phone].filter(Boolean).join(' · ')], ['Blood group', member.blood_group],
    ['Medical notes', member.medical_notes], ['ID proof', [member.id_proof_type, member.id_proof_number].filter(Boolean).join(' · ')],
    ['Privacy consent', member.privacy_accepted_at ? dateTime(member.privacy_accepted_at) : 'Not recorded'],
    ['Waiver signed', member.waiver_signed_at ? dateTime(member.waiver_signed_at) : 'Not recorded'],
    ['WhatsApp reminders', member.whatsapp_opt_in ? 'Yes' : 'No'], ['Offers', member.marketing_opt_in ? 'Yes' : 'No'],
  ]
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Details">
        <dl className="grid grid-cols-[140px_1fr] gap-y-2 text-sm">
          {rows.map(([k, v]) => <div key={k} className="contents"><dt className="text-mute">{k}</dt><dd>{v || '—'}</dd></div>)}
        </dl>
      </Card>
      <Card title="Notes">
        {can('members.write') && (
          <div className="mb-3 flex gap-2">
            <Input value={body} onChange={(e) => setBody(e.target.value)} placeholder="Add a note" />
            <Button onClick={async () => { if (!body.trim()) return; await q(supabase.from('member_notes').insert({ member_id: member.id, body: body.trim() })); setBody(''); qc.invalidateQueries({ queryKey: ['member', member.id, 'notes'] }) }}>Add</Button>
          </div>
        )}
        {(notes.data ?? []).map((n) => <div key={n.id} className="border-t border-line py-2 text-sm"><div className="text-xs text-mute">{dateTime(n.created_at)}</div>{n.body}</div>)}
        {notes.data?.length === 0 && <Empty>No notes.</Empty>}
      </Card>
    </div>
  )
}
