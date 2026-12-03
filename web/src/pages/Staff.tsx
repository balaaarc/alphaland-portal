import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Modal, Notice, PageHeader, Select, Table, Tabs, Td } from '../components/ui'
import { useAuth } from '../lib/auth'
import { date, dateTime, money, rupees, today, toPaise } from '../lib/format'
import { q, supabase } from '../lib/supabase'

type StaffRow = { id: string; name: string; role: string; phone: string | null; email: string | null; joined_on: string; active: boolean; user_id: string | null
  salary_structures: { fixed_paise: number; working_days: number; pt_session_paise: number; pt_sale_percent: number; plan_sale_percent: number; lates_per_half_day: number } | null }
type Tab = 'team' | 'attendance' | 'pt' | 'advances'
const STATUSES = ['present', 'half_day', 'absent_paid', 'absent_unpaid', 'leave', 'weekly_off', 'holiday']

export default function Staff() {
  const { can, me } = useAuth()
  const [tab, setTab] = useState<Tab>(can('staff.read') ? 'team' : 'attendance')
  const staff = useQuery({
    queryKey: ['staff'],
    queryFn: async () => (await q(supabase.from('staff').select('*, salary_structures(*)').is('deleted_at', null).order('name'))) as unknown as StaffRow[],
  })
  const tabs: { value: Tab; label: string }[] = [
    ...(can('staff.read') ? [{ value: 'team' as Tab, label: 'Team' }] : []),
    { value: 'attendance', label: 'Attendance' },
    ...(can('pt.write') ? [{ value: 'pt' as Tab, label: 'PT sessions' }] : []),
    ...(can('payroll.write') ? [{ value: 'advances' as Tab, label: 'Advances & incentives' }] : []),
  ]
  return (
    <>
      <PageHeader title="Staff" subtitle={me?.staff?.role === 'trainer' ? 'Your attendance and PT sessions' : undefined} />
      <Tabs value={tab} onChange={setTab} tabs={tabs} />
      {tab === 'team' && <Team staff={staff.data ?? []} />}
      {tab === 'attendance' && <Attendance staff={staff.data ?? []} />}
      {tab === 'pt' && <PtSessions staff={staff.data ?? []} />}
      {tab === 'advances' && <Advances staff={staff.data ?? []} />}
    </>
  )
}

function Team({ staff }: { staff: StaffRow[] }) {
  const { can } = useAuth()
  const [invite, setInvite] = useState(false)
  const [salary, setSalary] = useState<StaffRow | null>(null)
  return (
    <Card actions={can('staff.write') && <Button variant="primary" onClick={() => setInvite(true)}><Plus size={16} /> Add staff</Button>}>
      <Table head={['Name', 'Role', 'Phone', 'Joined', 'Login', 'Salary', '']}>
        {staff.map((s) => (
          <tr key={s.id} className={s.active ? '' : 'opacity-50'}>
            <Td className="font-medium">{s.name}</Td>
            <Td className="capitalize">{s.role.replace('_', ' ')}</Td>
            <Td>{s.phone ?? '—'}</Td>
            <Td>{date(s.joined_on)}</Td>
            <Td>{s.user_id ? <Badge tone="active">active</Badge> : <Badge tone="pending">no login</Badge>}</Td>
            <Td className="num text-xs">{s.salary_structures ? <>{money(s.salary_structures.fixed_paise)}{s.salary_structures.pt_session_paise > 0 && <div className="text-mute">+{money(s.salary_structures.pt_session_paise)}/session</div>}</> : '—'}</Td>
            <Td>{can('payroll.write') && <Button size="sm" variant="ghost" onClick={() => setSalary(s)}>Salary</Button>}</Td>
          </tr>
        ))}
      </Table>
      <Modal open={invite} onClose={() => setInvite(false)} title="Add staff"><InviteForm onDone={() => setInvite(false)} /></Modal>
      <Modal open={!!salary} onClose={() => setSalary(null)} title={`Salary: ${salary?.name}`}>{salary && <SalaryForm s={salary} onDone={() => setSalary(null)} />}</Modal>
    </Card>
  )
}

