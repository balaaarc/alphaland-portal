import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Modal, Notice, PageHeader, Select, Table, Td } from '../components/ui'
import { useAuth } from '../lib/auth'
import { date, money, monthLabel, monthStart, today, toPaise } from '../lib/format'
import { useLookup } from '../lib/settings'
import { q, rpc, supabase } from '../lib/supabase'

type Expense = { id: string; spent_on: string; category: string; amount_paise: number; vendor: string | null; description: string | null; mode: string | null
  status: string; is_capital: boolean; depreciation_months: number | null; source: string | null; stakeholders: { name: string } | null }

export default function Expenses() {
  const { can } = useAuth()
  const qc = useQueryClient()
  const [month, setMonth] = useState(monthStart().slice(0, 7))
  const [adding, setAdding] = useState(false)
  const cats = useLookup('expense_category')
  const label = (v: string) => cats.data?.find((c) => c.value === v)?.label ?? v
  const from = month + '-01'
  const to = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10)
  const list = useQuery({
    queryKey: ['expenses', month],
    queryFn: async () => (await q(supabase.from('expenses').select('*, stakeholders(name)').gte('spent_on', from).lte('spent_on', to).order('spent_on', { ascending: false }))) as Expense[],
  })
  const rows = list.data ?? []
  const approved = rows.filter((e) => e.status === 'approved')
  const byCat = Object.entries(approved.reduce<Record<string, number>>((a, e) => ({ ...a, [e.category]: (a[e.category] ?? 0) + e.amount_paise }), {})).sort((a, b) => b[1] - a[1])

  async function setStatus(id: string, status: string) {
    await q(supabase.from('expenses').update({ status }).eq('id', id)); qc.invalidateQueries({ queryKey: ['expenses'] })
  }

  return (
    <>
      <PageHeader title="Expenses" subtitle={monthLabel(from)} actions={<>
        <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="w-auto" aria-label="Month" />
        {can('expenses.write') && <Button onClick={async () => { const n = await rpc<number>('generate_recurring_expenses', { p_month: from }); alert(`${n} recurring expense(s) drafted for approval.`); qc.invalidateQueries({ queryKey: ['expenses'] }) }}>Draft recurring</Button>}
        {can('expenses.write') && <Button variant="primary" onClick={() => setAdding(true)}><Plus size={16} /> Add expense</Button>}
      </>} />
      <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
        <Card>
          <ErrorBox error={list.error} />
          <Table head={['Date', 'Category', 'Details', 'Amount', 'Paid by', 'Status', '']} empty={!list.isLoading && rows.length === 0 && <Empty>No expenses this month.</Empty>}>
            {rows.map((e) => (
              <tr key={e.id}>
                <Td>{date(e.spent_on)}</Td>
                <Td>{label(e.category)}{e.is_capital && <div className="text-xs text-mute">capital{e.depreciation_months ? `, over ${e.depreciation_months} months` : ''}</div>}</Td>
                <Td className="text-mute">{[e.vendor, e.description].filter(Boolean).join(' · ')}</Td>
                <Td className="num">{money(e.amount_paise)}</Td>
                <Td>{e.stakeholders?.name ?? 'Gym'}</Td>
                <Td><Badge>{e.status}</Badge></Td>
                <Td className="whitespace-nowrap">{e.status === 'pending' && can('expenses.approve') && <>
                  <Button size="sm" variant="ghost" onClick={() => setStatus(e.id, 'approved')}>Approve</Button>
                  <Button size="sm" variant="ghost" onClick={() => setStatus(e.id, 'rejected')}>Reject</Button></>}
                  {e.status === 'pending' && !can('expenses.approve') && <span className="text-xs text-mute">needs a partner</span>}
                </Td>
              </tr>
            ))}
          </Table>
        </Card>
        <Card title="By category">
          {byCat.map(([c, a]) => <div key={c} className="flex justify-between py-1 text-sm"><span>{label(c)}</span><span className="num">{money(a)}</span></div>)}
          <div className="mt-2 flex justify-between border-t border-line pt-2 font-semibold"><span>Total approved</span><span className="num">{money(approved.reduce((s, e) => s + e.amount_paise, 0))}</span></div>
        </Card>
      </div>
      <Modal open={adding} onClose={() => setAdding(false)} title="Add expense">
        <ExpenseForm onDone={() => { setAdding(false); qc.invalidateQueries({ queryKey: ['expenses'] }) }} />
      </Modal>
    </>
  )
}

function ExpenseForm({ onDone }: { onDone: () => void }) {
  const cats = useLookup('expense_category')
  const modes = useLookup('payment_mode')
  const partners = useQuery({ queryKey: ['stakeholders-min'], queryFn: async () => (await q(supabase.from('stakeholders').select('id, name').eq('active', true).order('name'))) as { id: string; name: string }[] })
  const [f, setF] = useState({ spent_on: today(), category: 'other', amount: '', vendor: '', description: '', mode: 'cash', paid_by: '', is_capital: false, depreciation_months: '' })
  const [error, setError] = useState<unknown>(null)
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date"><Input type="date" value={f.spent_on} onChange={(e) => setF({ ...f, spent_on: e.target.value })} /></Field>
        <Field label="Amount ₹"><Input inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} autoFocus /></Field>
        <Field label="Category"><Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{(cats.data ?? []).map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</Select></Field>
        <Field label="Paid with"><Select value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}>{(modes.data ?? []).map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</Select></Field>
        <Field label="Vendor"><Input value={f.vendor} onChange={(e) => setF({ ...f, vendor: e.target.value })} /></Field>
        <Field label="Paid by" hint="Pick a partner if they paid from their own pocket; it is paid back in the settlement.">
          <Select value={f.paid_by} onChange={(e) => setF({ ...f, paid_by: e.target.value })}>
            <option value="">Gym money</option>{(partners.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </Field>
        <Field label="Description" className="col-span-2"><Input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
      </div>
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={f.is_capital} onChange={(e) => setF({ ...f, is_capital: e.target.checked })} /> Equipment or other big purchase (capital)</label>
      {f.is_capital && <Field label="Spread the cost over how many months?" hint="So one big purchase doesn't wipe out a month's profit. Leave empty to count it all this month.">
        <Input inputMode="numeric" value={f.depreciation_months} onChange={(e) => setF({ ...f, depreciation_months: e.target.value.replace(/\D/g, '') })} /></Field>}
      <Notice>Large expenses wait for a partner's approval before they count.</Notice>
      <ErrorBox error={error} />
      <Button variant="primary" className="w-full" onClick={async () => {
        try {
          const amount = toPaise(f.amount); if (!amount) throw new Error('Enter the amount.')
          await q(supabase.from('expenses').insert({ spent_on: f.spent_on, category: f.category, amount_paise: amount, vendor: f.vendor || null, description: f.description || null,
            mode: f.mode, paid_by_stakeholder: f.paid_by || null, is_capital: f.is_capital, depreciation_months: f.is_capital && f.depreciation_months ? Number(f.depreciation_months) : null }))
          onDone()
        } catch (e) { setError(e) }
      }}>Save expense</Button>
    </div>
  )
}
