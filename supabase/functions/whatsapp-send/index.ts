// Send a reply from the WhatsApp inbox (FR-NTF-08). Replies are free service
// messages only within 24 hours of the member's last message, so outside that
// window this refuses and the desk uses the one-tap WhatsApp link instead.
// Secrets: WHATSAPP_TOKEN (a system user token); optional WHATSAPP_GRAPH_VERSION.
import { createClient } from 'npm:@supabase/supabase-js@2.120.0'
import { corsHeaders, json } from '../_shared/cors.ts'
import { PUBLIC_KEY, SERVICE_KEY, SUPABASE_URL } from '../_shared/keys.ts'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  const asCaller = createClient(SUPABASE_URL, PUBLIC_KEY, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } })
  const { data: me } = await asCaller.rpc('whoami')
  if (!me?.permissions?.includes('inbox.reply') || !me.staff) return json({ error: 'You do not have permission to reply.' }, 403)

  const body = await req.json().catch(() => ({}))
  const phone = String(body.phone ?? '').replace(/\D/g, '').slice(-10)
  const text = String(body.text ?? '').trim()
  if (phone.length !== 10 || !text) return json({ error: 'Enter a message.' }, 400)
  if (text.length > 4000) return json({ error: 'Keep the message under 4000 characters.' }, 400)

  const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } })
  const { data: cfgRow } = await admin.from('settings').select('value').eq('key', 'whatsapp_api').single()
  const cfg = cfgRow?.value ?? {}
  const token = Deno.env.get('WHATSAPP_TOKEN')
  if (!cfg.enabled || !cfg.phone_number_id || !token) return json({ error: 'The WhatsApp inbox is not switched on.' }, 503)

  const { data: last } = await admin.from('whatsapp_messages').select('created_at').eq('phone', phone).eq('direction', 'in')
    .order('created_at', { ascending: false }).limit(1).maybeSingle()
  if (!last || Date.now() - new Date(last.created_at).getTime() > 24 * 3600 * 1000) {
    return json({ error: 'The free reply window has closed (24 hours after their last message). Use the WhatsApp link instead.' }, 409)
  }

  const version = Deno.env.get('WHATSAPP_GRAPH_VERSION') ?? 'v26.0'
  const res = await fetch(`https://graph.facebook.com/${version}/${cfg.phone_number_id}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: '91' + phone, type: 'text', text: { preview_url: false, body: text } }),
  })
  const out = await res.json().catch(() => ({}))
  const waId = out?.messages?.[0]?.id ?? null
  const { error } = await admin.from('whatsapp_messages').insert({
    phone, direction: 'out', body: text, wa_message_id: waId, status: res.ok ? 'sent' : 'failed',
    error: res.ok ? null : out?.error?.message ?? `WhatsApp error ${res.status}`, sent_by: me.staff.id,
    member_id: (await admin.from('members').select('id').eq('phone', phone).is('deleted_at', null).maybeSingle()).data?.id ?? null,
  })
  if (error) return json({ error: error.message }, 500)
  if (!res.ok) return json({ error: out?.error?.message ?? 'WhatsApp did not accept the message.' }, 502)
  return json({ ok: true, id: waId })
})
