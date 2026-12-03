import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Modal, PageHeader, Select, Table, Tabs, Td, Textarea } from '../components/ui'
import { useAuth } from '../lib/auth'
import { addDays, date, dateTime, today, whatsappLink } from '../lib/format'
import { useLookup, useSettings } from '../lib/settings'
import { q, rpc, supabase } from '../lib/supabase'

type Lead = { id: string; name: string; phone: string; email: string | null; gender: string | null; source: string | null; status: string
  next_follow_up: string | null; trial_start: string | null; trial_end: string | null; lost_reason: string | null; member_id: string | null
  notes: string | null; created_at: string; plans: { name: string } | null; owner: { name: string } | null }
type View = 'today' | 'open' | 'won' | 'lost'

export default function Leads() {
  const { can } = useAuth()
  const qc = useQueryClient()
  const [view, setView] = useState<View>('today')
  const [adding, setAdding] = useState(false)
  const [open, setOpen] = useState<Lead | null>(null)
  const sources = useLookup('lead_source')
  const srcLabel = (v: string | null) => sources.data?.find((s) => s.value === v)?.label ?? v ?? '—'
  const list = useQuery({
    queryKey: ['leads', view],
    queryFn: async () => {
      let qy = supabase.from('leads').select('*, plans:interested_plan_id(name), owner:owner_id(name)')
      if (view === 'today') qy = qy.not('status', 'in', '(won,lost)').lte('next_follow_up', today()).order('next_follow_up')
      else if (view === 'open') qy = qy.not('status', 'in', '(won,lost)').order('created_at', { ascending: false })
      else qy = qy.eq('status', view).order('updated_at', { ascending: false }).limit(200)
      return (await q(qy)) as unknown as Lead[]
    },
  })
  const rows = list.data ?? []
  const refresh = () => qc.invalidateQueries({ queryKey: ['leads'] })

  return (
    <>
      <PageHeader title="Enquiries" subtitle="Walk-ins, calls and messages from people who haven't joined yet."
        actions={can('leads.write') && <Button variant="primary" onClick={() => setAdding(true)}><Plus size={16} /> Add enquiry</Button>} />
      <Tabs<View> value={view} onChange={setView} tabs={[
        { value: 'today', label: 'Follow up today' }, { value: 'open', label: 'All open' }, { value: 'won', label: 'Joined' }, { value: 'lost', label: 'Lost' },
      ]} />
      <Card>
        <ErrorBox error={list.error} />
        <Table head={['Name', 'Interested in', 'Source', 'Status', view === 'won' || view === 'lost' ? 'Updated' : 'Follow up', 'Owner']}
          empty={!list.isLoading && rows.length === 0 && <Empty>{view === 'today' ? 'No follow-ups due today.' : 'Nothing here yet.'}</Empty>}>
          {rows.map((l) => (
            <tr key={l.id} className="cursor-pointer hover:bg-panel2" onClick={() => setOpen(l)}>
              <Td><b>{l.name}</b><div className="text-xs text-mute">{l.phone}</div></Td>
              <Td>{l.plans?.name ?? '—'}</Td>
              <Td>{srcLabel(l.source)}</Td>
              <Td><Badge tone={l.status === 'won' ? 'active' : l.status === 'lost' ? 'expired' : l.status === 'trial' ? 'upcoming' : 'pending'}>{l.status}</Badge>
                {l.status === 'trial' && <div className="text-xs text-mute">till {date(l.trial_end)}</div>}</Td>
              <Td className={l.next_follow_up && l.next_follow_up < today() ? 'text-warn' : ''}>{view === 'won' || view === 'lost' ? date(l.created_at) : date(l.next_follow_up)}</Td>
              <Td className="text-mute">{l.owner?.name ?? '—'}</Td>
            </tr>
          ))}
        </Table>
      </Card>
      <Modal open={adding} onClose={() => setAdding(false)} title="Add enquiry">
        <LeadForm onDone={() => { setAdding(false); refresh() }} />
      </Modal>
      <Modal open={!!open} onClose={() => setOpen(null)} title={open?.name ?? ''} wide>
        {open && <LeadDetail lead={open} onChange={() => { refresh(); setOpen(null) }} />}
      </Modal>
    </>
  )
}

