import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Card, ErrorBox, Loading, PageHeader, Stat, Badge, Table, Td, Empty } from '../components/ui'
import { useAuth } from '../lib/auth'
import { date, money } from '../lib/format'
import { q, rpc, supabase } from '../lib/supabase'

type Stats = Record<string, number>

export default function Dashboard() {
  const { me, can } = useAuth()
  const stats = useQuery({ queryKey: ['dashboard'], queryFn: () => rpc<Stats>('dashboard_stats'), refetchInterval: 60_000 })
  const expiring = useQuery({
    queryKey: ['expiring-list'],
    enabled: can('members.read'),
    queryFn: () => q(supabase.from('member_overview').select('id, name, code, phone, current_plan_name, paid_until, status, due_paise')
      .in('status', ['expiring']).order('paid_until').limit(10)),
  })
  const s = stats.data
  const hour = Number(new Date().toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hour12: false }))
  const hello = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'

  return (
    <>
      <PageHeader title={`${hello}, ${me?.staff?.name.split(' ')[0] ?? ''}`} subtitle={date(new Date())} />
      <ErrorBox error={stats.error} />
      {!s ? <Loading /> : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Active members" value={s.active} hint={`${s.frozen} frozen`} />
            <Stat label="Expiring soon" value={s.expiring} tone={s.expiring ? 'warn' : undefined} />
            <Stat label="In the gym now" value={s.in_gym_now} hint={`${s.checkins_today} check-ins today`} />
            <Stat label="Expired, last 30 days" value={s.expired_30d} tone={s.expired_30d ? 'bad' : undefined} />
            {'collected_today' in s && <>
              <Stat label="Collected today" value={money(s.collected_today)} tone="good" />
              <Stat label="Collected this month" value={money(s.collected_month)} />
              <Stat label="Dues outstanding" value={money(s.dues_total)} tone={s.dues_total ? 'warn' : undefined} />
              <Stat label="Expenses this month" value={money(s.expenses_month)} />
            </>}
          </div>
          {s.whatsapp_tasks > 0 && can('messages.send') && (
            <Link to="/messages" className="block rounded-xl border border-brand/50 bg-brand/10 p-4 text-sm">
              <b>{s.whatsapp_tasks} WhatsApp reminder{s.whatsapp_tasks > 1 ? 's' : ''}</b> waiting to be sent from the gym phone. Open Messages →
            </Link>
          )}
          {can('members.read') && (
            <Card title="Plans ending soon" actions={<Link className="text-sm text-brand" to="/members?status=expiring">See all</Link>}>
              <Table head={['Member', 'Plan', 'Ends', 'Due']} empty={expiring.data?.length === 0 && <Empty>No plans ending this week.</Empty>}>
                {(expiring.data ?? []).map((m) => (
                  <tr key={m.id}>
                    <Td><Link className="font-medium hover:text-brand" to={`/members/${m.id}`}>{m.name}</Link> <span className="text-xs text-mute">{m.code}</span></Td>
                    <Td>{m.current_plan_name}</Td>
                    <Td><Badge tone="expiring">{date(m.paid_until)}</Badge></Td>
                    <Td className="num">{m.due_paise ? money(m.due_paise) : '—'}</Td>
                  </tr>
                ))}
              </Table>
            </Card>
          )}
        </div>
      )}
    </>
  )
}
