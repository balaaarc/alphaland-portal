import { useState } from 'react'
import { Pressable } from 'react-native'
import { useQuery } from '@tanstack/react-query'
import { router } from 'expo-router'
import { Badge, Card, Chips, Divider, Empty, ErrorText, Row, Screen, T, useColors } from '@/components/ui'
import { date, dateTime, money } from '@/lib/format'
import { q, supabase } from '@/lib/supabase'

type Tab = 'payments' | 'visits' | 'messages'

export default function History() {
  const c = useColors()
  const [tab, setTab] = useState<Tab>('payments')
  const inv = useQuery({ queryKey: ['my-invoices'], enabled: tab === 'payments', queryFn: async () =>
    (await q(supabase.from('invoices').select('id, number, issued_on, total_paise, paid_paise, refunded_paise, status').order('issued_on', { ascending: false }).limit(30))) as
      { id: string; number: string; issued_on: string; total_paise: number; paid_paise: number; refunded_paise: number; status: string }[] })
  const visits = useQuery({ queryKey: ['my-visits'], enabled: tab === 'visits', queryFn: async () =>
    (await q(supabase.from('attendance').select('id, checked_in_at').order('checked_in_at', { ascending: false }).limit(50))) as { id: string; checked_in_at: string }[] })
  const msgs = useQuery({ queryKey: ['my-messages'], enabled: tab === 'messages', queryFn: async () =>
    (await q(supabase.from('notifications').select('id, subject, body, created_at').in('status', ['sent', 'done']).order('created_at', { ascending: false }).limit(30))) as
      { id: string; subject: string | null; body: string; created_at: string }[] })
  const cur = tab === 'payments' ? inv : tab === 'visits' ? visits : msgs

  return (
    <Screen refreshing={cur.isRefetching} onRefresh={() => cur.refetch()}>
      <T size={24} bold>History</T>
      <Chips<Tab> value={tab} onChange={setTab} options={[{ value: 'payments', label: 'Payments' }, { value: 'visits', label: 'Visits' }, { value: 'messages', label: 'Messages' }]} />
      <ErrorText error={cur.error} />
      <Card>
        {tab === 'payments' && (inv.isSuccess && inv.data.length === 0 ? <Empty>No invoices yet.</Empty> : (inv.data ?? []).map((i, n) => (
          <Pressable key={i.id} onPress={() => router.push({ pathname: '/invoice/[id]', params: { id: i.id } })} accessibilityRole="button" accessibilityLabel={`Invoice ${i.number}`} style={{ gap: 4 }}>
            {n > 0 && <Divider />}
            <Row><T bold color={c.brand}>{i.number}</T><T>{money(i.total_paise)}</T></Row>
            <Row><T mute size={13}>{date(i.issued_on)}{i.refunded_paise > 0 ? ` · refunded ${money(i.refunded_paise)}` : ''}</T><Badge label={i.status} /></Row>
          </Pressable>
        )))}
        {tab === 'visits' && (visits.isSuccess && visits.data.length === 0 ? <Empty>No visits yet.</Empty> : (visits.data ?? []).map((v, n) => (
          <Row key={v.id} style={{ borderTopWidth: n > 0 ? 0.5 : 0, borderTopColor: c.line, paddingTop: n > 0 ? 8 : 0 }}><T>{dateTime(v.checked_in_at)}</T></Row>
        )))}
        {tab === 'messages' && (msgs.isSuccess && msgs.data.length === 0 ? <Empty>No messages yet.</Empty> : (msgs.data ?? []).map((m, n) => (
          <Pressable key={m.id} style={{ gap: 2 }}>
            {n > 0 && <Divider />}
            <T>{m.subject ? <T bold>{m.subject}. </T> : null}{m.body}</T>
            <T mute size={12}>{dateTime(m.created_at)}</T>
          </Pressable>
        )))}
      </Card>
    </Screen>
  )
}