function LeadForm({ onDone }: { onDone: () => void }) {
  const sources = useLookup('lead_source')
  const plans = useQuery({ queryKey: ['plans-active'], queryFn: async () => (await q(supabase.from('plans').select('id, name').eq('active', true).order('sort'))) as { id: string; name: string }[] })
  const [f, setF] = useState({ name: '', phone: '', email: '', gender: '', source: 'walk_in', interested_plan_id: '', next_follow_up: addDays(today(), 1), notes: '' })
  const [error, setError] = useState<unknown>(null)
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus /></Field>
        <Field label="Phone"><Input inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value.replace(/[^\d+]/g, '') })} /></Field>
        <Field label="Came from"><Select value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })}>{(sources.data ?? []).map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</Select></Field>
        <Field label="Interested in"><Select value={f.interested_plan_id} onChange={(e) => setF({ ...f, interested_plan_id: e.target.value })}>
          <option value="">Not sure yet</option>{(plans.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
        <Field label="Gender"><Select value={f.gender} onChange={(e) => setF({ ...f, gender: e.target.value })}><option value="">—</option><option value="female">Female</option><option value="male">Male</option><option value="other">Other</option></Select></Field>
        <Field label="Follow up on"><Input type="date" value={f.next_follow_up} onChange={(e) => setF({ ...f, next_follow_up: e.target.value })} /></Field>
        <Field label="Email" className="col-span-2"><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Notes" className="col-span-2"><Textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      </div>
      <ErrorBox error={error} />
      <Button variant="primary" className="w-full" onClick={async () => {
        try {
          if (!f.name.trim() || f.phone.replace(/\D/g, '').length < 10) throw new Error('Enter a name and a 10 digit phone number.')
          await q(supabase.from('leads').insert({ ...f, email: f.email || null, gender: f.gender || null, interested_plan_id: f.interested_plan_id || null, notes: f.notes || null, next_follow_up: f.next_follow_up || null }))
          onDone()
        } catch (e) { setError(e) }
      }}>Save enquiry</Button>
    </div>
  )
}

function LeadDetail({ lead, onChange }: { lead: Lead; onChange: () => void }) {
  const { can } = useAuth()
  const nav = useNavigate()
  const settings = useSettings()
  const lost = useLookup('lead_lost_reason')
  const history = useQuery({ queryKey: ['lead-followups', lead.id], queryFn: async () =>
    (await q(supabase.from('lead_followups').select('id, done_at, outcome, note, next_follow_up, staff:by_staff(name)').eq('lead_id', lead.id).order('done_at', { ascending: false }))) as unknown as
      { id: string; done_at: string; outcome: string; note: string | null; next_follow_up: string | null; staff: { name: string } | null }[] })
  const [f, setF] = useState({ outcome: '', note: '', next: addDays(today(), 2), status: '', lost_reason: '' })
  const [error, setError] = useState<unknown>(null)
  const gym = String(settings.data?.business?.name ?? 'our gym')
  const closed = lead.status === 'won' || lead.status === 'lost'
  const act = async (fn: () => Promise<unknown>) => { try { await fn(); onChange() } catch (e) { setError(e) } }

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div className="space-y-3 text-sm">
        <div>{lead.phone}{lead.email ? ` · ${lead.email}` : ''}</div>
        <div className="text-mute">Added {dateTime(lead.created_at)}{lead.plans ? ` · wants ${lead.plans.name}` : ''}</div>
        {lead.notes && <div className="rounded-lg bg-panel2 p-2">{lead.notes}</div>}
        {lead.status === 'trial' && <div>Free trial {date(lead.trial_start)} to {date(lead.trial_end)}</div>}
        {lead.lost_reason && <div className="text-mute">Lost: {lost.data?.find((r) => r.value === lead.lost_reason)?.label ?? lead.lost_reason}</div>}
        <div className="flex flex-wrap gap-2">
          <a href={whatsappLink(lead.phone, `Hi ${lead.name.split(' ')[0]}, thanks for visiting ${gym}! `)} target="_blank" rel="noreferrer"><Button size="sm">WhatsApp</Button></a>
          <a href={`tel:${lead.phone}`}><Button size="sm">Call</Button></a>
          {can('leads.write') && !closed && lead.status !== 'trial' && <Button size="sm" onClick={() => act(() => rpc('start_trial', { p_lead: lead.id }))}>Start free trial</Button>}
          {can('leads.write') && can('members.write') && lead.status !== 'lost' && (
            <Button size="sm" variant="primary" onClick={() => act(async () => {
              const id = await rpc<string>('convert_lead', { p_lead: lead.id })
              nav(`/members/${id}${can('sales.create') ? '?sell=1' : ''}`)
            })}>{lead.member_id ? 'Open member' : 'Make member'}</Button>
          )}
        </div>
        <ErrorBox error={error} />
        <h3 className="pt-2 font-semibold">History</h3>
        {(history.data ?? []).length === 0 && <p className="text-mute">No follow-ups yet.</p>}
        {(history.data ?? []).map((h) => (
          <div key={h.id} className="border-l-2 border-line pl-3">
            <div>{h.outcome}</div>
            {h.note && <div className="text-mute">{h.note}</div>}
            <div className="text-xs text-mute">{dateTime(h.done_at)}{h.staff ? ` · ${h.staff.name}` : ''}{h.next_follow_up ? ` · next ${date(h.next_follow_up)}` : ''}</div>
          </div>
        ))}
      </div>
      {can('leads.write') && !closed && (
        <div className="space-y-3">
          <h3 className="font-semibold">Log a follow-up</h3>
          <Field label="What happened"><Input value={f.outcome} onChange={(e) => setF({ ...f, outcome: e.target.value })} placeholder="Called, will visit Saturday" /></Field>
          <Field label="Note"><Textarea rows={2} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Next follow-up"><Input type="date" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} /></Field>
            <Field label="Status"><Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
              <option value="">Keep as is</option><option value="contacted">Contacted</option><option value="lost">Not interested (lost)</option></Select></Field>
          </div>
          {f.status === 'lost' && <Field label="Why"><Select value={f.lost_reason} onChange={(e) => setF({ ...f, lost_reason: e.target.value })}>
            <option value="">Choose…</option>{(lost.data ?? []).map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}</Select></Field>}
          <Button variant="primary" className="w-full" onClick={() => act(() => rpc('log_followup', { p_lead: lead.id, p_outcome: f.outcome, p_note: f.note || null,
            p_next: f.status === 'lost' ? null : f.next || null, p_status: f.status || null, p_lost_reason: f.lost_reason || null }))}>Save follow-up</Button>
        </div>
      )}
    </div>
  )
}