function InviteForm({ onDone }: { onDone: () => void }) {
  const qc = useQueryClient()
  const roles = useQuery({ queryKey: ['roles'], queryFn: async () => (await q(supabase.from('roles').select('key, name').neq('key', 'owner'))) as { key: string; name: string }[] })
  const [f, setF] = useState({ name: '', email: '', phone: '', role: 'front_desk' })
  const [error, setError] = useState<unknown>(null)
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  if (sent) return <div className="space-y-3"><Notice tone="good">Invite sent to {f.email}. They set a password from the email link.</Notice><Button className="w-full" onClick={onDone}>Done</Button></div>
  return (
    <div className="space-y-3">
      <Field label="Name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <Field label="Email" hint="They get an email to set their password."><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
      <Field label="Phone"><Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
      <Field label="Role"><Select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{(roles.data ?? []).map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}</Select></Field>
      <ErrorBox error={error} />
      <Button variant="primary" className="w-full" disabled={busy} onClick={async () => {
        setBusy(true); setError(null)
        try {
          const { data, error } = await supabase.functions.invoke('invite-staff', { body: { ...f, redirect_to: window.location.origin } })
          if (error) throw new Error((await error.context?.json?.().catch(() => null))?.error ?? error.message)
          if (data?.error) throw new Error(data.error)
          qc.invalidateQueries({ queryKey: ['staff'] }); setSent(true)
        } catch (e) { setError(e) } finally { setBusy(false) }
      }}>Send invite</Button>
    </div>
  )
}

function SalaryForm({ s, onDone }: { s: StaffRow; onDone: () => void }) {
  const qc = useQueryClient()
  const cur = s.salary_structures
  const [f, setF] = useState({
    fixed: rupees(cur?.fixed_paise ?? 0), working_days: String(cur?.working_days ?? 26), pt_session: rupees(cur?.pt_session_paise ?? 0),
    pt_sale_percent: String(cur?.pt_sale_percent ?? 0), plan_sale_percent: String(cur?.plan_sale_percent ?? 0), lates: String(cur?.lates_per_half_day ?? 3),
  })
  const [error, setError] = useState<unknown>(null)
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Fixed monthly ₹"><Input inputMode="decimal" value={f.fixed} onChange={set('fixed')} /></Field>
        <Field label="Working days a month"><Input inputMode="numeric" value={f.working_days} onChange={set('working_days')} /></Field>
        <Field label="Per PT session ₹"><Input inputMode="decimal" value={f.pt_session} onChange={set('pt_session')} /></Field>
        <Field label="% of PT packs they sell"><Input inputMode="decimal" value={f.pt_sale_percent} onChange={set('pt_sale_percent')} /></Field>
        <Field label="% of plans they sell"><Input inputMode="decimal" value={f.plan_sale_percent} onChange={set('plan_sale_percent')} /></Field>
        <Field label="Lates that make a half day"><Input inputMode="numeric" value={f.lates} onChange={set('lates')} /></Field>
      </div>
      <Notice>Unpaid absences cut fixed pay by fixed ÷ working days per day. Incentives and deductions are added month by month.</Notice>
      <ErrorBox error={error} />
      <Button variant="primary" className="w-full" onClick={async () => {
        try {
          await q(supabase.from('salary_structures').upsert({ staff_id: s.id, fixed_paise: toPaise(f.fixed || '0') ?? 0, working_days: Number(f.working_days) || 26,
            pt_session_paise: toPaise(f.pt_session || '0') ?? 0, pt_sale_percent: Number(f.pt_sale_percent) || 0, plan_sale_percent: Number(f.plan_sale_percent) || 0,
            lates_per_half_day: Number(f.lates) || 3 }))
          qc.invalidateQueries({ queryKey: ['staff'] }); onDone()
        } catch (e) { setError(e) }
      }}>Save salary</Button>
    </div>
  )
}

