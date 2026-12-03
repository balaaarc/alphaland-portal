import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Modal, PageHeader, Select, Table, Td, Textarea } from '../components/ui'
import { date, money, rupees, toPaise } from '../lib/format'
import { useLookup } from '../lib/settings'
import { q, supabase } from '../lib/supabase'

type Rule = {
  id?: string; name: string; kind: 'percent' | 'flat'; value: number; applies_to: string[]; plan_ids: string[] | null; plan_categories: string[] | null
  member_categories: string[] | null; customer_type: string; early_renewal_days: number | null; min_duration_days: number | null
  valid_from: string | null; valid_to: string | null; max_cap_paise: number | null; priority: number; stackable: boolean; requires_coupon: boolean
  usage_limit_total: number | null; usage_limit_per_member: number | null; active: boolean; notes: string | null
  coupons?: { id: string; code: string; used_count: number; usage_limit: number | null; active: boolean }[]
}

const blank: Rule = { name: '', kind: 'percent', value: 10, applies_to: ['plan'], plan_ids: null, plan_categories: null, member_categories: null,
  customer_type: 'any', early_renewal_days: null, min_duration_days: null, valid_from: null, valid_to: null, max_cap_paise: null, priority: 100,
  stackable: false, requires_coupon: false, usage_limit_total: null, usage_limit_per_member: null, active: true, notes: null }

export default function Discounts() {
  const [edit, setEdit] = useState<Rule | null>(null)
  const rules = useQuery({ queryKey: ['discount-rules'], queryFn: async () => (await q(supabase.from('discount_rules').select('*, coupons(id, code, used_count, usage_limit, active)').order('priority'))) as Rule[] })
  const plans = useQuery({ queryKey: ['plans-min'], queryFn: async () => (await q(supabase.from('plans').select('id, name').order('sort'))) as { id: string; name: string }[] })
  const planName = (id: string) => plans.data?.find((p) => p.id === id)?.name ?? '?'

  return (
    <>
      <PageHeader title="Discounts & coupons" subtitle="Rules apply automatically at the counter in priority order (lowest number first). A non-stackable rule stops the rest."
        actions={<Button variant="primary" onClick={() => setEdit(blank)}><Plus size={16} /> New rule</Button>} />
      <Card>
        <ErrorBox error={rules.error} />
        <Table head={['Priority', 'Rule', 'Discount', 'Who gets it', 'Valid', 'Coupons', '']} empty={rules.data?.length === 0 && <Empty>No discount rules.</Empty>}>
          {(rules.data ?? []).map((r) => (
            <tr key={r.id} className={r.active ? '' : 'opacity-50'}>
              <Td className="num">{r.priority}</Td>
              <Td className="font-medium">{r.name}{r.stackable && <div className="text-xs text-mute">stacks with others</div>}</Td>
              <Td className="num">{r.kind === 'percent' ? `${r.value}%` : money(r.value * 100)}{r.max_cap_paise ? <div className="text-xs text-mute">max {money(r.max_cap_paise)}</div> : null}
                <div className="text-xs text-mute">on {r.applies_to.join(' + ')}</div></Td>
              <Td className="text-xs text-mute">
                {r.member_categories && <div>{r.member_categories.join(', ')}</div>}
                {r.customer_type !== 'any' && <div>{r.customer_type} members</div>}
                {r.early_renewal_days && <div>renewing {r.early_renewal_days}+ days early</div>}
                {r.plan_ids && <div>{r.plan_ids.map(planName).join(', ')}</div>}
                {r.plan_categories && <div>{r.plan_categories.join(', ')} plans</div>}
                {r.requires_coupon && <div>coupon only</div>}
              </Td>
              <Td className="text-xs">{r.valid_from || r.valid_to ? `${date(r.valid_from)} to ${date(r.valid_to)}` : 'Always'}</Td>
              <Td className="text-xs">{(r.coupons ?? []).map((c) => <div key={c.id}><b>{c.code}</b> · {c.used_count}{c.usage_limit ? `/${c.usage_limit}` : ''} used</div>)}</Td>
              <Td>{!r.active && <Badge>off</Badge>} <Button size="sm" variant="ghost" onClick={() => setEdit(r)}>Edit</Button></Td>
            </tr>
          ))}
        </Table>
      </Card>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit discount rule' : 'New discount rule'} wide>
        {edit && <RuleForm rule={edit} plans={plans.data ?? []} onDone={() => setEdit(null)} />}
      </Modal>
    </>
  )
}

