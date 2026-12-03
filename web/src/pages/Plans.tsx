import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Modal, Notice, PageHeader, Select, Table, Td, Textarea } from '../components/ui'
import { useAuth } from '../lib/auth'
import { addDays, date, money, rupees, today, toPaise } from '../lib/format'
import { useLookup } from '../lib/settings'
import { q, supabase } from '../lib/supabase'

type Plan = {
  id: string; name: string; kind: string; category: string; duration_days: number | null; duration_months: number | null
  admission_fee_paise: number; slot_start: string | null; slot_end: string | null; visits_per_day: number | null; gender: string | null
  freeze_max_days: number; freeze_max_times: number; pt_sessions: number | null; description: string | null; active: boolean; sort: number
  price_paise: number | null; next_price_from: string | null; next_price_paise: number | null
}

export default function Plans() {
  const { can } = useAuth()
  const [edit, setEdit] = useState<Partial<Plan> | null>(null)
  const [price, setPrice] = useState<Plan | null>(null)
  const plans = useQuery({ queryKey: ['plans-admin'], queryFn: async () => (await q(supabase.from('plan_catalogue').select('*').order('sort'))) as Plan[] })
  const dur = (p: Plan) => (p.duration_months ? `${p.duration_months} month${p.duration_months > 1 ? 's' : ''}` : `${p.duration_days} days`)

  return (
    <>
      <PageHeader title="Plans & prices" subtitle="Price changes apply to new sales only. Existing members keep what they paid."
        actions={can('plans.write') && <Button variant="primary" onClick={() => setEdit({ kind: 'membership', category: 'gym', duration_months: 1, admission_fee_paise: 0, freeze_max_days: 0, freeze_max_times: 0, active: true, sort: 100 })}><Plus size={16} /> New plan</Button>} />
      <Card>
        <ErrorBox error={plans.error} />
        <Table head={['Plan', 'Type', 'Duration', 'Price', 'Admission', 'Rules', '', '']} empty={plans.data?.length === 0 && <Empty>No plans yet.</Empty>}>
          {(plans.data ?? []).map((p) => (
            <tr key={p.id} className={p.active ? '' : 'opacity-50'}>
              <Td className="font-medium">{p.name}{p.description && <div className="text-xs text-mute">{p.description}</div>}</Td>
              <Td className="capitalize">{p.kind === 'pt' ? 'PT' : p.kind}</Td>
              <Td>{dur(p)}</Td>
              <Td className="num">{money(p.price_paise)}{p.next_price_from && <div className="text-xs text-warn">{money(p.next_price_paise)} from {date(p.next_price_from)}</div>}</Td>
              <Td className="num">{p.admission_fee_paise ? money(p.admission_fee_paise) : '—'}</Td>
              <Td className="text-xs text-mute">
                {p.slot_start && <div>{p.slot_start.slice(0, 5)} to {p.slot_end?.slice(0, 5)}</div>}
                {p.freeze_max_days > 0 && <div>Freeze {p.freeze_max_days} days, {p.freeze_max_times}×</div>}
                {p.pt_sessions && <div>{p.pt_sessions} sessions</div>}
                {p.gender && <div>{p.gender} only</div>}
              </Td>
              <Td>{!p.active && <Badge>archived</Badge>}</Td>
              <Td className="whitespace-nowrap">{can('plans.write') && <>
                <Button size="sm" variant="ghost" onClick={() => setEdit(p)}>Edit</Button>
                <Button size="sm" variant="ghost" onClick={() => setPrice(p)}>Change price</Button>
              </>}</Td>
            </tr>
          ))}
        </Table>
      </Card>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit plan' : 'New plan'} wide>
        {edit && <PlanForm plan={edit} onDone={() => setEdit(null)} />}
      </Modal>
      <Modal open={!!price} onClose={() => setPrice(null)} title={`Change price: ${price?.name}`}>
        {price && <PriceForm plan={price} onDone={() => setPrice(null)} />}
      </Modal>
    </>
  )
}

