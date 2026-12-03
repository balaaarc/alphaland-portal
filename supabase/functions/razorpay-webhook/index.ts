// Razorpay calls this when a payment link is paid, expires or is cancelled.
// The signature proves the call came from Razorpay; the database makes the
// update safe to repeat, since Razorpay retries deliveries.
// Secret: RAZORPAY_WEBHOOK_SECRET (set the same value in the Razorpay dashboard).
import { createClient } from 'npm:@supabase/supabase-js@2.120.0'
import { hmacHex, safeEqual } from '../_shared/hmac.ts'
import { SERVICE_KEY, SUPABASE_URL } from '../_shared/keys.ts'

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('POST only', { status: 405 })
  const secret = Deno.env.get('RAZORPAY_WEBHOOK_SECRET')
  if (!secret) return new Response('Not configured', { status: 503 })
  const raw = await req.text()
  const given = req.headers.get('X-Razorpay-Signature') ?? ''
  if (!safeEqual(await hmacHex(secret, raw), given)) return new Response('Bad signature', { status: 401 })

  const evt = JSON.parse(raw)
  const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } })
  const linkId = evt?.payload?.payment_link?.entity?.id
  if (!linkId) return new Response('ignored', { status: 200 })

  if (evt.event === 'payment_link.paid') {
    const pay = evt.payload.payment?.entity ?? {}
    const { error } = await admin.rpc('settle_payment_link', {
      p_provider_link_id: linkId, p_payment_id: pay.id, p_amount_paise: pay.amount,
      p_fee_paise: pay.fee ?? 0, p_method: pay.method ?? null,
    })
    // A 500 makes Razorpay retry later, which is what we want if the database was busy.
    if (error) return new Response(error.message, { status: 500 })
  } else if (evt.event === 'payment_link.expired' || evt.event === 'payment_link.cancelled') {
    await admin.rpc('expire_payment_link', { p_provider_link_id: linkId, p_status: evt.event.split('.')[1] })
  }
  return new Response('ok', { status: 200 })
})
