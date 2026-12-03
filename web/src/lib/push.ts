// Web push sign-up for members: free reminders instead of WhatsApp (FR-NTF).
import { q, supabase } from './supabase'

const VAPID = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined

export function pushSupported(): boolean {
  return Boolean(VAPID) && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

function keyBytes(b64: string): Uint8Array {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4)
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

export async function pushEnabled(): Promise<boolean> {
  if (!pushSupported()) return false
  const reg = await navigator.serviceWorker.getRegistration()
  return Boolean(await reg?.pushManager.getSubscription())
}

export async function enablePush(memberId: string): Promise<void> {
  if (!pushSupported()) throw new Error('This browser cannot show reminders. On iPhone, add the page to the Home Screen first.')
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') throw new Error('Notifications are blocked. Allow them in the browser settings to get reminders.')
  const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register('/sw.js'))
  await navigator.serviceWorker.ready
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID!) as BufferSource }))
  const json = sub.toJSON()
  await q(supabase.from('push_subscriptions').upsert({ member_id: memberId, endpoint: json.endpoint, keys: json.keys, user_agent: navigator.userAgent.slice(0, 200) }, { onConflict: 'endpoint' }))
}

export async function disablePush(): Promise<void> {
  const reg = await navigator.serviceWorker.getRegistration()
  const sub = await reg?.pushManager.getSubscription()
  if (!sub) return
  await q(supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint))
  await sub.unsubscribe()
}