function PlanForm({ plan, onDone }: { plan: Partial<Plan>; onDone: () => void }) {
  const qc = useQueryClient()
  const cats = useLookup('plan_category')
  const [p, setP] = useState<Partial<Plan>>(plan)
  const [unit, setUnit] = useState<'months' | 'days'>(plan.duration_days ? 'days' : 'months')
  const [len, setLen] = useState(String(plan.duration_days ?? plan.duration_months ?? 1))
  const [adm, setAdm] = useState(rupees(plan.admission_fee_paise ?? 0))
  const [startPrice, setStartPrice] = useState('')
  const [error, setError] = useState<unknown>(null)
  const set = (k: keyof Plan) => (e: { target: { value: string } }) => setP({ ...p, [k]: e.target.value === '' ? null : e.target.value })

  async function save() {
    try {
      const row = {
        name: p.name, kind: p.kind, category: p.category, description: p.description ?? null,
        duration_months: unit === 'months' ? Number(len) : null, duration_days: unit === 'days' ? Number(len) : null,
        admission_fee_paise: toPaise(adm || '0') ?? 0, slot_start: p.slot_start || null, slot_end: p.slot_end || null,
        visits_per_day: p.visits_per_day ? Number(p.visits_per_day) : null, gender: p.gender || null,
        freeze_max_days: Number(p.freeze_max_days ?? 0), freeze_max_times: Number(p.freeze_max_times ?? 0),
        pt_sessions: p.pt_sessions ? Number(p.pt_sessions) : null, active: p.active ?? true, sort: Number(p.sort ?? 100),
      }
      if (!row.name) throw new Error('Give the plan a name.')
      if (p.id) await q(supabase.from('plans').update(row).eq('id', p.id))
      else {
        const pr = toPaise(startPrice)
        if (pr == null) throw new Error('Enter the price.')
        const created = await q(supabase.from('plans').insert(row).select('id').single())
        await q(supabase.from('plan_prices').insert({ plan_id: created.id, price_paise: pr, effective_from: today() }))
      }
      qc.invalidateQueries(); onDone()
    } catch (e) { setError(e) }
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name"><Input value={p.name ?? ''} onChange={set('name')} /></Field>
        <Field label="Type">
          <Select value={p.kind} onChange={set('kind')}><option value="membership">Membership</option><option value="pt">Personal training pack</option><option value="addon">Add-on (locker, towel…)</option></Select>
        </Field>
        <Field label="Category"><Select value={p.category} onChange={set('category')}>{(cats.data ?? []).map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</Select></Field>
        <Field label="Duration">
          <div className="flex gap-2"><Input inputMode="numeric" value={len} onChange={(e) => setLen(e.target.value.replace(/\D/g, ''))} />
            <Select value={unit} onChange={(e) => setUnit(e.target.value as 'days')}><option value="months">months</option><option value="days">days</option></Select></div>
        </Field>
        {!p.id && <Field label="Price ₹"><Input inputMode="decimal" value={startPrice} onChange={(e) => setStartPrice(e.target.value)} /></Field>}
        <Field label="Admission fee ₹" hint="Charged to new members only."><Input inputMode="decimal" value={adm} onChange={(e) => setAdm(e.target.value)} /></Field>
        <Field label="Entry from" hint="Leave empty for any time."><Input type="time" value={p.slot_start?.slice(0, 5) ?? ''} onChange={set('slot_start')} /></Field>
        <Field label="Entry until"><Input type="time" value={p.slot_end?.slice(0, 5) ?? ''} onChange={set('slot_end')} /></Field>
        <Field label="Freeze days allowed"><Input inputMode="numeric" value={String(p.freeze_max_days ?? 0)} onChange={set('freeze_max_days')} /></Field>
        <Field label="Freezes allowed (times)"><Input inputMode="numeric" value={String(p.freeze_max_times ?? 0)} onChange={set('freeze_max_times')} /></Field>
        <Field label="Visits per day"><Input inputMode="numeric" value={String(p.visits_per_day ?? '')} onChange={set('visits_per_day')} placeholder="No limit" /></Field>
        <Field label="Only for"><Select value={p.gender ?? ''} onChange={set('gender')}><option value="">Everyone</option><option value="female">Women</option><option value="male">Men</option></Select></Field>
        {p.kind === 'pt' && <Field label="PT sessions in pack"><Input inputMode="numeric" value={String(p.pt_sessions ?? '')} onChange={set('pt_sessions')} /></Field>}
        <Field label="Display order"><Input inputMode="numeric" value={String(p.sort ?? 100)} onChange={set('sort')} /></Field>
        <Field label="Description" className="sm:col-span-2"><Textarea rows={2} value={p.description ?? ''} onChange={set('description')} /></Field>
      </div>
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={p.active ?? true} onChange={(e) => setP({ ...p, active: e.target.checked })} /> Available for sale</label>
      <ErrorBox error={error} />
      <Button variant="primary" className="w-full" onClick={save}>Save plan</Button>
    </div>
  )
}

function PriceForm({ plan, onDone }: { plan: Plan; onDone: () => void }) {
  const qc = useQueryClient()
  const [amount, setAmount] = useState(rupees(plan.price_paise ?? 0))
  const [from, setFrom] = useState(addDays(today(), 1))
  const [error, setError] = useState<unknown>(null)
  return (
    <div className="space-y-3">
      <Notice>Current price {money(plan.price_paise)}. The new price applies to sales starting on or after the date you pick.</Notice>
      <div className="grid grid-cols-2 gap-3">
        <Field label="New price ₹"><Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="From"><Input type="date" min={today()} value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
      </div>
      <ErrorBox error={error} />
      <Button variant="primary" className="w-full" onClick={async () => {
        try {
          const p = toPaise(amount); if (p == null) throw new Error('Enter a price.')
          await q(supabase.from('plan_prices').upsert({ plan_id: plan.id, price_paise: p, effective_from: from }, { onConflict: 'plan_id,effective_from' }))
          qc.invalidateQueries(); onDone()
        } catch (e) { setError(e) }
      }}>Schedule price</Button>
    </div>
  )
}
