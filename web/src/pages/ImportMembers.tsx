import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Download, Upload } from 'lucide-react'
import { Button, Card, Empty, ErrorBox, Notice, PageHeader, Table, Td } from '../components/ui'
import { downloadCsv, isoDate, parseCsv, toObjects } from '../lib/csv'
import { rpc } from '../lib/supabase'

type Result = { rows: number; members: number; plans: number; saved: boolean; errors: { row: number; name: string | null; error: string }[] }

const COLUMNS = ['name', 'phone', 'email', 'gender', 'dob', 'category', 'source', 'plan', 'start_date', 'end_date', 'amount_paid', 'balance_due', 'notes']
// Common headings in gym registers, mapped to the import columns.
const ALIASES: Record<string, string> = {
  member_name: 'name', full_name: 'name', mobile: 'phone', mobile_no: 'phone', mobile_number: 'phone', phone_number: 'phone', contact: 'phone',
  email_id: 'email', sex: 'gender', date_of_birth: 'dob', birthday: 'dob', plan_name: 'plan', package: 'plan', membership: 'plan',
  from: 'start_date', start: 'start_date', joining_date: 'start_date', to: 'end_date', end: 'end_date', expiry: 'end_date', expiry_date: 'end_date', valid_till: 'end_date',
  paid: 'amount_paid', amount: 'amount_paid', fees_paid: 'amount_paid', due: 'balance_due', balance: 'balance_due', pending: 'balance_due', remarks: 'notes',
}
const DATE_COLS = ['dob', 'start_date', 'end_date']
const MONEY_COLS = ['amount_paid', 'balance_due']

export default function ImportMembers() {
  const qc = useQueryClient()
  const [rows, setRows] = useState<Record<string, string>[]>([])
  const [file, setFile] = useState('')
  const [check, setCheck] = useState<Result | null>(null)
  const [done, setDone] = useState<Result | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)

  async function load(f: File) {
    setError(null); setCheck(null); setDone(null); setFile(f.name)
    if (!/\.csv$/i.test(f.name)) { setError(new Error('Save the sheet as CSV first (Excel: File, Save As, CSV UTF-8).')); return }
    const objs = toObjects(parseCsv(await f.text()), (h) => ALIASES[h] ?? h)
      .map((o) => Object.fromEntries(Object.entries(o).filter(([k]) => COLUMNS.includes(k)).map(([k, v]) => [k, DATE_COLS.includes(k) ? isoDate(v) : MONEY_COLS.includes(k) ? v.replace(/[₹,\s]/g, '') : v])))
    setRows(objs)
    if (objs.length === 0) { setError(new Error('No rows found. The first row must be the column headings.')); return }
    setBusy(true)
    try { setCheck(await rpc<Result>('import_members', { p_rows: objs, p_dry_run: true })) } catch (e) { setError(e) } finally { setBusy(false) }
  }

  async function save() {
    setBusy(true)
    try {
      const good = rows.filter((_, i) => !check?.errors.some((e) => e.row === i + 1))
      setDone(await rpc<Result>('import_members', { p_rows: good, p_dry_run: false }))
      qc.invalidateQueries({ queryKey: ['members'] })
    } catch (e) { setError(e) } finally { setBusy(false) }
  }

  return (
    <>
      <PageHeader title="Import members" subtitle="Bring members and their current plans over from your old register."
        actions={<Button onClick={() => downloadCsv('alphaland-import-template.csv', [COLUMNS, ['Asha Kumar', '9876543210', 'asha@example.com', 'F', '14-02-1995', 'Women', 'Walk-in', 'Gym 1 month', '01-12-2026', '31-12-2026', '1200', '0', '']])}>
          <Download size={16} /> Template</Button>} />
      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <Card>
          <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line p-8 text-center hover:border-brand">
            <Upload />
            <span className="font-medium">{file || 'Choose a CSV file'}</span>
            <span className="text-xs text-mute">One member per row. Nothing is saved until you press Import.</span>
            <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => e.target.files?.[0] && load(e.target.files[0])} />
          </label>
          <ErrorBox error={error} />
          {busy && <p className="mt-3 text-sm text-mute">Checking…</p>}
          {check && !done && (
            <div className="mt-4 space-y-3">
              <Notice tone={check.errors.length ? 'warn' : 'good'}>
                {check.rows} rows checked: {check.members} members and {check.plans} plans are ready.{check.errors.length > 0 && ` ${check.errors.length} rows have problems and will be skipped; fix them in the sheet and import them later.`}
              </Notice>
              {check.errors.length > 0 && (
                <Table head={['Row', 'Name', 'Problem']}>
                  {check.errors.map((e) => <tr key={e.row}><Td>{e.row + 1}</Td><Td>{e.name ?? '—'}</Td><Td className="text-warn">{e.error}</Td></tr>)}
                </Table>
              )}
              <Button variant="primary" disabled={busy || check.members === 0} onClick={save}>Import {check.members} members</Button>
            </div>
          )}
          {done && <Notice tone="good">Imported {done.members} members and {done.plans} plans. <Link className="underline" to="/members">See members</Link></Notice>}
          {!check && !busy && !error && <Empty>Download the template to see the columns.</Empty>}
        </Card>
        <Card title="Columns">
          <ul className="space-y-1 text-sm text-mute">
            <li><b className="text-ink">name, phone</b>: required; phone is 10 digits.</li>
            <li><b className="text-ink">plan</b>: exactly as named in Plans & prices, with <b className="text-ink">end_date</b>. Start date is worked out if left empty.</li>
            <li><b className="text-ink">amount_paid</b>: kept with the plan for reference. Old payments are not counted as this month's income.</li>
            <li><b className="text-ink">balance_due</b>: becomes an opening-balance invoice the desk can collect.</li>
            <li>Dates as 31-12-2026 or 2026-12-31. Gender as M or F.</li>
          </ul>
        </Card>
      </div>
    </>
  )
}