function Attendance({ staff }: { staff: StaffRow[] }) {
  const { can, me } = useAuth()
  const qc = useQueryClient()
  const [day, setDay] = useState(today())
  const marks = useQuery({
    queryKey: ['staff-attendance', day],
    queryFn: async () => (await q(supabase.from('staff_attendance').select('*').eq('work_date', day))) as { id: string; staff_id: string; status: string; late: boolean; check_in_at: string | null }[],
  })
  const people = can('staff.read') ? staff.filter((s) => s.active) : staff.filter((s) => s.id === me?.staff?.id)
  async function mark(staffId: string, patch: { status?: string; late?: boolean; check_in_at?: string }) {
    const cur = marks.data?.find((m) => m.staff_id === staffId)
    await q(supabase.from('staff_attendance').upsert({ staff_id: staffId, work_date: day, status: cur?.status ?? 'present', late: cur?.late ?? false, check_in_at: cur?.check_in_at ?? null, ...patch }, { onConflict: 'staff_id,work_date' }))
    qc.invalidateQueries({ queryKey: ['staff-attendance', day] })
  }
  return (
    <Card actions={<Input type="date" value={day} max={today()} onChange={(e) => setDay(e.target.value)} className="w-auto" aria-label="Day" />}>
      <Table head={['Staff', 'Status', 'Late', 'Checked in']} empty={people.length === 0 && <Empty>No staff.</Empty>}>
        {people.map((s) => {
          const m = marks.data?.find((x) => x.staff_id === s.id)
          return (
            <tr key={s.id}>
              <Td className="font-medium">{s.name}</Td>
              <Td><Select className="w-auto" value={m?.status ?? ''} onChange={(e) => mark(s.id, { status: e.target.value })} disabled={!can('staff_attendance.write') && s.id !== me?.staff?.id}>
                <option value="" disabled>Not marked</option>{STATUSES.map((x) => <option key={x} value={x}>{x.replace('_', ' ')}</option>)}</Select></Td>
              <Td><input type="checkbox" aria-label="Late" checked={m?.late ?? false} onChange={(e) => mark(s.id, { late: e.target.checked })} /></Td>
              <Td>{m?.check_in_at ? dateTime(m.check_in_at) : day === today() && <Button size="sm" onClick={() => mark(s.id, { status: 'present', check_in_at: new Date().toISOString() })}>Check in now</Button>}</Td>
            </tr>
          )
        })}
      </Table>
    </Card>
  )
}

function PtSessions({ staff }: { staff: StaffRow[] }) {
  const { me, can } = useAuth()
  const qc = useQueryClient()
  const trainers = staff.filter((s) => s.role === 'trainer' && s.active)
  const [trainer, setTrainer] = useState(me?.staff?.role === 'trainer' ? me.staff.id : trainers[0]?.id ?? '')
  const [member, setMember] = useState('')
  const [search, setSearch] = useState('')
  const [error, setError] = useState<unknown>(null)
  const ptMembers = useQuery({
    queryKey: ['pt-members', trainer, search],
    queryFn: async () => {
      const s = search.replace(/[,()%*]/g, ' ').trim()
      let qy = supabase.from('member_overview').select('id, name, code').limit(20)
      if (s) qy = qy.or(`name.ilike.%${s}%,code.ilike.%${s}%`)
      return (await q(qy)) as { id: string; name: string; code: string }[]
    },
  })
  const sessions = useQuery({
    queryKey: ['pt-sessions', trainer],
    queryFn: async () => (await q(supabase.from('pt_sessions').select('id, session_at, notes, members(name, code)').eq('trainer_id', trainer)
      .gte('session_at', today().slice(0, 8) + '01').order('session_at', { ascending: false }))) as unknown as { id: string; session_at: string; members: { name: string; code: string } }[],
  })
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Log a session">
        <div className="space-y-3">
          {can('staff.read') && <Field label="Trainer"><Select value={trainer} onChange={(e) => setTrainer(e.target.value)}>{trainers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Field>}
          <Field label="Find member"><Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name or code" /></Field>
          <Field label="Member"><Select value={member} onChange={(e) => setMember(e.target.value)}><option value="">Choose…</option>{(ptMembers.data ?? []).map((m) => <option key={m.id} value={m.id}>{m.name} ({m.code})</option>)}</Select></Field>
          <ErrorBox error={error} />
          <Button variant="primary" className="w-full" disabled={!member || !trainer} onClick={async () => {
            try { await q(supabase.from('pt_sessions').insert({ trainer_id: trainer, member_id: member })); setMember(''); qc.invalidateQueries({ queryKey: ['pt-sessions'] }) } catch (e) { setError(e) }
          }}>Log session now</Button>
        </div>
      </Card>
      <Card title={`This month: ${sessions.data?.length ?? 0} sessions`}>
        <Table head={['When', 'Member']}>
          {(sessions.data ?? []).map((s) => <tr key={s.id}><Td>{dateTime(s.session_at)}</Td><Td>{s.members.name} <span className="text-xs text-mute">{s.members.code}</span></Td></tr>)}
        </Table>
      </Card>
    </div>
  )
}

