import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Send } from 'lucide-react'
import { Badge, Button, Card, Empty, ErrorBox, Notice, PageHeader, Textarea, cx } from '../components/ui'
import { dateTime, whatsappLink } from '../lib/format'
import { callFunction } from '../lib/functions'
import { useSettings } from '../lib/settings'
import { q, rpc, supabase } from '../lib/supabase'

type Conv = { phone: string; member_id: string | null; name: string | null; last_body: string; last_at: string; last_direction: string; unread: number; window_open: boolean }
type Msg = { id: string; direction: string; body: string; status: string; error: string | null; created_at: string; staff: { name: string } | null }

export default function Inbox() {
  const settings = useSettings()
  const enabled = Boolean(settings.data?.whatsapp_api?.enabled)
  const [phone, setPhone] = useState<string | null>(null)
  const convs = useQuery({ queryKey: ['inbox'], refetchInterval: 20_000, queryFn: () => rpc<Conv[]>('whatsapp_conversations') })
  const current = convs.data?.find((c) => c.phone === phone) ?? null
  return (
    <>
      <PageHeader title="WhatsApp inbox" subtitle="Messages members send to the gym's WhatsApp Business number." />
      {!enabled && <Notice tone="warn">The inbox is switched off. It needs a WhatsApp Business API number; see docs/SETUP.md, step 9. Until then, reminders go out with the one-tap WhatsApp links under Messages.</Notice>}
      <div className="mt-4 grid gap-4 lg:grid-cols-[320px_1fr]">
        <Card className={cx('p-0', phone && 'hidden lg:block')}>
          <ErrorBox error={convs.error} />
          {(convs.data ?? []).length === 0 && <Empty>No messages yet.</Empty>}
          <div className="divide-y divide-line">
            {(convs.data ?? []).map((c) => (
              <button key={c.phone} onClick={() => setPhone(c.phone)} className={cx('block w-full px-4 py-3 text-left hover:bg-panel2', c.phone === phone && 'bg-panel2')}>
                <div className="flex justify-between gap-2"><b className="truncate">{c.name ?? c.phone}</b>{c.unread > 0 && <Badge tone="pending">{c.unread}</Badge>}</div>
                <div className="truncate text-sm text-mute">{c.last_direction === 'out' ? 'You: ' : ''}{c.last_body}</div>
                <div className="text-xs text-mute">{dateTime(c.last_at)}</div>
              </button>
            ))}
          </div>
        </Card>
        {current ? <Thread conv={current} enabled={enabled} onBack={() => setPhone(null)} /> : <Card className="hidden lg:block"><Empty>Pick a conversation.</Empty></Card>}
      </div>
    </>
  )
}

function Thread({ conv, enabled, onBack }: { conv: Conv; enabled: boolean; onBack: () => void }) {
  const qc = useQueryClient()
  const [text, setText] = useState('')
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const end = useRef<HTMLDivElement>(null)
  const msgs = useQuery({ queryKey: ['inbox-thread', conv.phone], refetchInterval: 10_000, queryFn: async () =>
    (await q(supabase.from('whatsapp_messages').select('id, direction, body, status, error, created_at, staff:sent_by(name)').eq('phone', conv.phone).order('created_at').limit(300))) as unknown as Msg[] })
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
    if (conv.unread > 0) rpc('mark_whatsapp_read', { p_phone: conv.phone }).then(() => qc.invalidateQueries({ queryKey: ['inbox'] })).catch(() => undefined)
  }, [msgs.data?.length, conv.phone, conv.unread, qc])
  return (
    <Card title={<span>{conv.member_id ? <Link to={`/members/${conv.member_id}`}>{conv.name}</Link> : conv.name ?? conv.phone} <span className="text-sm font-normal text-mute">{conv.phone}</span></span>}
      actions={<Button size="sm" variant="ghost" className="lg:hidden" onClick={onBack}>Back</Button>}>
      <div className="max-h-[55vh] space-y-2 overflow-y-auto pr-1">
        {(msgs.data ?? []).map((m) => (
          <div key={m.id} className={cx('max-w-[80%] rounded-xl px-3 py-2 text-sm', m.direction === 'in' ? 'bg-panel2' : 'ml-auto bg-brand/15')}>
            <div className="whitespace-pre-wrap">{m.body}</div>
            <div className="mt-1 text-[11px] text-mute">{dateTime(m.created_at)}{m.direction === 'out' && ` · ${m.status}${m.staff ? ` · ${m.staff.name}` : ''}`}{m.error && <span className="text-bad"> · {m.error}</span>}</div>
          </div>
        ))}
        <div ref={end} />
      </div>
      <div className="mt-3 border-t border-line pt-3">
        {conv.window_open && enabled ? (
          <div className="flex gap-2">
            <Textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="Type a reply" />
            <Button variant="primary" disabled={busy || !text.trim()} aria-label="Send" onClick={async () => {
              setBusy(true); setError(null)
              try { await callFunction('whatsapp-send', { phone: conv.phone, text }); setText(''); qc.invalidateQueries({ queryKey: ['inbox-thread', conv.phone] }); qc.invalidateQueries({ queryKey: ['inbox'] }) }
              catch (e) { setError(e) } finally { setBusy(false) }
            }}><Send size={16} /></Button>
          </div>
        ) : (
          <p className="text-sm text-mute">{enabled ? 'More than 24 hours since their last message, so a free reply is not possible here. ' : ''}
            <a className="text-brand" href={whatsappLink(conv.phone, '')} target="_blank" rel="noreferrer">Reply from the gym phone</a> instead.</p>
        )}
        <ErrorBox error={error} />
      </div>
    </Card>
  )
}
