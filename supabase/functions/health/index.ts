// Called every 5 minutes by UptimeRobot (free). It:
//  1. runs a real database query, which keeps the free Supabase project from pausing
//  2. sends queued email and push reminders (browser push and the Android app), outside quiet hours
// Deploy with --no-verify-jwt. If HEALTH_KEY is set, callers must add ?key=...
import { createClient } from 'npm:@supabase/supabase-js@2.120.0'
import webpush from 'npm:web-push@3.6.7'
import { json } from '../_shared/cors.ts'
import { fcmConfigured, sendFcm } from '../_shared/fcm.ts'
import { SERVICE_KEY, SUPABASE_URL } from '../_shared/keys.ts'

const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } })

function inQuietHours(start: string, end: string): boolean {
  const now = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour12: false }).slice(0, 5)
  return start > end ? now >= start || now < end : now >= start && now < end
}

async function sendEmail(to: string, subject: string, text: string, from: { name: string; email: string }) {
  const key = Deno.env.get('BREVO_API_KEY')
  if (!key) throw new Error('BREVO_API_KEY not set')
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': key, 'Content-Type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ sender: from, to: [{ email: to }], subject, textContent: text }),
  })
  if (!res.ok) throw new Error(`Brevo ${res.status}: ${(await res.text()).slice(0, 200)}`)
}

Deno.serve(async (req) => {
  const want = Deno.env.get('HEALTH_KEY')
  if (want && new URL(req.url).searchParams.get('key') !== want) return json({ error: 'forbidden' }, 403)

  const { data: health, error } = await admin.rpc('health')
  if (error) return json({ ok: false, error: error.message }, 500)

  const { data: settings } = await admin.from('settings').select('key, value').in('key', ['reminders', 'business'])
  const cfg = Object.fromEntries((settings ?? []).map((s) => [s.key, s.value]))
  const quiet = inQuietHours(cfg.reminders?.quiet_start ?? '21:00', cfg.reminders?.quiet_end ?? '07:00')
  const sent = { email: 0, push: 0, failed: 0, quiet }
  if (quiet) return json({ ...health, sent })

  const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY')
  const vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY')
  if (vapidPublic && vapidPrivate) webpush.setVapidDetails(`mailto:${Deno.env.get('MAIL_FROM') ?? 'admin@example.com'}`, vapidPublic, vapidPrivate)
  const fcm = fcmConfigured()
  const from = { name: cfg.business?.name ?? 'AlphaLand Gym', email: Deno.env.get('MAIL_FROM') ?? '' }

  const { data: queue } = await admin.from('notifications').select('id, member_id, channel, to_address, subject, body, attempts')
    .eq('status', 'pending').in('channel', ['email', 'push']).lte('scheduled_for', new Date().toISOString())
    .lt('attempts', 5).order('scheduled_for').limit(40)

  for (const n of queue ?? []) {
    try {
      if (n.channel === 'email') {
        if (!from.email) throw new Error('MAIL_FROM not set')
        await sendEmail(n.to_address, n.subject ?? from.name, n.body, from)
        sent.email++
      } else {
        const { data: subs } = await admin.from('push_subscriptions').select('id, kind, endpoint, keys').eq('member_id', n.member_id)
        let delivered = 0
        for (const s of subs ?? []) {
          try {
            if (s.kind === 'fcm') {
              // Member Android app, through Firebase.
              if (!fcm) continue
              if (await sendFcm(fcm, s.endpoint, n.subject ?? from.name, n.body) === 'gone') await admin.from('push_subscriptions').delete().eq('id', s.id)
              else delivered++
            } else {
              if (!vapidPublic || !vapidPrivate) continue
              await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, JSON.stringify({ title: n.subject, body: n.body, url: '/me' }))
              delivered++
            }
          } catch (e) {
            const code = (e as { statusCode?: number }).statusCode
            if (code === 404 || code === 410) await admin.from('push_subscriptions').delete().eq('id', s.id)
          }
        }
        if (!delivered) throw new Error('No working push subscription')
        sent.push++
      }
      await admin.from('notifications').update({ status: 'sent', sent_at: new Date().toISOString(), attempts: n.attempts + 1, error: null }).eq('id', n.id)
    } catch (e) {
      sent.failed++
      const attempts = n.attempts + 1
      // Push failed for good: fall back to a WhatsApp task for the front desk.
      const fallback = n.channel === 'push' && attempts >= 2
      await admin.from('notifications').update({
        attempts, error: String((e as Error).message).slice(0, 300),
        status: attempts >= 5 ? 'failed' : 'pending',
        ...(fallback ? { channel: 'whatsapp_manual', to_address: null } : {}),
        scheduled_for: new Date(Date.now() + 2 ** attempts * 60_000).toISOString(),
      }).eq('id', n.id)
    }
  }
  return json({ ...health, sent })
})
