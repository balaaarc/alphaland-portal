import { useEffect, useState } from 'react'
import { Linking, Pressable, Switch, View } from 'react-native'
import Ionicons from '@expo/vector-icons/Ionicons'
import { Btn, Card, Chips, ErrorText, Input, Row, Screen, T, useColors } from '@/components/ui'
import { useConfig, useMe } from '@/lib/data'
import { disablePush, enablePush, pushAvailable, savedToken } from '@/lib/push'
import { useSession } from '@/lib/session'
import { q, supabase } from '@/lib/supabase'

export default function More() {
  const cfg = useConfig()
  const { session, signOut } = useSession()
  const b = cfg.data?.business
  const phone = b?.phone?.replace(/[^\d+]/g, '')
  const wa = phone ? (phone.replace(/\D/g, '').length === 10 ? '91' + phone.replace(/\D/g, '') : phone.replace(/\D/g, '')) : null
  return (
    <Screen>
      <T size={24} bold>More</T>
      <Reminders />
      <Feedback categories={cfg.data?.feedback_categories ?? []} />
      {b && (
        <Card title={b.name ?? 'The gym'}>
          {b.address && <T mute>{b.address}</T>}
          {phone && (
            <Row style={{ justifyContent: 'flex-start' }}>
              <View style={{ flex: 1 }}><Btn small label="Call" onPress={() => Linking.openURL(`tel:${phone}`)} /></View>
              <View style={{ flex: 1 }}><Btn small label="WhatsApp" onPress={() => Linking.openURL(`https://wa.me/${wa}`)} /></View>
            </Row>
          )}
        </Card>
      )}
      <Card>
        <T mute size={13}>Signed in as {session?.user.email}</T>
        <Btn label="Sign out" onPress={signOut} />
      </Card>
    </Screen>
  )
}

function Reminders() {
  const c = useColors()
  const me = useMe()
  const [on, setOn] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  useEffect(() => { savedToken().then((t) => setOn(Boolean(t))) }, [])
  if (!pushAvailable()) return null
  const toggle = async (v: boolean) => {
    if (!me.data) return
    setBusy(true); setError(null)
    try { if (v) await enablePush(me.data.id); else await disablePush(); setOn(v) } catch (e) { setError(e) } finally { setBusy(false) }
  }
  return (
    <Card>
      <Row>
        <View style={{ flex: 1, gap: 2 }}>
          <T bold>Reminders on this phone</T>
          <T mute size={13}>Renewal dates, dues and class bookings, as notifications.</T>
        </View>
        <Switch value={!!on} disabled={busy || on === null || !me.data} onValueChange={toggle} trackColor={{ true: c.brand, false: c.line }} thumbColor={c.panel}
          accessibilityLabel="Reminders on this phone" />
      </Row>
      <ErrorText error={error} />
    </Card>
  )
}

const KINDS = [{ value: 'feedback', label: 'Feedback' }, { value: 'suggestion', label: 'Suggestion' }, { value: 'complaint', label: 'Complaint' }, { value: 'praise', label: 'Praise' }] as const
type Kind = (typeof KINDS)[number]['value']

function Feedback({ categories }: { categories: { value: string; label: string }[] }) {
  const c = useColors()
  const [kind, setKind] = useState<Kind>('feedback')
  const [category, setCategory] = useState('')
  const [message, setMessage] = useState('')
  const [rating, setRating] = useState(0)
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<unknown>(null)
  if (sent) {
    return (
      <Card>
        <T color={c.good} bold>Thank you! The gym team will look into it.</T>
        <Btn small kind="ghost" label="Send another" onPress={() => { setSent(false); setMessage(''); setRating(0); setCategory('') }} />
      </Card>
    )
  }
  const send = async () => {
    setBusy(true); setError(null)
    try {
      await q(supabase.from('feedback').insert({ kind, category: category || null, message: message.trim(), rating: rating || null }))
      setSent(true)
    } catch (e) { setError(e) } finally { setBusy(false) }
  }
  return (
    <Card title="Tell us how we're doing">
      <Chips<Kind> value={kind} onChange={setKind} options={[...KINDS]} />
      {categories.length > 0 && <Chips value={category} onChange={(v) => setCategory(v === category ? '' : v)} options={categories} />}
      <Input value={message} onChangeText={setMessage} placeholder="What's on your mind?" multiline style={{ minHeight: 96, paddingTop: 12, textAlignVertical: 'top' }} accessibilityLabel="Message" />
      <View style={{ flexDirection: 'row', gap: 6 }} accessibilityRole="adjustable" accessibilityLabel={`Rating ${rating} of 5`}>
        {[1, 2, 3, 4, 5].map((n) => (
          <Pressable key={n} onPress={() => setRating(n === rating ? 0 : n)} hitSlop={6} accessibilityRole="button" accessibilityLabel={`${n} star${n > 1 ? 's' : ''}`}>
            <Ionicons name={n <= rating ? 'star' : 'star-outline'} size={30} color={n <= rating ? c.brand : c.mute} />
          </Pressable>
        ))}
      </View>
      <ErrorText error={error} />
      <Btn label="Send" kind="primary" onPress={send} disabled={!message.trim()} busy={busy} />
    </Card>
  )
}
