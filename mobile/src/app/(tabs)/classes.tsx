import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Btn, Card, Divider, Empty, ErrorText, Row, Screen, T } from '@/components/ui'
import { useConfig, type Session } from '@/lib/data'
import { addDays, dayLabel, time12, today } from '@/lib/format'
import { rpc } from '@/lib/supabase'

export default function Classes() {
  const qc = useQueryClient()
  const cfg = useConfig()
  const canBook = cfg.data?.classes?.members_can_book !== false
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<unknown>(null)
  const s = useQuery({ queryKey: ['my-schedule'], queryFn: () => rpc<Session[]>('class_schedule', { p_from: today(), p_to: addDays(today(), 6) }) })
  const act = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key); setError(null)
    try { await fn(); await qc.invalidateQueries({ queryKey: ['my-schedule'] }) } catch (e) { setError(e) } finally { setBusy(null) }
  }
  const rows = s.data ?? []
  const days = [...new Set(rows.map((r) => r.class_date))]
  return (
    <Screen refreshing={s.isRefetching} onRefresh={() => s.refetch()}>
      <T size={24} bold>Classes this week</T>
      <ErrorText error={s.error ?? error} />
      {s.isSuccess && rows.length === 0 && <Card><Empty>No classes this week.</Empty></Card>}
      {days.map((d) => (
        <Card key={d} title={dayLabel(d)}>
          {rows.filter((x) => x.class_date === d).map((x, i) => {
            const key = x.class_id + x.class_date
            const full = x.booked >= x.capacity
            return (
              <Item key={key} first={i === 0}>
                <Row>
                  <T bold>{x.name}</T>
                  <T>{time12(x.start_time)}</T>
                </Row>
                <T mute size={13}>{[x.trainer, x.room, `${x.duration_minutes} min`, `${Math.max(x.capacity - x.booked, 0)} spaces left`].filter(Boolean).join(' · ')}</T>
                {x.my_booking
                  ? <Btn small label="Booked ✓  Cancel booking" busy={busy === key} disabled={!!busy} onPress={() => act(key, () => rpc('cancel_booking', { p_booking: x.my_booking }))} />
                  : canBook && <Btn small kind="primary" label={full ? 'Full' : 'Book'} disabled={full || !!busy} busy={busy === key} onPress={() => act(key, () => rpc('book_class', { p_class: x.class_id, p_date: x.class_date }))} />}
              </Item>
            )
          })}
        </Card>
      ))}
      {!canBook && rows.length > 0 && <T mute center size={13}>Ask the front desk to book a place for you.</T>}
    </Screen>
  )
}

function Item({ children, first }: { children: React.ReactNode; first: boolean }) {
  return <>{!first && <Divider />}{children}</>
}
