import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button, Card, Empty, ErrorBox, Field, Input, PageHeader, Table, Td } from '../components/ui'
import { useAuth } from '../lib/auth'
import { date, money, monthStart, today } from '../lib/format'
import { q, rpc, supabase } from '../lib/supabase'

type Coll = { paid_on: string; mode: string; collector: string; payments: number; amount_paise: number }

function downloadCsv(name: string, rows: (string | number)[][]) {
  const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
  a.download = name
  a.click()
}

export default function Reports() {
  const { can } = useAuth()
  const [from, setFrom] = useState(monthStart())
  const [to, setTo] = useState(today())
  const coll = useQuery({ queryKey: ['collections', from, to], queryFn: () => rpc<Coll[]>('collections_report', { p_from: from, p_to: to }) })
  const pl = useQuery({ queryKey: ['pl', from, to], enabled: can('finance.read'), queryFn: () => rpc<{ revenue: Record<string, number>; revenue_total_paise: number; expenses: Record<string, number>; expenses_total_paise: number; net_paise: number }>('profit_and_loss', { p_from: from, p_to: to }) })
  const leads = useQuery({ queryKey: ['lead-report', from, to], enabled: can('leads.read'), queryFn: () => rpc<{ source: string; leads: number; trials: number; won: number; lost: number; open: number; conversion_percent: number | null }[]>('lead_conversion_report', { p_from: from, p_to: to }) })
  const dues = useQuery({ queryKey: ['dues-list'], queryFn: async () => (await q(supabase.from('member_overview').select('id, name, code, phone, due_paise, paid_until').gt('due_paise', 0).order('due_paise', { ascending: false }))) as { id: string; name: string; code: string; phone: string; due_paise: number; paid_until: string | null }[] })

  const byMode = Object.entries((coll.data ?? []).reduce<Record<string, number>>((a, r) => ({ ...a, [r.mode]: (a[r.mode] ?? 0) + Number(r.amount_paise) }), {}))
  const byCollector = Object.entries((coll.data ?? []).reduce<Record<string, number>>((a, r) => ({ ...a, [r.collector]: (a[r.collector] ?? 0) + Number(r.amount_paise) }), {}))
  const total = (coll.data ?? []).reduce((s, r) => s + Number(r.amount_paise), 0)

  return (
    <>
      <PageHeader title="Reports" />
      <Card className="mb-4">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="From"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="To"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        </div>
      </Card>
      <ErrorBox error={coll.error ?? pl.error} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={`Collections · ${money(total)}`} actions={<Button size="sm" onClick={() => downloadCsv(`collections_${from}_${to}.csv`, [['Date', 'Mode', 'Collected by', 'Payments', 'Amount'], ...(coll.data ?? []).map((r) => [r.paid_on, r.mode, r.collector, r.payments, Number(r.amount_paise) / 100])])}>Export CSV</Button>}>
          <div className="mb-3 grid grid-cols-2 gap-4 text-sm">
            <div><div className="mb-1 text-mute">By mode</div>{byMode.map(([k, v]) => <div key={k} className="flex justify-between uppercase"><span>{k}</span><span className="num">{money(v)}</span></div>)}</div>
            <div><div className="mb-1 text-mute">By collector</div>{byCollector.map(([k, v]) => <div key={k} className="flex justify-between"><span>{k}</span><span className="num">{money(v)}</span></div>)}</div>
          </div>
          <Table head={['Date', 'Mode', 'By', 'Count', 'Amount']} empty={coll.data?.length === 0 && <Empty>No payments in this period.</Empty>}>
            {(coll.data ?? []).map((r, i) => <tr key={i} className="num"><Td>{date(r.paid_on)}</Td><Td className="uppercase">{r.mode}</Td><Td>{r.collector}</Td><Td>{r.payments}</Td><Td>{money(Number(r.amount_paise))}</Td></tr>)}
          </Table>
        </Card>
        {can('finance.read') && pl.data && (
          <Card title="Profit and loss" actions={<Button size="sm" onClick={() => window.print()}>Print</Button>}>
            <div className="text-sm">
              <div className="mb-1 font-semibold">Revenue (cash received)</div>
              {Object.entries(pl.data.revenue).map(([k, v]) => <div key={k} className="flex justify-between capitalize"><span>{({ plan: 'Memberships', pt: 'Personal training', addon: 'Add-ons', admission: 'Admission fees', shop: 'Shop', refunds: 'Refunds' } as Record<string, string>)[k] ?? k}</span><span className="num">{money(v)}</span></div>)}
              <div className="flex justify-between border-t border-line py-1 font-semibold"><span>Total revenue</span><span className="num">{money(pl.data.revenue_total_paise)}</span></div>
              <div className="mt-3 mb-1 font-semibold">Expenses</div>
              {Object.entries(pl.data.expenses).map(([k, v]) => <div key={k} className="flex justify-between capitalize"><span>{k.replace('_', ' ')}</span><span className="num">{money(v)}</span></div>)}
              <div className="flex justify-between border-t border-line py-1 font-semibold"><span>Total expenses</span><span className="num">{money(pl.data.expenses_total_paise)}</span></div>
              <div className={`mt-2 flex justify-between text-base font-bold ${pl.data.net_paise < 0 ? 'text-bad' : 'text-good'}`}><span>Net</span><span className="num">{money(pl.data.net_paise)}</span></div>
              <p className="mt-2 text-xs text-mute">Equipment spread over months is counted in the monthly partner settlement, not here.</p>
            </div>
          </Card>
        )}
        {can('leads.read') && (
          <Card title="Enquiries and conversion">
            <Table head={['Came from', 'Enquiries', 'Trials', 'Joined', 'Lost', 'Open', 'Joined %']} empty={leads.data?.length === 0 && <Empty>No enquiries in this period.</Empty>}>
              {(leads.data ?? []).map((r) => <tr key={r.source} className="num"><Td className="capitalize">{r.source.replace('_', ' ')}</Td><Td>{r.leads}</Td><Td>{r.trials}</Td><Td>{r.won}</Td><Td>{r.lost}</Td><Td>{r.open}</Td><Td>{r.conversion_percent ?? 0}%</Td></tr>)}
            </Table>
          </Card>
        )}
        <Card title={`Dues outstanding · ${money((dues.data ?? []).reduce((s, d) => s + d.due_paise, 0))}`}
          actions={<Button size="sm" onClick={() => downloadCsv('dues.csv', [['Member', 'Code', 'Phone', 'Due', 'Paid until'], ...(dues.data ?? []).map((d) => [d.name, d.code, d.phone, d.due_paise / 100, d.paid_until ?? ''])])}>Export CSV</Button>}>
          <Table head={['Member', 'Phone', 'Due', 'Paid until']} empty={dues.data?.length === 0 && <Empty>No dues.</Empty>}>
            {(dues.data ?? []).map((d) => <tr key={d.id}><Td>{d.name} <span className="text-xs text-mute">{d.code}</span></Td><Td>{d.phone}</Td><Td className="num text-warn">{money(d.due_paise)}</Td><Td>{date(d.paid_until)}</Td></tr>)}
          </Table>
        </Card>
      </div>
    </>
  )
}
