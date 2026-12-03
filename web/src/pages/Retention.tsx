import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Card, Empty, ErrorBox, PageHeader, Table, Tabs, Td } from '../components/ui'
import { useState } from 'react'
import { date, whatsappLink } from '../lib/format'
import { useSettings } from '../lib/settings'
import { rpc } from '../lib/supabase'

type Row = { list: 'winback' | 'inactive'; member_id: string; name: string; phone: string; code: string; plan: string | null; paid_until: string | null; last_visit: string | null; days: number }

export default function Retention() {
  const [tab, setTab] = useState<'winback' | 'inactive'>('winback')
  const settings = useSettings()
  const gym = String(settings.data?.business?.name ?? 'the gym')
  const r = useQuery({ queryKey: ['retention'], queryFn: () => rpc<Row[]>('retention_lists') })
  const rows = (r.data ?? []).filter((x) => x.list === tab)
  const msg = (x: Row) => tab === 'winback'
    ? `Hi ${x.name.split(' ')[0]}, we miss you at ${gym}! Your plan ended on ${date(x.paid_until)}. Come back this week and get back on track.`
    : `Hi ${x.name.split(' ')[0]}, we haven't seen you at ${gym} for a while. Is everything okay? Your plan is still running till ${date(x.paid_until)}.`
  return (
    <>
      <PageHeader title="Win-back and churn risk" subtitle="Members worth a call this week. The number of days is set in Settings, Rules, Retention." />
      <Tabs value={tab} onChange={setTab} tabs={[
        { value: 'winback', label: `Expired, not renewed (${(r.data ?? []).filter((x) => x.list === 'winback').length})` },
        { value: 'inactive', label: `Active but not visiting (${(r.data ?? []).filter((x) => x.list === 'inactive').length})` },
      ]} />
      <Card>
        <ErrorBox error={r.error} />
        <Table head={['Member', 'Plan', tab === 'winback' ? 'Ended' : 'Paid until', 'Last visit', 'Days', '']} empty={!r.isLoading && rows.length === 0 && <Empty>Nobody on this list. 🎉</Empty>}>
          {rows.map((x) => (
            <tr key={x.member_id}>
              <Td><Link to={`/members/${x.member_id}`} className="font-medium">{x.name}</Link> <span className="text-xs text-mute">{x.code}</span></Td>
              <Td>{x.plan ?? '—'}</Td>
              <Td>{date(x.paid_until)}</Td>
              <Td>{date(x.last_visit)}</Td>
              <Td className="num">{x.days}</Td>
              <Td><a className="text-sm text-brand" href={whatsappLink(x.phone, msg(x))} target="_blank" rel="noreferrer">WhatsApp</a></Td>
            </tr>
          ))}
        </Table>
      </Card>
    </>
  )
}
