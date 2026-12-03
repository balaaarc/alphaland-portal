import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Badge, Button, Card, Empty, ErrorBox, Notice, PageHeader, Table, Tabs, Td } from '../components/ui'
import { dateTime, whatsappLink } from '../lib/format'
import { q, rpc, supabase } from '../lib/supabase'

type N = { id: string; event: string; channel: string; to_address: string | null; body: string; status: string; created_at: string; error: string | null; members: { id: string; name: string; phone: string } | null }
type Tab = 'whatsapp' | 'log'

export default function Messages() {
  const qc = useQueryClient()
  const [tab, setTab] = useState<Tab>('whatsapp')
  const [error, setError] = useState<unknown>(null)
  const tasks = useQuery({
    queryKey: ['notifications', tab],
    queryFn: async () => {
      let qy = supabase.from('notifications').select('id, event, channel, to_address, body, status, created_at, error, members(id, name, phone)').order('created_at', { ascending: false }).limit(200)
      if (tab === 'whatsapp') qy = qy.eq('channel', 'whatsapp_manual').eq('status', 'pending')
      return (await q(qy)) as unknown as N[]
    },
  })
  async function mark(id: string, status: 'done' | 'skipped') {
    await rpc('mark_notification', { p_id: id, p_status: status }); qc.invalidateQueries({ queryKey: ['notifications'] }); qc.invalidateQueries({ queryKey: ['dashboard'] })
  }
  return (
    <>
      <PageHeader title="Messages" subtitle="Reminders go by app notification or email for free. Members with neither show up here to send from the gym phone."
        actions={<Button onClick={async () => { setError(null); try { const r = await rpc<Record<string, number>>('queue_daily_reminders'); alert(`Queued: ${r.renewal} renewal, ${r.expired} expired, ${r.dues} dues, ${r.birthday} birthday.`); qc.invalidateQueries({ queryKey: ['notifications'] }) } catch (e) { setError(e) } }}>Run today's reminders now</Button>} />
      <ErrorBox error={error} />
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'whatsapp', label: `WhatsApp to send${tab === 'whatsapp' && tasks.data ? ` (${tasks.data.length})` : ''}` }, { value: 'log', label: 'All messages' }]} />
      {tab === 'whatsapp' && (
        <div className="space-y-3">
          <Notice>Tap <b>Open WhatsApp</b>, press send in WhatsApp, then come back and tap <b>Sent</b>. Use the gym's phone so members see the gym's number.</Notice>
          {tasks.data?.length === 0 && <Card><Empty>Nothing to send. 🎉</Empty></Card>}
          {(tasks.data ?? []).map((n) => (
            <Card key={n.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="mb-1 text-sm"><Link to={`/members/${n.members?.id}`} className="font-semibold">{n.members?.name}</Link> <span className="text-mute">· {n.event.replace('_', ' ')} · {dateTime(n.created_at)}</span></div>
                  <p className="whitespace-pre-line text-sm text-mute">{n.body}</p>
                </div>
                <div className="flex gap-2">
                  <a href={whatsappLink(n.to_address ?? n.members?.phone ?? '', n.body)} target="_blank" rel="noreferrer"><Button variant="primary">Open WhatsApp</Button></a>
                  <Button onClick={() => mark(n.id, 'done')}>Sent</Button>
                  <Button variant="ghost" onClick={() => mark(n.id, 'skipped')}>Skip</Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
      {tab === 'log' && (
        <Card>
          <Table head={['When', 'Member', 'Event', 'Channel', 'Status']}>
            {(tasks.data ?? []).map((n) => (
              <tr key={n.id}>
                <Td className="whitespace-nowrap">{dateTime(n.created_at)}</Td>
                <Td>{n.members?.name}</Td>
                <Td className="capitalize">{n.event.replace('_', ' ')}</Td>
                <Td>{n.channel.replace('_', ' ')}</Td>
                <Td><Badge>{n.status}</Badge>{n.error && <div className="text-xs text-bad">{n.error}</div>}</Td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
    </>
  )
}
