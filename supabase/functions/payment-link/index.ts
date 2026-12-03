// Create a Razorpay payment link for a member's dues or renewal (FR-PAY-04).
// The database decides who may ask and what the amount is; this function only
// talks to Razorpay, whose secret key never reaches the browser.
// Secrets: RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET; optional PORTAL_ORIGIN for the return page.
import { createClient } from 'npm:@supabase/supabase-js@2.120.0'
import { corsHeaders, json } from '../_shared/cors.ts'
import { PUBLIC_KEY, SERVICE_KEY, SUPABASE_URL } from '../_shared/keys.ts'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  const keyId = Deno.env.get('RAZORPAY_KEY_ID')
  const keySecret = Deno.env.get('RAZORPAY_KEY_SECRET')
  if (!keyId || !keySecret) return json({ error: 'Online payments are not set up yet.' }, 503)

  const body = await req.json().catch(() => ({}))
  const asCaller = createClient(SUPABASE_URL, PUBLIC_KEY, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } })
  const { data: link, error } = await asCaller.rpc('prepare_payment_link', {
    p_invoice: body.invoice_id ?? null, p_plan: body.plan_id ?? null, p_member: body.member_id ?? null,
  })
  if (error) return json({ error: error.message }, 400)

  const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } })
  const origin = Deno.env.get('PORTAL_ORIGIN')
  const contact = String(link.member.phone ?? '').replace(/\D/g, '').slice(-10)
  const res = await fetch('https://api.razorpay.com/v1/payment_links', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Basic ' + btoa(`${keyId}:${keySecret}`) },
    body: JSON.stringify({
      amount: link.amount_paise,
      currency: 'INR',
      accept_partial: false,
      description: String(link.description).slice(0, 2000),
      reference_id: String(link.id).replace(/-/g, '').slice(0, 40),
      customer: { name: link.member.name, contact: contact ? '+91' + contact : undefined, email: link.member.email ?? undefined },
      notify: { sms: false, email: Boolean(link.member.email) },
      reminder_enable: false,
      expire_by: Math.floor(new Date(link.expires_at).getTime() / 1000),
      notes: { link_id: link.id, member_code: link.member.code },
      ...(origin && origin !== '*' ? { callback_url: `${origin}/me?paid=1`, callback_method: 'get' } : {}),
    }),
  })
  const out = await res.json().catch(() => ({}))
  if (!res.ok || !out.id) {
    const msg = out?.error?.description ?? `Razorpay error ${res.status}`
    await admin.rpc('attach_payment_link', { p_id: link.id, p_provider_link_id: null, p_short_url: null, p_error: msg })
    return json({ error: msg }, 502)
  }
  const { error: attachErr } = await admin.rpc('attach_payment_link', { p_id: link.id, p_provider_link_id: out.id, p_short_url: out.short_url })
  if (attachErr) return json({ error: attachErr.message }, 500)
  return json({ id: link.id, url: out.short_url, amount_paise: link.amount_paise, description: link.description })
})
