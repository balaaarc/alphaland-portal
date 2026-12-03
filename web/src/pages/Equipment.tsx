import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Wrench } from 'lucide-react'
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Modal, Notice, PageHeader, Select, Table, Td, Textarea } from '../components/ui'
import { useAuth } from '../lib/auth'
import { addDays, date, money, rupees, today, toPaise } from '../lib/format'
import { useLookup } from '../lib/settings'
import { q, rpc, supabase } from '../lib/supabase'

type Eq = { id: string; name: string; category: string; brand: string | null; serial_number: string | null; location: string | null; purchased_on: string | null
  cost_paise: number | null; vendor: string | null; vendor_phone: string | null; warranty_until: string | null; service_every_days: number | null
  last_serviced_on: string | null; status: string; notes: string | null }

const nextService = (e: Eq) => e.service_every_days ? addDays(e.last_serviced_on ?? e.purchased_on ?? today(), e.service_every_days) : null
const TONE: Record<string, string> = { working: 'active', needs_service: 'pending', broken: 'expired', retired: 'cancelled' }

export default function Equipment() {
  const { can } = useAuth()
  const qc = useQueryClient()
  const cats = useLookup('equipment_category')
  const [edit, setEdit] = useState<Partial<Eq> | null>(null)
  const [log, setLog] = useState<Eq | null>(null)
  const list = useQuery({ queryKey: ['equipment'], queryFn: async () => (await q(supabase.from('equipment').select('*').order('status').order('name'))) as Eq[] })
  const rows = list.data ?? []
  const soon = addDays(today(), 7)
  const due = rows.filter((e) => e.status !== 'retired' && nextService(e) && nextService(e)! <= soon)
  const broken = rows.filter((e) => e.status === 'broken')
  const refresh = () => qc.invalidateQueries({ queryKey: ['equipment'] })
  return (
    <>
      <PageHeader title="Equipment" subtitle="Machines, warranties, servicing and breakdowns."
        actions={can('equipment.write') && <Button variant="primary" onClick={() => setEdit({ category: 'cardio', status: 'working' })}><Plus size={16} /> Add equipment</Button>} />
      {(broken.length > 0 || due.length > 0) && (
        <div className="mb-4 space-y-2">
          {broken.length > 0 && <Notice tone="warn">Out of order: {broken.map((e) => e.name).join(', ')}</Notice>}
          {due.length > 0 && <Notice>Service due this week: {due.map((e) => `${e.name} (${date(nextService(e))})`).join(', ')}</Notice>}
        </div>
      )}
      <Card>
        <ErrorBox error={list.error} />
        <Table head={['Equipment', 'Where', 'Warranty till', 'Next service', 'Status', '']} empty={!list.isLoading && rows.length === 0 && <Empty>Add your machines to track servicing and repairs.</Empty>}>
          {rows.map((e) => (
            <tr key={e.id} className={e.status === 'retired' ? 'opacity-50' : ''}>
              <Td><b>{e.name}</b><div className="text-xs text-mute">{[cats.data?.find((c) => c.value === e.category)?.label, e.brand, e.serial_number].filter(Boolean).join(' · ')}</div></Td>
              <Td>{e.location ?? '—'}</Td>
              <Td className={e.warranty_until && e.warranty_until >= today() ? 'text-good' : 'text-mute'}>{date(e.warranty_until)}</Td>
              <Td className={nextService(e) && nextService(e)! <= soon ? 'text-warn' : ''}>{date(nextService(e))}</Td>
              <Td><Badge tone={TONE[e.status]}>{e.status}</Badge></Td>
              <Td className="whitespace-nowrap">
                <Button size="sm" variant="ghost" onClick={() => setLog(e)}><Wrench size={14} /> Log</Button>
                {can('equipment.write') && <Button size="sm" variant="ghost" onClick={() => setEdit(e)}>Edit</Button>}
              </Td>
            </tr>
          ))}
        </Table>
      </Card>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit equipment' : 'Add equipment'}>
        {edit && <EqForm e={edit} onDone={() => { setEdit(null); refresh() }} />}
      </Modal>
      <Modal open={!!log} onClose={() => setLog(null)} title={log?.name ?? ''} wide>
        {log && <EqLog e={log} onDone={refresh} />}
      </Modal>
    </>
  )
}