function RuleForm({ rule, plans, onDone }: { rule: Rule; plans: { id: string; name: string }[]; onDone: () => void }) {
  const qc = useQueryClient()
  const cats = useLookup('member_category')
  const [r, setR] = useState<Rule>(rule)
  const [value, setValue] = useState(String(rule.value))
  const [cap, setCap] = useState(rupees(rule.max_cap_paise))
  const [coupon, setCoupon] = useState('')
  const [error, setError] = useState<unknown>(null)
  const toggle = (arr: string[] | null, v: string) => { const s = new Set(arr ?? []); if (s.has(v)) s.delete(v); else s.add(v); return s.size ? [...s] : null }
  const num = (s: string) => (s === '' ? null : Number(s))

  async function save() {
    try {
      const row = { ...r, value: Number(value), max_cap_paise: cap ? toPaise(cap) : null }
      delete row.coupons; delete row.id
      if (!row.name) throw new Error('Name the rule.')
      if (!(row.value > 0)) throw new Error('Enter the discount.')
      if (row.requires_coupon && !rule.id && !coupon) throw new Error('Add a coupon code for a coupon-only rule.')
      let id = rule.id
      if (id) await q(supabase.from('discount_rules').update(row).eq('id', id))
      else id = (await q(supabase.from('discount_rules').insert(row).select('id').single())).id
      if (coupon) await q(supabase.from('coupons').insert({ code: coupon.toUpperCase().trim(), rule_id: id }))
      qc.invalidateQueries({ queryKey: ['discount-rules'] }); onDone()
    } catch (e) { setError(e) }
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Name" className="sm:col-span-3"><Input value={r.name} onChange={(e) => setR({ ...r, name: e.target.value })} /></Field>
        <Field label="Type"><Select value={r.kind} onChange={(e) => setR({ ...r, kind: e.target.value as 'flat' })}><option value="percent">Percent</option><option value="flat">Flat ₹</option></Select></Field>
        <Field label={r.kind === 'percent' ? 'Percent' : 'Amount ₹'}><Input inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} /></Field>
        <Field label="Maximum ₹ (optional)"><Input inputMode="decimal" value={cap} onChange={(e) => setCap(e.target.value)} /></Field>
        <Field label="Applies to">
          <div className="flex gap-3 pt-2 text-sm">
            {['plan', 'admission'].map((a) => <label key={a} className="flex gap-1"><input type="checkbox" checked={r.applies_to.includes(a)} onChange={() => setR({ ...r, applies_to: toggle(r.applies_to, a) ?? ['plan'] })} /> {a === 'plan' ? 'Plan price' : 'Admission'}</label>)}
          </div>
        </Field>
        <Field label="Members"><Select value={r.customer_type} onChange={(e) => setR({ ...r, customer_type: e.target.value })}><option value="any">New and renewing</option><option value="new">New only</option><option value="renewal">Renewals only</option></Select></Field>
        <Field label="Priority" hint="Lower runs first."><Input inputMode="numeric" value={String(r.priority)} onChange={(e) => setR({ ...r, priority: Number(e.target.value) || 0 })} /></Field>
        <Field label="Renewing at least N days early"><Input inputMode="numeric" value={r.early_renewal_days ?? ''} onChange={(e) => setR({ ...r, early_renewal_days: num(e.target.value) })} /></Field>
        <Field label="Plan of at least N days"><Input inputMode="numeric" value={r.min_duration_days ?? ''} onChange={(e) => setR({ ...r, min_duration_days: num(e.target.value) })} /></Field>
        <Field label="Uses per member"><Input inputMode="numeric" value={r.usage_limit_per_member ?? ''} onChange={(e) => setR({ ...r, usage_limit_per_member: num(e.target.value) })} /></Field>
        <Field label="Valid from"><Input type="date" value={r.valid_from ?? ''} onChange={(e) => setR({ ...r, valid_from: e.target.value || null })} /></Field>
        <Field label="Valid to"><Input type="date" value={r.valid_to ?? ''} onChange={(e) => setR({ ...r, valid_to: e.target.value || null })} /></Field>
        <Field label="Total uses"><Input inputMode="numeric" value={r.usage_limit_total ?? ''} onChange={(e) => setR({ ...r, usage_limit_total: num(e.target.value) })} /></Field>
      </div>
      <Field label="Only for member categories (none ticked = everyone)">
        <div className="flex flex-wrap gap-3 text-sm">{(cats.data ?? []).map((c) => <label key={c.value} className="flex gap-1"><input type="checkbox" checked={!!r.member_categories?.includes(c.value)} onChange={() => setR({ ...r, member_categories: toggle(r.member_categories, c.value) })} /> {c.label}</label>)}</div>
      </Field>
      <Field label="Only for plans (none ticked = all plans)">
        <div className="flex flex-wrap gap-3 text-sm">{plans.map((p) => <label key={p.id} className="flex gap-1"><input type="checkbox" checked={!!r.plan_ids?.includes(p.id)} onChange={() => setR({ ...r, plan_ids: toggle(r.plan_ids, p.id) })} /> {p.name}</label>)}</div>
      </Field>
      <div className="flex flex-wrap gap-4 text-sm">
        <label className="flex gap-2"><input type="checkbox" checked={r.stackable} onChange={(e) => setR({ ...r, stackable: e.target.checked })} /> Can stack with other discounts</label>
        <label className="flex gap-2"><input type="checkbox" checked={r.requires_coupon} onChange={(e) => setR({ ...r, requires_coupon: e.target.checked })} /> Needs a coupon code</label>
        <label className="flex gap-2"><input type="checkbox" checked={r.active} onChange={(e) => setR({ ...r, active: e.target.checked })} /> Active</label>
      </div>
      {r.requires_coupon && <Field label="Add coupon code"><Input value={coupon} onChange={(e) => setCoupon(e.target.value.toUpperCase())} placeholder="DIWALI27" /></Field>}
      <Field label="Notes"><Textarea rows={2} value={r.notes ?? ''} onChange={(e) => setR({ ...r, notes: e.target.value || null })} /></Field>
      <ErrorBox error={error} />
      <Button variant="primary" className="w-full" onClick={save}>Save rule</Button>
    </div>
  )
}
