// Firebase Cloud Messaging (HTTP v1) for the member Android app. Free.
// Secret: FIREBASE_SERVICE_ACCOUNT = the whole JSON key file of a Firebase service account
// (Firebase console > Project settings > Service accounts > Generate new private key).

type ServiceAccount = { project_id: string; client_email: string; private_key: string }

let cached: { token: string; until: number; project: string } | null = null

function b64url(data: ArrayBuffer | Uint8Array | string): string {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data)
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function accessToken(sa: ServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000)
  if (cached && cached.project === sa.project_id && cached.until > now + 60) return cached.token
  const pem = sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0))
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claims = b64url(JSON.stringify({
    iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  }))
  const sig = b64url(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${head}.${claims}`)))
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claims}.${sig}` }),
  })
  const j = await res.json()
  if (!res.ok) throw new Error(`Firebase sign-in failed: ${j.error_description ?? j.error ?? res.status}`)
  cached = { token: j.access_token, until: now + Number(j.expires_in ?? 3600), project: sa.project_id }
  return cached.token
}

export function fcmConfigured(): ServiceAccount | null {
  const raw = Deno.env.get('FIREBASE_SERVICE_ACCOUNT')
  if (!raw) return null
  try { return JSON.parse(raw) as ServiceAccount } catch { return null }
}

/** Sends one notification. Returns 'gone' when the phone uninstalled the app or the token is invalid. */
export async function sendFcm(sa: ServiceAccount, token: string, title: string, body: string): Promise<'sent' | 'gone'> {
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await accessToken(sa)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: { token, notification: { title, body }, android: { priority: 'high', notification: { channel_id: 'reminders' } } } }),
  })
  if (res.ok) return 'sent'
  const j = await res.json().catch(() => ({}))
  const status = j?.error?.status as string | undefined
  const code = (j?.error?.details ?? []).map((d: { errorCode?: string }) => d.errorCode).find(Boolean) as string | undefined
  if (res.status === 404 || code === 'UNREGISTERED' || (res.status === 400 && status === 'INVALID_ARGUMENT')) return 'gone'
  throw new Error(`Firebase: ${j?.error?.message ?? res.status}`)
}
