import { useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Plus, Search, Upload } from 'lucide-react'
import MemberForm from '../components/MemberForm'
import { Badge, Button, Card, Empty, ErrorBox, Input, Modal, PageHeader, Select, Table, Td } from '../components/ui'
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
  const [adding, setAdding] = useState(false)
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
            <Search size={16} className="absolute top-3 left-3 text-mute" />
            <Input className="pl-9" placeholder="Name, phone or member code" value={text} onChange={(e) => setText(e.target.value)} />
          </div>
          <Select className="w-auto" value={status} onChange={(e) => apply({ status: e.target.value })} aria-label="Status">
            <option value="">All statuses</option>
            {STATUSES.map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}
          </Select>
          <label className="flex items-center gap-2 text-sm text-mute"><input type="checkbox" checked={dues} onChange={(e) => apply({ dues: e.target.checked ? '1' : '' })} /> Has dues</label>
          <Button type="submit">Search</Button>
        </form>
        <ErrorBox error={list.error} />
        <Table head={['Member', 'Phone', 'Status', 'Plan', 'Paid until', 'Due', 'Last visit']}
          empty={!list.isLoading && rows.length === 0 && <Empty>No members match.</Empty>}>
          {rows.map((m) => (
            <tr key={m.id} className="cursor-pointer hover:bg-panel2" onClick={() => nav(`/members/${m.id}`)}>
              <Td><Link to={`/members/${m.id}`} className="font-medium">{m.name}</Link><div className="text-xs text-mute">{m.code}</div></Td>
              <Td className="num">{m.phone}</Td>
              <Td><Badge>{m.status}</Badge></Td>
              <Td>{m.current_plan_name ?? '—'}</Td>
              <Td>{date(m.paid_until)}</Td>
              <Td className={m.due_paise ? 'num text-warn' : 'num text-mute'}>{m.due_paise ? money(m.due_paise) : '—'}</Td>
              <Td className="text-mute">{dateTime(m.last_visit)}</Td>
            </tr>
          ))}
        </Table>
        {list.hasNextPage && <div className="mt-3 text-center"><Button onClick={() => list.fetchNextPage()} disabled={list.isFetchingNextPage}>Load more</Button></div>}
      </Card>
      <Modal open={adding} onClose={() => setAdding(false)} title="Add member" wide>
        <MemberForm onSaved={(id) => { setAdding(false); nav(`/members/${id}?sell=1`) }} />
      </Modal>
    </>
  )
}
