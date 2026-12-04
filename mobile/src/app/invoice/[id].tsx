import { useQuery } from '@tanstack/react-query'
import { useLocalSearchParams } from 'expo-router'
import { ActivityIndicator } from 'react-native'
import { Badge, Card, Divider, ErrorText, Row, Screen, T, useColors } from '@/components/ui'
import { date, money } from '@/lib/format'
import { q, supabase } from '@/lib/supabase'

type Inv = {
  id: string; number: string; issued_on: string; subtotal_paise: number; discount_paise: number; tax_paise: number; round_off_paise: number
  total_paise: number; paid_paise: number; refunded_paise: number; status: string
  invoice_lines: { id: string; description: string; quantity: number | null; amount_paise: number }[]
  payments: { id: string; receipt_number: string; paid_on: string; amount_paise: number; mode: string }[]
}

export default function InvoiceScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const c = useColors()
  const inv = useQuery({ queryKey: ['invoice', id], queryFn: async () =>
    (await q(supabase.from('invoices').select('id, number, issued_on, subtotal_paise, discount_paise, tax_paise, round_off_paise, total_paise, paid_paise, refunded_paise, status, invoice_lines(id, description, quantity, amount_paise), payments(id, receipt_number, paid_on, amount_paise, mode)').eq('id', id).single())) as unknown as Inv })
  const i = inv.data
  return (
    <Screen refreshing={inv.isRefetching} onRefresh={() => inv.refetch()}>
      <ErrorText error={inv.error} />
      {inv.isLoading && <ActivityIndicator color={c.brand} />}
      {i && (
        <>
          <Card>
            <Row><T size={20} bold>{i.number}</T><Badge label={i.status} /></Row>
            <T mute>{date(i.issued_on)}</T>
          </Card>
          <Card title="Items">
            {i.invoice_lines.map((l, n) => (
              <Row key={l.id} style={{ borderTopWidth: n ? 0.5 : 0, borderTopColor: c.line, paddingTop: n ? 8 : 0 }}>
                <T>{l.description}{l.quantity && l.quantity > 1 ? ` × ${l.quantity}` : ''}</T><T>{money(l.amount_paise)}</T>
              </Row>
            ))}
            <Divider />
            {i.discount_paise > 0 && <Row><T mute>Discount</T><T>−{money(i.discount_paise)}</T></Row>}
            {i.tax_paise > 0 && <Row><T mute>GST</T><T>{money(i.tax_paise)}</T></Row>}
            {i.round_off_paise !== 0 && <Row><T mute>Round off</T><T>{money(i.round_off_paise)}</T></Row>}
            <Row><T bold>Total</T><T bold>{money(i.total_paise)}</T></Row>
            <Row><T mute>Paid</T><T>{money(i.paid_paise)}</T></Row>
            {i.refunded_paise > 0 && <Row><T mute>Refunded</T><T>{money(i.refunded_paise)}</T></Row>}
            {i.total_paise - i.paid_paise > 0 && i.status !== 'cancelled' && <Row><T bold color={c.warn}>Balance</T><T bold color={c.warn}>{money(i.total_paise - i.paid_paise)}</T></Row>}
          </Card>
          {i.payments.length > 0 && (
            <Card title="Payments">
              {i.payments.map((p) => <T key={p.id}>{p.receipt_number} · {date(p.paid_on)} · {p.mode.toUpperCase()} · {money(p.amount_paise)}</T>)}
            </Card>
          )}
        </>
      )}
    </Screen>
  )
}
