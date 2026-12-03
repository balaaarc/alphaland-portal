import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import MemberPicker, { type Picked } from '../components/MemberPicker'
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Modal, PageHeader, Select, Table, Tabs, Td } from '../components/ui'
import { useAuth } from '../lib/auth'
import { addDays, date, today } from '../lib/format'
import { q, rpc, supabase } from '../lib/supabase'

export type Session = { class_id: string; class_date: string; name: string; start_time: string; duration_minutes: number; trainer: string | null
  room: string | null; capacity: number; booked: number; my_booking: string | null }
type Klass = { id: string; name: string; trainer_id: string | null; weekday: number; start_time: string; duration_minutes: number; capacity: number; room: string | null; description: string | null; active: boolean }

export const WEEKDAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
export const time12 = (t: string) => { const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}` }
const dayName = (iso: string) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

export default function Classes() {
  const { can } = useAuth()
  const [tab, setTab] = useState<'week' | 'timetable'>('week')
  return (
    <>
      <PageHeader title="Classes" subtitle="Group classes with limited spaces. Members can also book from their own page." />
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'week', label: 'This week' }, ...(can('classes.write') ? [{ value: 'timetable' as const, label: 'Timetable' }] : [])]} />
      {tab === 'week' ? <Week /> : <Timetable />}
    </>
  )
}

function Week() {
  const [start, setStart] = useState(today())
  const [open, setOpen] = useState<Session | null>(null)
  const end = addDays(start, 6)
  const s = useQuery({ queryKey: ['schedule', start], queryFn: () => rpc<Session[]>('class_schedule', { p_from: start, p_to: end }) })
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i))
  return (
    <>
      <div className="mb-3 flex items-center gap-2">
        <Button size="sm" onClick={() => setStart(addDays(start, -7))} aria-label="Previous week"><ChevronLeft size={16} /></Button>
        <span className="text-sm">{date(start)} to {date(end)}</span>
        <Button size="sm" onClick={() => setStart(addDays(start, 7))} aria-label="Next week"><ChevronRight size={16} /></Button>
        {start !== today() && <Button size="sm" variant="ghost" onClick={() => setStart(today())}>Today</Button>}
      </div>
      <ErrorBox error={s.error} />
      {!s.isLoading && (s.data ?? []).length === 0 && <Card><Empty>No classes on the timetable yet.</Empty></Card>}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {days.map((d) => {
          const list = (s.data ?? []).filter((x) => x.class_date === d)
          if (list.length === 0) return null
          return (
            <Card key={d} title={dayName(d)}>
              <div className="space-y-2">
                {list.map((x) => (
                  <button key={x.class_id} onClick={() => setOpen(x)} className="w-full rounded-lg border border-line p-2 text-left hover:border-brand">
                    <div className="flex justify-between"><b>{x.name}</b><span className="text-sm">{time12(x.start_time)}</span></div>
                    <div className="flex justify-between text-xs text-mute"><span>{x.trainer ?? ''}{x.room ? ` · ${x.room}` : ''}</span>
                      <span className={x.booked >= x.capacity ? 'text-bad' : ''}>{x.booked}/{x.capacity}</span></div>
                  </button>
                ))}
              </div>
            </Card>
          )
        })}
      </div>
      <Modal open={!!open} onClose={() => setOpen(null)} title={open ? `${open.name}, ${dayName(open.class_date)} ${time12(open.start_time)}` : ''}>
        {open && <Roster session={open} />}
      </Modal>
    </>
  )
}

function Roster({ session }: { session: Session }) {
  const { can } = useAuth()
  const qc = useQueryClient()
  const [member, setMember] = useState<Picked | null>(null)
  const [error, setError] = useState<unknown>(null)
  const list = useQuery({
    queryKey: ['roster', session.class_id, session.class_date],
    queryFn: async () => (await q(supabase.from('class_bookings').select('id, status, booked_at, members(name, code, phone)')
      .eq('class_id', session.class_id).eq('class_date', session.class_date).neq('status', 'cancelled').order('booked_at'))) as unknown as
      { id: string; status: string; booked_at: string; members: { name: string; code: string; phone: string } }[],
  })
  const refresh = () => { qc.invalidateQueries({ queryKey: ['roster'] }); qc.invalidateQueries({ queryKey: ['schedule'] }) }
  const act = async (fn: () => Promise<unknown>) => { setError(null); try { await fn(); refresh() } catch (e) { setError(e) } }
  const rows = list.data ?? []
  return (
    <div className="space-y-3">
      <p className="text-sm text-mute">{rows.length} of {session.capacity} spaces booked.</p>
      <Table head={['Member', 'Status', '']} empty={!list.isLoading && rows.length === 0 && <Empty>No bookings yet.</Empty>}>
        {rows.map((b) => (
          <tr key={b.id}>
            <Td><b>{b.members.name}</b> <span className="text-xs text-mute">{b.members.code}</span></Td>
            <Td><Badge tone={b.status === 'attended' ? 'active' : b.status === 'no_show' ? 'expired' : 'upcoming'}>{b.status}</Badge></Td>
            <Td className="whitespace-nowrap">{can('attendance.write') && <>
              <Button size="sm" variant="ghost" onClick={() => act(() => rpc('mark_booking', { p_booking: b.id, p_status: 'attended' }))}>Came</Button>
              <Button size="sm" variant="ghost" onClick={() => act(() => rpc('mark_booking', { p_booking: b.id, p_status: 'no_show' }))}>No-show</Button>
              <Button size="sm" variant="ghost" onClick={() => act(() => rpc('cancel_booking', { p_booking: b.id }))}>Cancel</Button></>}
            </Td>
          </tr>
        ))}
      </Table>
      {can('attendance.write') && rows.length < session.capacity && (
        <div className="space-y-2 border-t border-line pt-3">
          <MemberPicker value={member} onChange={setMember} placeholder="Book a member: name, phone or code" />
          <Button variant="primary" className="w-full" disabled={!member} onClick={() => act(async () => {
            await rpc('book_class', { p_class: session.class_id, p_date: session.class_date, p_member: member!.id }); setMember(null)
          })}>Book</Button>
        </div>
      )}
      <ErrorBox error={error} />
    </div>
  )
}

function Timetable() {
  const qc = useQueryClient()
  const [edit, setEdit] = useState<Partial<Klass> | null>(null)
  const classes = useQuery({ queryKey: ['classes'], queryFn: async () => (await q(supabase.from('classes').select('*').order('weekday').order('start_time'))) as Klass[] })
  const trainers = useQuery({ queryKey: ['trainers'], queryFn: async () => (await q(supabase.from('staff').select('id, name').eq('active', true).order('name'))) as { id: string; name: string }[] })
  const tName = (id: string | null) => trainers.data?.find((t) => t.id === id)?.name ?? '—'
  return (
    <Card actions={<Button variant="primary" size="sm" onClick={() => setEdit({ weekday: 1, start_time: '07:00', duration_minutes: 60, capacity: 15, active: true })}><Plus size={16} /> Add class</Button>}>
      <Table head={['Day', 'Time', 'Class', 'Trainer', 'Spaces', '']} empty={(classes.data ?? []).length === 0 && <Empty>Add your weekly classes, such as Zumba on Monday 7 AM.</Empty>}>
        {(classes.data ?? []).map((c) => (
          <tr key={c.id} className={c.active ? '' : 'opacity-50'}>
            <Td>{WEEKDAYS[c.weekday]}</Td><Td>{time12(c.start_time)} · {c.duration_minutes} min</Td>
            <Td className="font-medium">{c.name}{c.room && <span className="text-xs text-mute"> · {c.room}</span>}</Td>
            <Td>{tName(c.trainer_id)}</Td><Td className="num">{c.capacity}</Td>
            <Td><Button size="sm" variant="ghost" onClick={() => setEdit(c)}>Edit</Button></Td>
          </tr>
        ))}
      </Table>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit class' : 'Add class'}>
        {edit && <ClassForm k={edit} trainers={trainers.data ?? []} onDone={() => { setEdit(null); qc.invalidateQueries({ queryKey: ['classes'] }); qc.invalidateQueries({ queryKey: ['schedule'] }) }} />}
      </Modal>
    </Card>
  )
}

function ClassForm({ k, trainers, onDone }: { k: Partial<Klass>; trainers: { id: string; name: string }[]; onDone: () => void }) {
  const [f, setF] = useState({ name: k.name ?? '', weekday: k.weekday ?? 1, start_time: (k.start_time ?? '07:00').slice(0, 5), duration_minutes: k.duration_minutes ?? 60,
    capacity: k.capacity ?? 15, trainer_id: k.trainer_id ?? '', room: k.room ?? '', active: k.active ?? true })
  const [error, setError] = useState<unknown>(null)
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Class name" className="col-span-2"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Zumba" /></Field>
        <Field label="Day"><Select value={f.weekday} onChange={(e) => setF({ ...f, weekday: Number(e.target.value) })}>{WEEKDAYS.slice(1).map((d, i) => <option key={d} value={i + 1}>{d}</option>)}</Select></Field>
        <Field label="Starts"><Input type="time" value={f.start_time} onChange={(e) => setF({ ...f, start_time: e.target.value })} /></Field>
        <Field label="Minutes"><Input inputMode="numeric" value={f.duration_minutes} onChange={(e) => setF({ ...f, duration_minutes: Number(e.target.value.replace(/\D/g, '')) })} /></Field>
        <Field label="Spaces"><Input inputMode="numeric" value={f.capacity} onChange={(e) => setF({ ...f, capacity: Number(e.target.value.replace(/\D/g, '')) })} /></Field>
        <Field label="Trainer"><Select value={f.trainer_id} onChange={(e) => setF({ ...f, trainer_id: e.target.value })}><option value="">—</option>{trainers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Field>
        <Field label="Room"><Input value={f.room} onChange={(e) => setF({ ...f, room: e.target.value })} /></Field>
      </div>
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Running (untick to pause the class)</label>
      <ErrorBox error={error} />
      <Button variant="primary" className="w-full" onClick={async () => {
        try {
          const row = { ...f, trainer_id: f.trainer_id || null, room: f.room || null }
          if (k.id) await q(supabase.from('classes').update(row).eq('id', k.id)); else await q(supabase.from('classes').insert(row))
          onDone()
        } catch (e) { setError(e) }
      }}>Save</Button>
    </div>
  )
}
