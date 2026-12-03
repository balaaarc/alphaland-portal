import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Modal, Notice, PageHeader, Select, Table, Td } from '../components/ui'
import { useAuth } from '../lib/auth'
import { date, money, monthLabel, monthStart, today, toPaise } from '../lib/format'
import { q, rpc, supabase } from '../lib/supabase'

type Settlement = { id: string; period_start: string; revenue_paise: number; expenses_paise: number; net_profit_paise: number; status: string
  breakdown: { revenue_by_mode?: Record<string, number>; expenses_by_category?: Record<string, number> }
  settlement_lines: { stakeholder_id: string; share_percent: number; profit_share_paise: number; paid_personally_paise: number; drawings_paise: number; payable_paise: number; stakeholders: { name: string } }[] }

export default function Partners() {
  const { can, me } = useAuth()
  const qc = useQueryClient()
  const owner = can('stakeholders.write')
  const [month, setMonth] = useState(monthStart().slice(0, 7))
  const [modal, setModal] = useState<'' | 'shares' | 'capital' | 'partner'>('')
  const [error, setError] = useState<unknown>(null)
  const partners = useQuery({ queryKey: ['stakeholders'], queryFn: async () => (await q(supabase.from('stakeholders').select('id, name, phone, active').order('name'))) as { id: string; name: string; phone: string | null; active: boolean }[] })
  const shares = useQuery({ queryKey: ['shares'], queryFn: async () => (await q(supabase.from('stakeholder_shares').select('stakeholder_id, share_percent, effective_from, effective_to').is('effective_to', null))) as { stakeholder_id: string; share_percent: number; effective_from: string }[] })
  const settlements = useQuery({
    queryKey: ['settlements'],
    queryFn: async () => (await q(supabase.from('settlements').select('*, settlement_lines(*, stakeholders(name))').order('period_start', { ascending: false }).limit(24))) as Settlement[],
  })
  const current = settlements.data?.find((s) => s.period_start.startsWith(month))

  async function run() {
    setError(null)
    try { await rpc('run_settlement', { p_month: month + '-01' }); qc.invalidateQueries({ queryKey: ['settlements'] }) } catch (e) { setError(e) }
  }
  async function approve(id: string) {
    if (!confirm('Approve and lock this settlement? Later corrections go into next month.')) return
    try { await rpc('approve_settlement', { p_settlement: id }); qc.invalidateQueries({ queryKey: ['settlements'] }) } catch (e) { setError(e) }
  }

  return (
    <>
      <PageHeader title="Partners & settlement" subtitle={owner ? 'Net profit split by share, plus expenses each partner paid personally, minus drawings.' : `Your statement, ${me?.stakeholder?.name ?? ''}`}
        actions={<>
          <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="w-auto" aria-label="Month" />
          {owner && <Button onClick={run}>{current ? 'Recalculate' : 'Calculate'} {monthLabel(month + '-01')}</Button>}
        </>} />
      <ErrorBox error={error} />
      <div className="space-y-4">
        {current ? (
          <Card title={<span>{monthLabel(current.period_start)} <Badge>{current.status}</Badge></span>}
            actions={owner && current.status === 'draft' && me?.staff?.role === 'owner' && <Button variant="primary" onClick={() => approve(current.id)}>Approve & lock</Button>}>
            <div className="mb-4 grid grid-cols-3 gap-3 text-sm">
              <div><div className="text-mute">Revenue</div><div className="num text-lg font-semibold">{money(current.revenue_paise)}</div></div>
              <div><div className="text-mute">Expenses</div><div className="num text-lg font-semibold">{money(current.expenses_paise)}</div></div>
              <div><div className="text-mute">Net profit</div><div className={`num text-lg font-semibold ${current.net_profit_paise < 0 ? 'text-bad' : 'text-good'}`}>{money(current.net_profit_paise)}</div></div>
            </div>
            <Table head={['Partner', 'Share', 'Profit share', 'Paid personally', 'Drawings', 'Payable']}>
              {current.settlement_lines.map((l) => (
                <tr key={l.stakeholder_id} className="num">
                  <Td className="font-medium">{l.stakeholders.name}</Td><Td>{l.share_percent}%</Td><Td>{money(l.profit_share_paise)}</Td>
                  <Td>{l.paid_personally_paise ? money(l.paid_personally_paise) : "—"}</Td><Td>{l.drawings_paise ? `−${money(l.drawings_paise)}` : "—"}</Td>
                  <Td className={`font-bold ${l.payable_paise < 0 ? 'text-bad' : ''}`}>{money(l.payable_paise)}</Td>
                </tr>
              ))}
            </Table>
            <div className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
              <div><div className="mb-1 text-mute">Revenue by payment mode</div>{Object.entries(current.breakdown.revenue_by_mode ?? {}).map(([k, v]) => <div key={k} className="flex justify-between"><span className="uppercase">{k}</span><span className="num">{money(v)}</span></div>)}</div>
              <div><div className="mb-1 text-mute">Expenses by category</div>{Object.entries(current.breakdown.expenses_by_category ?? {}).map(([k, v]) => <div key={k} className="flex justify-between capitalize"><span>{k.replace('_', ' ')}</span><span className="num">{money(v)}</span></div>)}</div>
            </div>
            <Button className="no-print mt-4" onClick={() => window.print()}>Print statement</Button>
          </Card>
        ) : <Card><Empty>No settlement for {monthLabel(month + '-01')} yet.{owner && ' Calculate it once the month\'s expenses are in.'}</Empty></Card>}

        {owner && (
          <Card title="Partners and shares" actions={<>
            <Button size="sm" onClick={() => setModal('partner')}>Add partner</Button>
            <Button size="sm" onClick={() => setModal('shares')}>Change shares</Button>
            <Button size="sm" onClick={() => setModal('capital')}>Record drawing or capital</Button></>}>
            <Table head={['Partner', 'Phone', 'Current share', 'Since']}>
              {(partners.data ?? []).map((p) => {
                const s = shares.data?.find((x) => x.stakeholder_id === p.id)
                return <tr key={p.id}><Td className="font-medium">{p.name}</Td><Td>{p.phone ?? '—'}</Td><Td className="num">{s ? `${s.share_percent}%` : '—'}</Td><Td>{s ? date(s.effective_from) : '—'}</Td></tr>
              })}
            </Table>
          </Card>
        )}

        <Card title="Past settlements">
          <Table head={['Month', 'Revenue', 'Expenses', 'Net profit', 'Status']}>
            {(settlements.data ?? []).map((s) => (
              <tr key={s.id} className="num cursor-pointer hover:bg-panel2" onClick={() => setMonth(s.period_start.slice(0, 7))}>
                <Td>{monthLabel(s.period_start)}</Td><Td>{money(s.revenue_paise)}</Td><Td>{money(s.expenses_paise)}</Td><Td>{money(s.net_profit_paise)}</Td><Td><Badge>{s.status}</Badge></Td>
              </tr>
            ))}
          </Table>
        </Card>
      </div>

      <Modal open={modal === 'shares'} onClose={() => setModal('')} title="Change partner shares">
        <SharesForm partners={partners.data ?? []} current={shares.data ?? []} onDone={() => { setModal(''); qc.invalidateQueries() }} />
      </Modal>
      <Modal open={modal === 'capital'} onClose={() => setModal('')} title="Drawing or capital">
        <CapitalForm partners={partners.data ?? []} onDone={() => { setModal(''); qc.invalidateQueries() }} />
      </Modal>
      <Modal open={modal === 'partner'} onClose={() => setModal('')} title="Add partner">
        <PartnerForm onDone={() => { setModal(''); qc.invalidateQueries() }} />
      </Modal>
    </>
  )
}

