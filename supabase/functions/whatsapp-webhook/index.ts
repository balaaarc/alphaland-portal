// Meta calls this with members' incoming WhatsApp messages and the delivery
// status of our replies (FR-NTF-08).
// Secrets: WHATSAPP_VERIFY_TOKEN (any long random text, also typed into Meta),
// WHATSAPP_APP_SECRET (from the Meta app's basic settings).
import { createClient } from 'npm:@supabase/supabase-js@2.120.0'
import { hmacHex, safeEqual } from '../_shared/hmac.ts'
import { SERVICE_KEY, SUPABASE_URL } from '../_shared/keys.ts'

type Msg = { from: string; id: string; timestamp?: string; type: string; text?: { body: string }; caption?: string }
type Status = { id: string; status: string; errors?: { title?: string; message?: string }[] }

Deno.serve(async (req) => {
  const url = new URL(req.url)
  if (req.method === 'GET') {
    // One-time check when the webhook is added in Meta's dashboard.
    const ok = url.searchParams.get('hub.mode') === 'subscribe'
      && url.searchParams.get('hub.verify_token') === Deno.env.get('WHATSAPP_VERIFY_TOKEN')
    return ok ? new Response(url.searchParams.get('hub.challenge') ?? '', { status: 200 }) : new Response('Forbidden', { status: 403 })
  }
  if (req.method !== 'POST') return new Response('POST only', { status: 405 })
  const secret = Deno.env.get('WHATSAPP_APP_SECRET')
  if (!secret) return new Response('Not configured', { status: 503 })
  const raw = await req.text()
  const given = (req.headers.get('X-Hub-Signature-256') ?? '').replace(/^sha256=/, '')
  if (!safeEqual(await hmacHex(secret, raw), given)) return new Response('Bad signature', { status: 401 })

  const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } })
  const body = JSON.parse(raw)
  for (const entry of body.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value ?? {}
      for (const m of (value.messages ?? []) as Msg[]) {
        const text = m.type === 'text' ? m.text?.body ?? '' : `[${m.type}${m.caption ? ': ' + m.caption : ''}]`
        const at = m.timestamp ? new Date(Number(m.timestamp) * 1000).toISOString() : null
        const { error } = await admin.rpc('record_whatsapp_inbound', { p_from: m.from, p_wa_message_id: m.id, p_body: text, p_at: at })
        if (error) return new Response(error.message, { status: 500 })
      }
      for (const s of (value.statuses ?? []) as Status[]) {
        const err = s.errors?.[0]
        await admin.rpc('record_whatsapp_status', { p_wa_message_id: s.id, p_status: s.status, p_error: err ? err.message ?? err.title ?? null : null })
      }
    }
  }
  return new Response('ok', { status: 200 })
})
