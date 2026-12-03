import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Plus, Trash2 } from 'lucide-react'
import { Button, ErrorBox, Field, Input, Notice, Select } from './ui'
import { useAuth } from '../lib/auth'
import { date, money, rupees, toPaise, whatsappLink } from '../lib/format'
import { useLookup } from '../lib/settings'
import { q, rpc, supabase } from '../lib/supabase'

type Quote = {
  start_date: string; end_date: string; is_new: boolean; subtotal_paise: number; discount_paise: number; tax_paise: number
  tax_rate: number; round_off_paise: number; total_paise: number; needs_approval: boolean; coupon_applied: boolean
  lines: { kind: string; description: string; unit_paise: number; discount_paise: number; amount_paise: number }[]
  discounts: { name: string; amount_paise: number }[]
}
type Plan = { id: string; name: string; kind: string; price_paise: number | null; duration_days: number | null; duration_months: number | null; admission_fee_paise: number }

export default function SellPlan({ member, onDone }: { member: { id: string; name: string; phone: string }; onDone: () => void }) {
  const { can } = useAuth()
  const qc = useQueryClient()
  const modes = useLookup('payment_mode')
  const plans = useQuery({
    queryKey: ['catalogue'],
    queryFn: async () => (await q(supabase.from('plan_catalogue').select('id, name, kind, price_paise, duration_days, duration_months, admission_fee_paise')
      .eq('active', true).order('sort'))) as Plan[],
  })
  const trainers = useQuery({
    queryKey: ['trainers'],
    queryFn: async () => (await q(supabase.from('staff').select('id, name').eq('role', 'trainer').eq('active', true).order('name'))) as { id: string; name: string }[],
  })
  const [planId, setPlanId] = useState('')
  const [start, setStart] = useState('')
  const [coupon, setCoupon] = useState('')
  const [manual, setManual] = useState('')
  const [admission, setAdmission] = useState<'auto' | 'yes' | 'no'>('auto')
  const [trainer, setTrainer] = useState('')
  const [pays, setPays] = useState<{ mode: string; amount: string; reference: string }[]>([{ mode: 'cash', amount: '', reference: '' }])
  const [sendReceipt, setSendReceipt] = useState(true)
  const [quote, setQuote] = useState<Quote | null>(null)
  const [quoteErr, setQuoteErr] = useState<unknown>(null)
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<{ invoice_id: string; number: string; total_paise: number; end_date: string } | null>(null)
  const key = useMemo(() => crypto.randomUUID(), [])

  const manualPaise = toPaise(manual || '0') ?? 0
  useEffect(() => {
    if (!planId) { setQuote(null); return }
    const t = setTimeout(async () => {
      try {
        setQuoteErr(null)
        const res = await rpc<Quote>('price_quote', {
          p_member: member.id, p_plan: planId, p_start: start || null, p_coupon: coupon || null,
          p_manual_discount_paise: manualPaise, p_include_admission: admission === 'auto' ? null : admission === 'yes',
        })
        setQuote(res)
        setPays((p) => (p.length === 1 && !p[0].amount ? [{ ...p[0], amount: rupees(res.total_paise) }] : p))
      } catch (e) { setQuote(null); setQuoteErr(e) }
    }, 250)
    return () => clearTimeout(t)
  }, [planId, start, coupon, manualPaise, admission, member.id])

  const paidPaise = pays.reduce((s, p) => s + (toPaise(p.amount || '0') ?? 0), 0)
  const plan = plans.data?.find((p) => p.id === planId)

  async function save() {
    if (!quote) return
    setBusy(true); setError(null)
    try {
      if (pays.some((p) => p.amount && toPaise(p.amount) == null)) throw new Error('Check the payment amounts.')
      if (paidPaise > quote.total_paise) throw new Error('Payments are more than the total.')
      const res = await rpc<{ invoice_id: string; number: string; total_paise: number; end_date: string }>('sell_subscription', {
        p_member: member.id, p_plan: planId, p_start: quote.start_date, p_coupon: coupon || null,
        p_manual_discount_paise: manualPaise, p_include_admission: admission === 'auto' ? null : admission === 'yes',
        p_trainer: trainer || null, p_idempotency_key: key,
        p_payments: pays.filter((p) => toPaise(p.amount || '0')).map((p) => ({ mode: p.mode, amount_paise: toPaise(p.amount), reference: p.reference || null })),
      })
      if (sendReceipt && can('messages.send')) {
        await rpc('queue_event_message', { p_member: member.id, p_event: quote.is_new ? 'welcome' : 'receipt', p_invoice: res.invoice_id }).catch(() => undefined)
      }
      qc.invalidateQueries()
      setDone(res)
    } catch (e) { setError(e) } finally { setBusy(false) }
  }

  if (done) {
    const due = done.total_paise - paidPaise
    const text = `Hi ${member.name.split(' ')[0]}, thank you! Invoice ${done.number}: ${money(done.total_paise)}, paid ${money(paidPaise)}${due > 0 ? `, balance ${money(due)}` : ''}. Your plan runs till ${date(done.end_date)}.`
    return (
      <div className="space-y-4">
        <Notice tone="good">Saved. Invoice {done.number} for {money(done.total_paise)}. Plan runs till {date(done.end_date)}.</Notice>
        <div className="flex flex-wrap gap-2">
          <Link to={`/invoices/${done.invoice_id}`} target="_blank"><Button>Print invoice</Button></Link>
          <a href={whatsappLink(member.phone, text)} target="_blank" rel="noreferrer"><Button>Send on WhatsApp</Button></a>
          <Button variant="primary" onClick={onDone}>Done</Button>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Plan" className="sm:col-span-2">
          <Select value={planId} onChange={(e) => setPlanId(e.target.value)} autoFocus>
            <option value="">Choose a plan…</option>
            {(plans.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name} · {money(p.price_paise)}</option>)}
          </Select>
        </Field>
        <Field label="Start date" hint="Leave empty: renewals start the day after the current plan ends.">
          <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
        </Field>
        <Field label="Admission fee">
          <Select value={admission} onChange={(e) => setAdmission(e.target.value as 'auto')}>
            <option value="auto">Automatic (new members only)</option><option value="yes">Charge</option><option value="no">Waive</option>
          </Select>
        </Field>
        <Field label="Coupon code"><Input value={coupon} onChange={(e) => setCoupon(e.target.value.toUpperCase())} /></Field>
        <Field label="Counter discount (₹)"><Input inputMode="decimal" value={manual} onChange={(e) => setManual(e.target.value)} placeholder="0" /></Field>
        {(plan?.kind === 'pt' || plan?.kind === 'membership') && (
          <Field label="Trainer" className="sm:col-span-2">
            <Select value={trainer} onChange={(e) => setTrainer(e.target.value)}>
              <option value="">No trainer</option>
              {(trainers.data ?? []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </Select>
          </Field>
        )}
      </div>

      <ErrorBox error={quoteErr} />
      {quote && (
        <div className="rounded-xl border border-line bg-panel2 p-4 text-sm">
          <div className="mb-2 text-mute">{date(quote.start_date)} to {date(quote.end_date)} · {quote.is_new ? 'New member' : 'Renewal'}</div>
          {quote.lines.map((l, i) => (
            <div key={i} className="flex justify-between py-0.5"><span>{l.kind === 'admission' ? 'Admission fee' : plan?.name}</span><span className="num">{money(l.unit_paise)}</span></div>
          ))}
          {quote.discounts.map((d, i) => (
            <div key={i} className="flex justify-between py-0.5 text-good"><span>{d.name}</span><span className="num">−{money(d.amount_paise)}</span></div>
          ))}
          {manualPaise > 0 && <div className="flex justify-between py-0.5 text-good"><span>Counter discount</span><span className="num">−{money(manualPaise)}</span></div>}
          {quote.tax_paise > 0 && <div className="flex justify-between py-0.5 text-mute"><span>GST {quote.tax_rate}% (included or added per settings)</span><span className="num">{money(quote.tax_paise)}</span></div>}
          {quote.round_off_paise !== 0 && <div className="flex justify-between py-0.5 text-mute"><span>Round off</span><span className="num">{money(quote.round_off_paise)}</span></div>}
          <div className="mt-2 flex justify-between border-t border-line pt-2 text-base font-bold"><span>Total</span><span className="num">{money(quote.total_paise)}</span></div>
          {quote.needs_approval && !can('discount.override') && <div className="mt-2 text-warn">This discount is above your limit. Ask a manager to complete the sale.</div>}
        </div>
      )}

      {quote && (
        <div className="space-y-2">
          <div className="text-sm text-mute">Payment now</div>
          {pays.map((p, i) => (
            <div key={i} className="flex gap-2">
              <Select className="w-32" value={p.mode} onChange={(e) => setPays(pays.map((x, j) => (j === i ? { ...x, mode: e.target.value } : x)))}>
                {(modes.data ?? []).map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              </Select>
              <Input inputMode="decimal" placeholder="Amount ₹" value={p.amount} onChange={(e) => setPays(pays.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} />
              <Input placeholder="Ref (UPI id)" value={p.reference} onChange={(e) => setPays(pays.map((x, j) => (j === i ? { ...x, reference: e.target.value } : x)))} />
              {pays.length > 1 && <Button variant="ghost" aria-label="Remove payment" onClick={() => setPays(pays.filter((_, j) => j !== i))}><Trash2 size={16} /></Button>}
            </div>
          ))}
          <div className="flex items-center justify-between text-sm">
            <button type="button" className="flex items-center gap-1 text-brand" onClick={() => setPays([...pays, { mode: 'upi', amount: '', reference: '' }])}><Plus size={14} /> Split payment</button>
            <span className={paidPaise < quote.total_paise ? 'text-warn' : 'text-mute'}>
              {paidPaise < quote.total_paise ? `Balance due ${money(quote.total_paise - paidPaise)}` : 'Fully paid'}
            </span>
          </div>
          {can('messages.send') && (
            <label className="flex gap-2 text-sm"><input type="checkbox" checked={sendReceipt} onChange={(e) => setSendReceipt(e.target.checked)} /> Send {quote.is_new ? 'welcome message' : 'receipt'} to the member</label>
          )}
        </div>
      )}

      <ErrorBox error={error} />
      <Button variant="primary" className="w-full" disabled={!quote || busy || (quote.needs_approval && !can('discount.override'))} onClick={save}>
        {busy ? 'Saving…' : quote ? `Save sale · ${money(quote.total_paise)}` : 'Save sale'}
      </Button>
    </div>
  )
}