function SharesForm({ partners, current, onDone }: { partners: { id: string; name: string }[]; current: { stakeholder_id: string; share_percent: number }[]; onDone: () => void }) {
  const [vals, setVals] = useState<Record<string, string>>(Object.fromEntries(partners.map((p) => [p.id, String(current.find((c) => c.stakeholder_id === p.id)?.share_percent ?? 0)])))
  const [from, setFrom] = useState(monthStart())
  const [error, setError] = useState<unknown>(null)
  const total = Object.values(vals).reduce((s, v) => s + (Number(v) || 0), 0)
  return (
    <div className="space-y-3">
      {partners.map((p) => <Field key={p.id} label={p.name}><Input inputMode="decimal" value={vals[p.id]} onChange={(e) => setVals({ ...vals, [p.id]: e.target.value })} /></Field>)}
      <Field label="From"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
      <Notice tone={total === 100 ? 'good' : 'warn'}>Total {total}% (must be exactly 100%). Earlier months keep the old shares.</Notice>
      <ErrorBox error={error} />
      <Button variant="primary" className="w-full" disabled={total !== 100} onClick={async () => {
        try { await rpc('set_stakeholder_shares', { p_effective_from: from, p_shares: Object.entries(vals).map(([id, v]) => ({ stakeholder_id: id, share_percent: Number(v) || 0 })) }); onDone() } catch (e) { setError(e) }
      }}>Save shares</Button>
    </div>
  )
}

function CapitalForm({ partners, onDone }: { partners: { id: string; name: string }[]; onDone: () => void }) {
  const [f, setF] = useState({ stakeholder_id: partners[0]?.id ?? '', kind: 'drawing', amount: '', entry_on: today(), notes: '' })
  const [error, setError] = useState<unknown>(null)
  return (
    <div className="space-y-3">
      <Field label="Partner"><Select value={f.stakeholder_id} onChange={(e) => setF({ ...f, stakeholder_id: e.target.value })}>{partners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
      <Field label="Type"><Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="drawing">Drawing (took money out)</option><option value="contribution">Capital (put money in)</option></Select></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Amount ₹"><Input inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <Field label="Date"><Input type="date" value={f.entry_on} onChange={(e) => setF({ ...f, entry_on: e.target.value })} /></Field>
      </div>
      <Field label="Notes"><Input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      <ErrorBox error={error} />
      <Button variant="primary" className="w-full" onClick={async () => {
        try { const a = toPaise(f.amount); if (!a) throw new Error('Enter the amount.')
          await q(supabase.from('capital_entries').insert({ stakeholder_id: f.stakeholder_id, kind: f.kind, amount_paise: a, entry_on: f.entry_on, notes: f.notes || null })); onDone() } catch (e) { setError(e) }
      }}>Save</Button>
    </div>
  )
}

function PartnerForm({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [error, setError] = useState<unknown>(null)
  return (
    <div className="space-y-3">
      <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <Field label="Phone"><Input value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
      <Field label="Email" hint="Invite them under Staff with the Partner role so they can sign in and see their statement."><Input value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
      <Notice>After adding, use Change shares so the total stays at 100%.</Notice>
      <ErrorBox error={error} />
      <Button variant="primary" className="w-full" onClick={async () => {
        try { if (!name) throw new Error('Enter a name.'); await q(supabase.from('stakeholders').insert({ name, phone: phone || null, email: email || null })); onDone() } catch (e) { setError(e) }
      }}>Add partner</Button>
    </div>
  )
}
