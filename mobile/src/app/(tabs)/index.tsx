import { useEffect, useState } from 'react'
import { View } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { router } from 'expo-router'
import * as WebBrowser from 'expo-web-browser'
import QRCode from 'react-native-qrcode-svg'
import { Badge, Btn, Card, Divider, Empty, ErrorText, Row, Screen, T, useColors } from '@/components/ui'
import { useConfig, useMe, type Config, type Me } from '@/lib/data'
import { addDays, date, dateTime, money, today } from '@/lib/format'
import { callFunction, q, supabase } from '@/lib/supabase'

const CODE_KEY = 'alphaland.memberCard'

export default function Home() {
  const qc = useQueryClient()
  const col = useColors()
  const cfg = useConfig()
  const me = useMe()
  const [card, setCard] = useState<{ code: string; name: string } | null>(null)
  const m = me.data
  const c = cfg.data

  // Keep the check-in card on the phone so it still shows with no internet.
  useEffect(() => { AsyncStorage.getItem(CODE_KEY).then((v) => v && setCard(JSON.parse(v))).catch(() => undefined) }, [])
  useEffect(() => {
    if (m) { const v = { code: m.code, name: m.name }; setCard(v); AsyncStorage.setItem(CODE_KEY, JSON.stringify(v)).catch(() => undefined) }
  }, [m])

  const refresh = () => { qc.invalidateQueries() }
  const shown = m ?? card
  return (
    <Screen refreshing={me.isRefetching} onRefresh={refresh}>
      <ErrorText error={cfg.error ?? me.error} />
      {shown && (
        <Card>
          <T size={26} bold>Hi {shown.name.split(' ')[0]}</T>
          {m && (
            <>
              <Row style={{ justifyContent: 'flex-start' }}><Badge label={m.status} /><T mute>{m.code}</T></Row>
              <T>{m.current_plan_name ? <>On <T bold>{m.current_plan_name}</T></> : 'No current plan'}{m.paid_until ? <> till <T bold>{date(m.paid_until)}</T></> : null}</T>
              {m.due_paise > 0 && <T bold color={col.warn}>Balance due {money(m.due_paise)}</T>}
              {m.last_visit && <T mute size={13}>Last visit {dateTime(m.last_visit)}</T>}
            </>
          )}
        </Card>
      )}
      {shown && <MemberCard code={shown.code} />}
      {c?.self_checkin && <Btn label="Check in with the gym QR" kind="primary" onPress={() => router.push('/scan')} />}
      {m && c && <Pay me={m} cfg={c} />}
      {me.isSuccess && !m && <Card><Empty>We could not find your membership. Please ask the front desk.</Empty></Card>}
      {c && <T mute center size={13}>{[c.business.name, c.business.address, c.business.phone].filter(Boolean).join(' · ')}</T>}
    </Screen>
  )
}

function MemberCard({ code }: { code: string }) {
  return (
    <Card style={{ alignItems: 'center' }}>
      <View style={{ backgroundColor: '#FFFFFF', padding: 12, borderRadius: 12 }} accessible accessibilityLabel={`Check-in code ${code}`}>
        <QRCode value={code} size={200} />
      </View>
      <T mute>Show this at the desk to check in</T>
    </Card>
  )
}

function Pay({ me, cfg }: { me: Me; cfg: Config }) {
  const online = cfg.online_payments?.enabled === true
  const canRenew = online && cfg.online_payments?.members_can_renew !== false
  const plans = useQuery({ queryKey: ['member-plans'], enabled: canRenew,
    queryFn: async () => (await q(supabase.from('plan_catalogue').select('id, name, price_paise').eq('active', true).eq('kind', 'membership').order('sort'))) as { id: string; name: string; price_paise: number }[] })
  const open = useQuery({ queryKey: ['my-open-invoices'], enabled: online && me.due_paise > 0, queryFn: async () =>
    (await q(supabase.from('invoices').select('id, number, total_paise, paid_paise').in('status', ['issued', 'partial']).order('issued_on'))) as { id: string; number: string; total_paise: number; paid_paise: number }[] })
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<unknown>(null)
  const qc = useQueryClient()

  const go = async (key: string, body: Record<string, string>) => {
    setBusy(key); setError(null)
    try {
      const r = await callFunction<{ url: string }>('payment-link', body)
      await WebBrowser.openBrowserAsync(r.url)
      qc.invalidateQueries()
    } catch (e) { setError(e) } finally { setBusy(null) }
  }

  const expiring = me.paid_until != null && me.paid_until <= addDays(today(), 10)
  if (!online) {
    if (!expiring && me.due_paise === 0) return null
    return (
      <Card title="Renew or pay">
        <T>Pay at the front desk{cfg.business.upi_id ? <> or by UPI to <T bold>{cfg.business.upi_id}</T> and show the payment at the desk</> : null}.</T>
      </Card>
    )
  }
  return (
    <Card title="Pay online">
      {(open.data ?? []).map((i) => (
        <Row key={i.id}>
          <T>Balance on {i.number}: <T bold>{money(i.total_paise - i.paid_paise)}</T></T>
          <Btn small label="Pay now" kind="primary" busy={busy === i.id} disabled={!!busy} onPress={() => go(i.id, { invoice_id: i.id })} />
        </Row>
      ))}
      {canRenew && (
        <>
          {(open.data ?? []).length > 0 && <Divider />}
          <T mute>{me.paid_until ? `Renew (starts after ${date(me.paid_until)})` : 'Start a plan'}</T>
          {(plans.data ?? []).map((p) => (
            <Row key={p.id}>
              <T>{p.name} · <T bold>{money(p.price_paise)}</T></T>
              <Btn small label="Pay" busy={busy === p.id} disabled={!!busy} onPress={() => go(p.id, { plan_id: p.id })} />
            </Row>
          ))}
        </>
      )}
      <T mute size={13}>You pay securely on Razorpay by UPI, card or net banking. Your plan updates here once the payment is confirmed; pull down to refresh.</T>
      <ErrorText error={error} />
    </Card>
  )
}