function EqForm({ e, onDone }: { e: Partial<Eq>; onDone: () => void }) {
  const cats = useLookup('equipment_category')
  const [f, setF] = useState({ name: e.name ?? '', category: e.category ?? 'cardio', brand: e.brand ?? '', serial_number: e.serial_number ?? '', location: e.location ?? '',
    purchased_on: e.purchased_on ?? '', cost: rupees(e.cost_paise ?? null), vendor: e.vendor ?? '', vendor_phone: e.vendor_phone ?? '', warranty_until: e.warranty_until ?? '',
    service_every_days: e.service_every_days ? String(e.service_every_days) : '', status: e.status ?? 'working', notes: e.notes ?? '' })
  const [error, setError] = useState<unknown>(null)
  const set = (k: keyof typeof f) => (ev: { target: { value: string } }) => setF({ ...f, [k]: ev.target.value })
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Name" className="col-span-2"><Input value={f.name} onChange={set('name')} placeholder="Treadmill 1" /></Field>
        <Field label="Type"><Select value={f.category} onChange={set('category')}>{(cats.data ?? []).map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</Select></Field>
        <Field label="Where"><Input value={f.location} onChange={set('location')} placeholder="Cardio area" /></Field>
        <Field label="Brand / model"><Input value={f.brand} onChange={set('brand')} /></Field>
        <Field label="Serial number"><Input value={f.serial_number} onChange={set('serial_number')} /></Field>
        <Field label="Bought on"><Input type="date" value={f.purchased_on} onChange={set('purchased_on')} /></Field>
        <Field label="Cost ₹" hint="For the record; add the purchase itself under Expenses."><Input inputMode="decimal" value={f.cost} onChange={set('cost')} /></Field>
        <Field label="Warranty till"><Input type="date" value={f.warranty_until} onChange={set('warranty_until')} /></Field>
        <Field label="Service every (days)"><Input inputMode="numeric" value={f.service_every_days} onChange={set('service_every_days')} placeholder="90" /></Field>
        <Field label="Service vendor"><Input value={f.vendor} onChange={set('vendor')} /></Field>
        <Field label="Vendor phone"><Input value={f.vendor_phone} onChange={set('vendor_phone')} /></Field>
        <Field label="Status"><Select value={f.status} onChange={set('status')}><option value="working">Working</option><option value="needs_service">Needs service</option><option value="broken">Broken</option><option value="retired">Retired</option></Select></Field>
        <Field label="Notes" className="col-span-2"><Textarea rows={2} value={f.notes} onChange={set('notes')} /></Field>
      </div>
      <ErrorBox error={error} />
      <Button variant="primary" className="w-full" onClick={async () => {
        try {
          if (!f.name.trim()) throw new Error('Enter a name.')
          const row = { name: f.name.trim(), category: f.category, brand: f.brand || null, serial_number: f.serial_number || null, location: f.location || null,
            purchased_on: f.purchased_on || null, cost_paise: f.cost ? toPaise(f.cost) : null, vendor: f.vendor || null, vendor_phone: f.vendor_phone || null,
            warranty_until: f.warranty_until || null, service_every_days: f.service_every_days ? Number(f.service_every_days) : null, status: f.status, notes: f.notes || null }
          if (e.id) await q(supabase.from('equipment').update(row).eq('id', e.id)); else await q(supabase.from('equipment').insert(row))
          onDone()
        } catch (err) { setError(err) }
      }}>Save</Button>
    </div>
  )
}

function EqLog({ e, onDone }: { e: Eq; onDone: () => void }) {
  const { can } = useAuth()
  const qc = useQueryClient()
  const history = useQuery({ queryKey: ['equipment-log', e.id], queryFn: async () =>
    (await q(supabase.from('equipment_logs').select('id, logged_on, kind, description, cost_paise, staff:by_staff(name)').eq('equipment_id', e.id).order('created_at', { ascending: false }))) as unknown as
      { id: string; logged_on: string; kind: string; description: string; cost_paise: number; staff: { name: string } | null }[] })
  const [f, setF] = useState({ kind: e.status === 'broken' ? 'repair' : 'breakdown', description: '', cost: '' })
  const [error, setError] = useState<unknown>(null)
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div className="space-y-3">
        <Field label="What happened"><Select value={f.kind} onChange={(ev) => setF({ ...f, kind: ev.target.value })}>
          <option value="breakdown">Broke down</option><option value="repair">Repaired</option><option value="service">Serviced</option><option value="note">Note</option></Select></Field>
        <Field label="Details"><Textarea rows={3} value={f.description} onChange={(ev) => setF({ ...f, description: ev.target.value })} /></Field>
        {can('expenses.write') && f.kind !== 'breakdown' && f.kind !== 'note' && (
          <Field label="Cost ₹" hint="Added to expenses as Maintenance."><Input inputMode="decimal" value={f.cost} onChange={(ev) => setF({ ...f, cost: ev.target.value })} /></Field>)}
        {e.vendor_phone && <a className="text-sm text-brand" href={`tel:${e.vendor_phone}`}>Call {e.vendor ?? 'vendor'}: {e.vendor_phone}</a>}
        <ErrorBox error={error} />
        <Button variant="primary" className="w-full" onClick={async () => {
          try {
            await rpc('log_equipment', { p_equipment: e.id, p_kind: f.kind, p_description: f.description, p_cost_paise: f.cost ? toPaise(f.cost) : 0 })
            setF({ ...f, description: '', cost: '' }); qc.invalidateQueries({ queryKey: ['equipment-log', e.id] }); onDone()
          } catch (err) { setError(err) }
        }}>Save</Button>
      </div>
      <div className="space-y-2 text-sm">
        <h3 className="font-semibold">History</h3>
        {(history.data ?? []).length === 0 && <p className="text-mute">Nothing logged yet.</p>}
        {(history.data ?? []).map((h) => (
          <div key={h.id} className="border-l-2 border-line pl-3">
            <div><Badge tone={h.kind === 'breakdown' ? 'expired' : 'active'}>{h.kind}</Badge> {h.description}</div>
            <div className="text-xs text-mute">{date(h.logged_on)}{h.cost_paise > 0 ? ` · ${money(h.cost_paise)}` : ''}{h.staff ? ` · ${h.staff.name}` : ''}</div>
          </div>
        ))}
      </div>
    </div>
  )
}
