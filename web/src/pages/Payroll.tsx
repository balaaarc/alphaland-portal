import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Badge, Button, Card, Empty, ErrorBox, Input, Modal, PageHeader, Table, Td, Textarea, Field } from '../components/ui'
import { useAuth } from '../lib/auth'
import { money, monthLabel, monthStart, rupees, toPaise } from '../lib/format'
import { useSettings } from '../lib/settings'
import { q, rpc, supabase } from '../lib/supabase'

type Line = { label: string; amount_paise: number }
type Slip = { id: string; staff_id: string; lines: Line[]; earnings_paise: number; deductions_paise: number; net_paise: number; override_reason: string | null; staff: { name: string; role: string } }
type Run = { id: string; month: string; status: string; payslips: Slip[] }

export default function Payroll() {
  const { can, me } = useAuth()
  const qc = useQueryClient()
  const settings = useSettings()
  const [month, setMonth] = useState(monthStart().slice(0, 7))
  const [error, setError] = useState<unknown>(null)
  const [view, setView] = useState<Slip | null>(null)
  const [edit, setEdit] = useState<Slip | null>(null)
  const run = useQuery({
    queryKey: ['payroll', month],
    queryFn: async () => (await q(supabase.from('payroll_runs').select('id, month, status, payslips(*, staff(name, role))').eq('month', month + '-01').maybeSingle())) as unknown as Run | null,
  })
  const r = run.data
  const total = (r?.payslips ?? []).reduce((s, p) => s + p.net_paise, 0)

  return (
    <>
      <PageHeader title="Payroll" subtitle={monthLabel(month + '-01')} actions={<>
        <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="w-auto" aria-label="Month" />
        {can('payroll.write') && r?.status !== 'approved' && <Button onClick={async () => { setError(null); try { await rpc('run_payroll', { p_month: month + '-01' }); qc.invalidateQueries({ queryKey: ['payroll', month] }) } catch (e) { setError(e) } }}>{r ? 'Recalculate' : 'Calculate'} payroll</Button>}
        {r?.status === 'draft' && me?.staff?.role === 'owner' && <Button variant="primary" onClick={async () => {
          if (!confirm('Approve and lock payroll? Salaries are posted to expenses.')) return
          try { await rpc('approve_payroll', { p_run: r.id }); qc.invalidateQueries() } catch (e) { setError(e) }
        }}>Approve & lock</Button>}
      </>} />
      <ErrorBox error={error} />
      <Card title={r && <span>Payslips <Badge>{r.status}</Badge></span>}>
        {!r ? <Empty>No payroll for this month yet. Mark staff attendance, add incentives, then calculate.</Empty> : (
          <Table head={['Staff', 'Earnings', 'Deductions', 'Net pay', '']}>
            {r.payslips.map((p) => (
              <tr key={p.id} className="num">
                <Td className="font-medium">{p.staff.name}<div className="text-xs capitalize text-mute">{p.staff.role.replace('_', ' ')}{p.override_reason && ` · edited: ${p.override_reason}`}</div></Td>
                <Td>{money(p.earnings_paise)}</Td><Td>{p.deductions_paise ? `−${money(p.deductions_paise)}` : "—"}</Td><Td className="font-bold">{money(p.net_paise)}</Td>
                <Td className="whitespace-nowrap"><Button size="sm" variant="ghost" onClick={() => setView(p)}>Payslip</Button>
                  {r.status === 'draft' && can('payroll.write') && <Button size="sm" variant="ghost" onClick={() => setEdit(p)}>Edit</Button>}</Td>
              </tr>
            ))}
            <tr className="num font-bold"><Td>Total</Td><Td /><Td /><Td>{money(total)}</Td><Td /></tr>
          </Table>
        )}
      </Card>
      <Modal open={!!view} onClose={() => setView(null)} title="Payslip">
        {view && (
          <div className="space-y-3">
            <div className="rounded-lg bg-white p-4 text-sm text-black">
              <div className="font-bold">{String(settings.data?.business?.name ?? '')}</div>
              <div className="mb-3 text-gray-600">Payslip · {monthLabel(month + '-01')} · {view.staff.name}</div>
              {view.lines.map((l, i) => <div key={i} className="flex justify-between py-0.5"><span>{l.label}</span><span>{l.amount_paise < 0 ? '−' : ''}{money(Math.abs(l.amount_paise))}</span></div>)}
              <div className="mt-2 flex justify-between border-t border-gray-300 pt-2 font-bold"><span>Net pay</span><span>{money(view.net_paise)}</span></div>
            </div>
            <Button onClick={() => window.print()}>Print</Button>
          </div>
        )}
      </Modal>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={`Edit payslip: ${edit?.staff.name}`}>
        {edit && <EditSlip slip={edit} onDone={() => { setEdit(null); qc.invalidateQueries({ queryKey: ['payroll', month] }) }} />}
      </Modal>
    </>
  )
}

function EditSlip({ slip, onDone }: { slip: Slip; onDone: () => void }) {
  const [lines, setLines] = useState(slip.lines.map((l) => ({ label: l.label, amount: (l.amount_paise < 0 ? '-' : '') + rupees(Math.abs(l.amount_paise)) })))
  const [reason, setReason] = useState('')
  const [error, setError] = useState<unknown>(null)
  return (
    <div className="space-y-2">
      {lines.map((l, i) => (
        <div key={i} className="flex gap-2">
          <Input value={l.label} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
          <Input className="w-32" inputMode="decimal" value={l.amount} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} />
        </div>
      ))}
      <Button size="sm" onClick={() => setLines([...lines, { label: '', amount: '' }])}>Add line</Button>
      <p className="text-xs text-mute">Use a minus sign for deductions.</p>
      <Field label="Reason for the change"><Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      <ErrorBox error={error} />
      <Button variant="primary" className="w-full" onClick={async () => {
        try {
          const out = lines.filter((l) => l.label && l.amount).map((l) => { const p = toPaise(l.amount); if (p == null) throw new Error(`Check the amount for ${l.label}.`); return { label: l.label, amount_paise: p } })
          await rpc('edit_payslip', { p_payslip: slip.id, p_lines: out, p_reason: reason }); onDone()
        } catch (e) { setError(e) }
      }}>Save payslip</Button>
    </div>
  )
}
