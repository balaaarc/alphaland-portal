// deno test --allow-env supabase/functions/_shared/fcm_test.ts
import { assertEquals, assert } from 'jsr:@std/assert@1'
import { sendFcm } from './fcm.ts'

async function serviceAccount() {
  const kp = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])
  const der = new Uint8Array(await crypto.subtle.exportKey('pkcs8', kp.privateKey))
  const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...der)).replace(/(.{64})/g, '$1\n')}\n-----END PRIVATE KEY-----\n`
  return { sa: { project_id: 'alphaland-test', client_email: 'push@alphaland-test.iam.gserviceaccount.com', private_key: pem }, publicKey: kp.publicKey }
}

Deno.test('signs a Google token request, sends to FCM, and spots dead tokens', async () => {
  const { sa, publicKey } = await serviceAccount()
  const calls: { url: string; body: string; auth?: string }[] = []
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    const body = String(init?.body ?? '')
    calls.push({ url, body, auth: (init?.headers as Record<string, string>)?.Authorization })
    if (url.startsWith('https://oauth2.googleapis.com/token')) {
      const jwt = new URLSearchParams(body).get('assertion')!
      const [h, c, s] = jwt.split('.')
      const dec = (x: string) => Uint8Array.from(atob(x.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (x.length % 4)) % 4)), (ch) => ch.charCodeAt(0))
      const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', publicKey, dec(s), new TextEncoder().encode(`${h}.${c}`))
      const claims = JSON.parse(new TextDecoder().decode(dec(c)))
      if (!ok || claims.iss !== sa.client_email || claims.scope !== 'https://www.googleapis.com/auth/firebase.messaging') return new Response('{"error":"bad"}', { status: 400 })
      return Response.json({ access_token: 'ya29.test', expires_in: 3600 })
    }
    const msg = JSON.parse(body).message
    if (msg.token === 'dead') return Response.json({ error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } }, { status: 404 })
    return Response.json({ name: 'projects/alphaland-test/messages/1' })
  }) as typeof fetch
  try {
    assertEquals(await sendFcm(sa, 'live', 'Plan ends 10-12-2026', 'Tap to renew.'), 'sent')
    assertEquals(await sendFcm(sa, 'dead', 'x', 'y'), 'gone')
    const sends = calls.filter((x) => x.url.includes('fcm.googleapis.com'))
    assertEquals(sends[0].url, 'https://fcm.googleapis.com/v1/projects/alphaland-test/messages:send')
    assertEquals(sends[0].auth, 'Bearer ya29.test')
    assertEquals(JSON.parse(sends[0].body).message.android.notification.channel_id, 'reminders')
    assert(calls.filter((x) => x.url.includes('oauth2')).length === 1, 'access token is reused')
  } finally {
    globalThis.fetch = realFetch
  }
})
