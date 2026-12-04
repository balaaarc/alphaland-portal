import { useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Plus, Search, Upload } from 'lucide-react'
import MemberForm from '../components/MemberForm'
import { Avatar, Badge, Button, Card, Empty, ErrorBox, Input, Modal, PageHeader, Select, Table, Td } from '../components/ui'
import { useAuth } from '../lib/auth'
import { date, dateTime, money } from '../lib/format'
import { q, supabase } from '../lib/supabase'

const PAGE = 50
const STATUSES = ['active', 'expiring', 'frozen', 'upcoming', 'expired', 'enquiry', 'suspended', 'left']

type Row = { id: string; name: string; code: string; phone: string; status: string; current_plan_name: string | null; paid_until: string | null; due_paise: number; last_visit: string | null }

export default function Members() {
  const { can } = useAuth()
  const nav = useNavigate()
  const [params, setParams] = useSearchParams()
  const [text, setText] = useState(params.get('q') ?? '')
  const [adding, setAdding] = useState(params.get('new') === '1')
  const status = params.get('status') ?? ''
  const dues = params.get('dues') === '1'
  const term = params.get('q') ?? ''

  const list = useInfiniteQuery({
    queryKey: ['members', term, status, dues],
    initialPageParam: 0,
    getNextPageParam: (last: Row[], all) => (last.length === PAGE ? all.length * PAGE : undefined),
    queryFn: async ({ pageParam }) => {
      let qy = supabase.from('member_overview')
        .select('id, name, code, phone, status, current_plan_name, paid_until, due_paise, last_visit')
        .order('name').range(pageParam, pageParam + PAGE - 1)
      const t = term.replace(/[,()%*]/g, ' ').trim()
      if (t) qy = qy.or(`name.ilike.%${t}%,phone.ilike.%${t.replace(/\s/g, '')}%,code.ilike.%${t}%`)
      if (status) qy = qy.eq('status', status)
      if (dues) qy = qy.gt('due_paise', 0)
      return (await q(qy)) as Row[]
    },
  })
  const rows = list.data?.pages.flat() ?? []

  function apply(next: Record<string, string>) {
    const p = new URLSearchParams(params)
    for (const [k, v] of Object.entries(next)) { if (v) p.set(k, v); else p.delete(k) }
    setParams(p, { replace: true })
  }

  return (
    <>
      <PageHeader title="Members" actions={<>
        {can('members.import') && <Button onClick={() => nav('/members/import')}><Upload size={16} /> Import</Button>}
        {can('members.read') && <Button onClick={() => nav('/members/retention')}>Win-back list</Button>}
        {can('members.write') && <Button variant="primary" onClick={() => setAdding(true)}><Plus size={16} /> Add member</Button>}
      </>} />
      <Card>
        <form className="mb-4 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); apply({ q: text }) }}>
          <div className="relative min-w-[220px] flex-1">
            <Search size={16} className="absolute top-3.5 left-3.5 text-mute" />
            <Input className="pl-10" placeholder="Name, phone or member code" value={text} onChange={(e) => setText(e.target.value)} />
          </div>
          <Select className="w-auto" value={status} onChange={(e) => apply({ status: e.target.value })} aria-label="Status">
            <option value="">All statuses</option>
            {STATUSES.map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}
          </Select>
          <label className="flex h-11 items-center gap-2 rounded-xl border border-line bg-panel2 px-3 text-sm text-mute"><input className="accent-[var(--brand)]" type="checkbox" checked={dues} onChange={(e) => apply({ dues: e.target.checked ? '1' : '' })} /> Has dues</label>
          <Button type="submit">Search</Button>
        </form>
        <ErrorBox error={list.error} />
        <ul className="-mx-1 flex flex-col gap-2 md:hidden">
          {rows.map((m) => (
            <li key={m.id}>
              <Link to={`/members/${m.id}`} className="flex items-center gap-3 rounded-2xl border border-line bg-panel2 p-3 transition active:scale-[0.99]">
                <Avatar name={m.name} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2"><span className="truncate font-semibold">{m.name}</span><Badge>{m.status}</Badge></div>
                  <div className="mt-0.5 truncate text-xs text-mute">{m.code} · {m.phone}</div>
                  <div className="mt-1 flex items-center justify-between gap-2 text-xs"><span className="truncate">{m.current_plan_name ?? 'No plan'}{m.paid_until && <span className="text-mute"> · till {date(m.paid_until)}</span>}</span>
                    {m.due_paise > 0 && <span className="num font-semibold text-warn">{money(m.due_paise)}</span>}</div>
                </div>
              </Link>
            </li>
          ))}
          {!list.isLoading && rows.length === 0 && <Empty>No members match.</Empty>}
        </ul>
        <div className="hidden md:block">
        <Table head={['Member', 'Phone', 'Status', 'Plan', 'Paid until', 'Due', 'Last visit']}
          empty={!list.isLoading && rows.length === 0 && <Empty>No members match.</Empty>}>
          {rows.map((m) => (
            <tr key={m.id} className="cursor-pointer" onClick={() => nav(`/members/${m.id}`)}>
              <Td><div className="flex items-center gap-3"><Avatar name={m.name} size="sm" /><div><Link to={`/members/${m.id}`} className="font-medium">{m.name}</Link><div className="text-xs text-mute">{m.code}</div></div></div></Td>
              <Td className="num">{m.phone}</Td>
              <Td><Badge>{m.status}</Badge></Td>
              <Td>{m.current_plan_name ?? '—'}</Td>
              <Td>{date(m.paid_until)}</Td>
              <Td className={m.due_paise ? 'num text-warn' : 'num text-mute'}>{m.due_paise ? money(m.due_paise) : '—'}</Td>
              <Td className="text-mute">{dateTime(m.last_visit)}</Td>
            </tr>
          ))}
        </Table>
        </div>
        {list.hasNextPage && <div className="mt-3 text-center"><Button onClick={() => list.fetchNextPage()} disabled={list.isFetchingNextPage}>Load more</Button></div>}
      </Card>
      <Modal open={adding} onClose={() => setAdding(false)} title="Add member" wide>
        <MemberForm onSaved={(id) => { setAdding(false); nav(`/members/${id}?sell=1`) }} />
      </Modal>
    </>
  )
}
