import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Plus, Star } from 'lucide-react'
import MemberPicker, { type Picked } from '../components/MemberPicker'
import { Badge, Button, Card, Empty, ErrorBox, Field, Modal, PageHeader, Select, Table, Tabs, Td, Textarea } from '../components/ui'
import { useAuth } from '../lib/auth'
import { dateTime } from '../lib/format'
import { useLookup } from '../lib/settings'
import { q, supabase } from '../lib/supabase'

type Fb = { id: string; kind: string; category: string | null; rating: number | null; message: string; status: string; resolution: string | null; source: string
  created_at: string; resolved_at: string | null; name: string | null; member_id: string | null; members: { name: string; code: string } | null; assignee: { name: string } | null; assigned_to: string | null }
type View = 'open' | 'done'
const TONE: Record<string, string> = { open: 'pending', in_progress: 'upcoming', resolved: 'active', closed: 'cancelled', complaint: 'expired', praise: 'active' }

export default function Feedback() {
  const { can } = useAuth()
  const qc = useQueryClient()
  const cats = useLookup('feedback_category')
  const [view, setView] = useState<View>('open')
  const [adding, setAdding] = useState(false)
  const [open, setOpen] = useState<Fb | null>(null)
  const list = useQuery({
    queryKey: ['feedback', view],
    queryFn: async () => (await q(supabase.from('feedback').select('*, members(name, code), assignee:assigned_to(name)')
      .in('status', view === 'open' ? ['open', 'in_progress'] : ['resolved', 'closed']).order('created_at', { ascending: false }).limit(200))) as unknown as Fb[],
  })
  const refresh = () => qc.invalidateQueries({ queryKey: ['feedback'] })
  const rows = list.data ?? []
  return (
    <>
      <PageHeader title="Feedback" subtitle="Complaints, suggestions and praise, from the desk and from members' own page."
        actions={(can('members.write') || can('feedback.manage')) && <Button variant="primary" onClick={() => setAdding(true)}><Plus size={16} /> Add feedback</Button>} />
      <Tabs<View> value={view} onChange={setView} tabs={[{ value: 'open', label: 'Open' }, { value: 'done', label: 'Resolved' }]} />
      <Card>
        <ErrorBox error={list.error} />
        <Table head={['When', 'From', 'Type', 'Feedback', 'Status']} empty={!list.isLoading && rows.length === 0 && <Empty>{view === 'open' ? 'Nothing open. 🎉' : 'Nothing yet.'}</Empty>}>
          {rows.map((f) => (
            <tr key={f.id} className="cursor-pointer hover:bg-panel2" onClick={() => setOpen(f)}>
              <Td className="whitespace-nowrap text-mute">{dateTime(f.created_at)}</Td>
              <Td>{f.members ? <Link onClick={(e) => e.stopPropagation()} to={`/members/${f.member_id}`}>{f.members.name}</Link> : f.name ?? 'Anonymous'}
                {f.source === 'member' && <div className="text-xs text-mute">from member page</div>}</Td>
              <Td><Badge tone={TONE[f.kind]}>{f.kind}</Badge>{f.category && <div className="text-xs text-mute">{cats.data?.find((c) => c.value === f.category)?.label ?? f.category}</div>}</Td>
              <Td className="max-w-md">{f.rating && <span className="mr-1 text-warn">{'★'.repeat(f.rating)}</span>}{f.message}</Td>
              <Td><Badge tone={TONE[f.status]}>{f.status}</Badge>{f.assignee && <div className="text-xs text-mute">{f.assignee.name}</div>}</Td>
            </tr>
          ))}
        </Table>
      </Card>
      <Modal open={adding} onClose={() => setAdding(false)} title="Add feedback">
        <FeedbackForm onDone={() => { setAdding(false); refresh() }} />
      </Modal>
      <Modal open={!!open} onClose={() => setOpen(null)} title="Feedback">
        {open && <Handle fb={open} onDone={() => { setOpen(null); refresh() }} />}
      </Modal>
    </>
  )
}

export function Stars({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <div className="flex gap-1" role="radiogroup" aria-label="Rating">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} stars`} onClick={() => onChange(value === n ? 0 : n)}>
          <Star size={24} className={n <= value ? 'fill-warn text-warn' : 'text-mute'} />
        </button>
      ))}
    </div>
  )
}

function FeedbackForm({ onDone }: { onDone: () => void }) {
  const cats = useLookup('feedback_category')
  const [member, setMember] = useState<Picked | null>(null)
  const [f, setF] = useState({ kind: 'complaint', category: '', message: '', rating: 0 })
  const [error, setError] = useState<unknown>(null)
  return (
    <div className="space-y-3">
      <MemberPicker value={member} onChange={setMember} placeholder="Member (optional)" />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Type"><Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
          <option value="complaint">Complaint</option><option value="suggestion">Suggestion</option><option value="feedback">Feedback</option><option value="praise">Praise</option></Select></Field>
        <Field label="About"><Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}><option value="">—</option>{(cats.data ?? []).map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</Select></Field>
      </div>
      <Field label="What they said"><Textarea rows={3} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} autoFocus /></Field>
      <Stars value={f.rating} onChange={(rating) => setF({ ...f, rating })} />
      <ErrorBox error={error} />
      <Button variant="primary" className="w-full" onClick={async () => {
        try {
          if (!f.message.trim()) throw new Error('Write what they said.')
          await q(supabase.from('feedback').insert({ member_id: member?.id ?? null, kind: f.kind, category: f.category || null, message: f.message.trim(), rating: f.rating || null }))
          onDone()
        } catch (e) { setError(e) }
      }}>Save</Button>
    </div>
  )
}

function Handle({ fb, onDone }: { fb: Fb; onDone: () => void }) {
  const { can } = useAuth()
  const staff = useQuery({ queryKey: ['staff-min'], queryFn: async () => (await q(supabase.from('staff').select('id, name').eq('active', true).order('name'))) as { id: string; name: string }[] })
  const [f, setF] = useState({ status: fb.status, assigned_to: fb.assigned_to ?? '', resolution: fb.resolution ?? '' })
  const [error, setError] = useState<unknown>(null)
  return (
    <div className="space-y-3">
      <div className="rounded-lg bg-panel2 p-3 text-sm">{fb.message}<div className="mt-1 text-xs text-mute">{dateTime(fb.created_at)}</div></div>
      {can('feedback.manage') ? <>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Status"><Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
            <option value="open">Open</option><option value="in_progress">Being handled</option><option value="resolved">Resolved</option><option value="closed">Closed</option></Select></Field>
          <Field label="Who handles it"><Select value={f.assigned_to} onChange={(e) => setF({ ...f, assigned_to: e.target.value })}><option value="">—</option>{(staff.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
        </div>
        <Field label="What was done"><Textarea rows={3} value={f.resolution} onChange={(e) => setF({ ...f, resolution: e.target.value })} /></Field>
        <ErrorBox error={error} />
        <Button variant="primary" className="w-full" onClick={async () => {
          try { await q(supabase.from('feedback').update({ status: f.status, assigned_to: f.assigned_to || null, resolution: f.resolution || null }).eq('id', fb.id)); onDone() } catch (e) { setError(e) }
        }}>Save</Button>
      </> : fb.resolution && <p className="text-sm"><b>Done:</b> {fb.resolution}</p>}
    </div>
  )
}
