import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Activity, ArrowRight, Hourglass, IndianRupee, MessageCircle, Receipt, ScanLine, TrendingUp, UserPlus, UserX, Users, Wallet } from 'lucide-react'
import { Avatar, Badge, Button, Card, Empty, ErrorBox, Loading, Stat, Table, Td } from '../components/ui'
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
      <section className="glass animate-rise relative mb-6 overflow-hidden rounded-3xl p-5 sm:p-7">
        <div aria-hidden className="pointer-events-none absolute -top-24 -right-16 h-64 w-64 rounded-full bg-brand/25 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute top-0 right-24 hidden h-full w-6 -skew-x-[24deg] bg-brand/15 sm:block" />
        <div aria-hidden className="pointer-events-none absolute top-0 right-14 hidden h-full w-2 -skew-x-[24deg] bg-brand/25 sm:block" />
        <div className="relative flex flex-wrap items-end justify-between gap-5">
          <div>
            <div className="text-xs font-semibold tracking-[0.2em] text-mute uppercase">{date(new Date())}</div>
            <h1 className="mt-1 font-display text-4xl leading-none font-extrabold uppercase italic sm:text-6xl">
              {hello}, <span className="text-brand-gradient pr-1">{me?.staff?.name.split(' ')[0] ?? ''}</span>
            </h1>
            {s && (
              <p className="mt-3 text-sm text-mute">
                <span className="relative mr-2 inline-flex h-2.5 w-2.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-good opacity-60" /><span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-good" /></span>
                <b className="text-ink">{s.in_gym_now}</b> in the gym right now · {s.checkins_today} check-ins today
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {can('attendance.write') && <Link to="/check-in"><Button variant="primary"><ScanLine size={16} /> Check in</Button></Link>}
            {can('members.write') && <Link to="/members?new=1"><Button><UserPlus size={16} /> Add member</Button></Link>}
          </div>
        </div>
      </section>
      <ErrorBox error={stats.error} />
      {!s ? <Loading /> : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            <Stat icon={Users} label="Active members" value={s.active} hint={`${s.frozen} frozen`} tone="brand" />
            <Stat icon={Hourglass} label="Expiring soon" value={s.expiring} tone={s.expiring ? 'warn' : undefined} hint="Ending in the next 7 days" />
            <Stat icon={Activity} label="In the gym now" value={s.in_gym_now} hint={`${s.checkins_today} check-ins today`} tone="good" />
            <Stat icon={UserX} label="Expired, last 30 days" value={s.expired_30d} tone={s.expired_30d ? 'bad' : undefined} hint="Worth a win-back call" />
          </div>
          {'collected_today' in s && (
            <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
              <Stat icon={IndianRupee} label="Collected today" value={money(s.collected_today)} tone="good" />
              <Stat icon={TrendingUp} label="Collected this month" value={money(s.collected_month)} />
              <Stat icon={Wallet} label="Dues outstanding" value={money(s.dues_total)} tone={s.dues_total ? 'warn' : undefined} />
              <Stat icon={Receipt} label="Expenses this month" value={money(s.expenses_month)} />
            </div>
          )}
          {s.whatsapp_tasks > 0 && can('messages.send') && (
            <Link to="/messages" className="glass group flex items-center gap-4 rounded-2xl border-brand/40! bg-brand/10! p-4 text-sm transition hover:bg-brand/15!">
              <span className="brand-gradient flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"><MessageCircle size={20} /></span>
              <span className="flex-1"><b>{s.whatsapp_tasks} WhatsApp reminder{s.whatsapp_tasks > 1 ? 's' : ''}</b> waiting to be sent from the gym phone.</span>
              <ArrowRight size={18} className="text-brand transition group-hover:translate-x-1" />
            </Link>
          )}
          {can('members.read') && (
            <Card title="Plans ending soon" actions={<Link className="text-sm font-medium text-brand hover:underline" to="/members?status=expiring">See all</Link>}>
              <Table head={['Member', 'Plan', 'Ends', 'Due']} empty={expiring.data?.length === 0 && <Empty>No plans ending this week.</Empty>}>
                {(expiring.data ?? []).map((m) => (
                  <tr key={m.id}>
                    <Td><Link className="flex items-center gap-3 hover:text-brand" to={`/members/${m.id}`}><Avatar name={m.name} size="sm" /><span><span className="block font-medium">{m.name}</span><span className="text-xs text-mute">{m.code}</span></span></Link></Td>
                    <Td>{m.current_plan_name}</Td>
                    <Td><Badge tone="expiring">{date(m.paid_until)}</Badge></Td>
                    <Td className={m.due_paise ? 'num font-semibold text-warn' : 'num text-mute'}>{m.due_paise ? money(m.due_paise) : '—'}</Td>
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