function Advances({ staff }: { staff: StaffRow[] }) {
  const qc = useQueryClient()
  const adv = useQuery({ queryKey: ['advances'], queryFn: async () => (await q(supabase.from('salary_advances').select('*, staff(name)').order('given_on', { ascending: false }))) as unknown as { id: string; given_on: string; amount_paise: number; monthly_recovery_paise: number; recovered_paise: number; staff: { name: string } }[] })
  const adj = useQuery({ queryKey: ['adjustments'], queryFn: async () => (await q(supabase.from('payroll_adjustments').select('*, staff(name)').order('month', { ascending: false }).limit(50))) as unknown as { id: string; month: string; kind: string; amount_paise: number; reason: string; staff: { name: string } }[] })
  const [a, setA] = useState({ staff_id: staff[0]?.id ?? '', amount: '', monthly: '', given_on: today() })
  const [j, setJ] = useState({ staff_id: staff[0]?.id ?? '', kind: 'incentive', amount: '', month: today().slice(0, 7), reason: '' })
  const [error, setError] = useState<unknown>(null)
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Salary advances">
        <div className="mb-3 grid grid-cols-2 gap-2">
          <Select value={a.staff_id} onChange={(e) => setA({ ...a, staff_id: e.target.value })}>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
          <Input type="date" value={a.given_on} onChange={(e) => setA({ ...a, given_on: e.target.value })} />
          <Input inputMode="decimal" placeholder="Amount ₹" value={a.amount} onChange={(e) => setA({ ...a, amount: e.target.value })} />
          <Input inputMode="decimal" placeholder="Recover per month ₹" value={a.monthly} onChange={(e) => setA({ ...a, monthly: e.target.value })} />
        </div>
        <Button onClick={async () => {
          try { await q(supabase.from('salary_advances').insert({ staff_id: a.staff_id, given_on: a.given_on, amount_paise: toPaise(a.amount), monthly_recovery_paise: toPaise(a.monthly) })); setA({ ...a, amount: '', monthly: '' }); qc.invalidateQueries({ queryKey: ['advances'] }) } catch (e) { setError(e) }
        }}>Record advance</Button>
        <Table head={['Staff', 'Given', 'Amount', 'Per month', 'Left']}>
          {(adv.data ?? []).map((x) => <tr key={x.id} className="num"><Td>{x.staff.name}</Td><Td>{date(x.given_on)}</Td><Td>{money(x.amount_paise)}</Td><Td>{money(x.monthly_recovery_paise)}</Td><Td>{money(x.amount_paise - x.recovered_paise)}</Td></tr>)}
        </Table>
      </Card>
      <Card title="Incentives, allowances, deductions">
        <div className="mb-3 grid grid-cols-2 gap-2">
          <Select value={j.staff_id} onChange={(e) => setJ({ ...j, staff_id: e.target.value })}>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
          <Input type="month" value={j.month} onChange={(e) => setJ({ ...j, month: e.target.value })} />
          <Select value={j.kind} onChange={(e) => setJ({ ...j, kind: e.target.value })}><option value="incentive">Incentive</option><option value="allowance">Allowance</option><option value="overtime">Overtime</option><option value="deduction">Deduction</option></Select>
          <Input inputMode="decimal" placeholder="Amount ₹" value={j.amount} onChange={(e) => setJ({ ...j, amount: e.target.value })} />
          <Input className="col-span-2" placeholder="Reason, e.g. 10 renewals" value={j.reason} onChange={(e) => setJ({ ...j, reason: e.target.value })} />
        </div>
        <Button onClick={async () => {
          try { await q(supabase.from('payroll_adjustments').insert({ staff_id: j.staff_id, month: j.month + '-01', kind: j.kind, amount_paise: toPaise(j.amount), reason: j.reason })); setJ({ ...j, amount: '', reason: '' }); qc.invalidateQueries({ queryKey: ['adjustments'] }) } catch (e) { setError(e) }
        }}>Add</Button>
        <ErrorBox error={error} />
        <Table head={['Month', 'Staff', 'Type', 'Amount', 'Reason']}>
          {(adj.data ?? []).map((x) => <tr key={x.id}><Td>{x.month.slice(0, 7)}</Td><Td>{x.staff.name}</Td><Td className="capitalize">{x.kind}</Td><Td className="num">{money(x.amount_paise)}</Td><Td className="text-mute">{x.reason}</Td></tr>)}
        </Table>
      </Card>
    </div>
  )
}
