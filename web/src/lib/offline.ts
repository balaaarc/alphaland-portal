// Offline check-in for the front desk (NFR-REL-04). While online, the desk
// keeps a copy of the member list; without internet, check-ins are saved on
// this device with their time and sent when the connection is back.
import { rpc, q, supabase } from './supabase'

export type CachedMember = { id: string; name: string; code: string; phone: string; status: string; paid_until: string | null; due_paise: number }
export type Pending = { key: string; member_id: string; name: string; code: string; at: string }
export type SyncResult = { synced: number; refused: { name: string; at: string; reason: string }[] }

const MEMBERS = 'offline-members'
const QUEUE = 'offline-checkins'

function read<T>(k: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem(k) ?? 'null') ?? fallback } catch { return fallback }
}
function write(k: string, v: unknown) {
  try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* storage full or blocked */ }
}

export function cachedMembers(): { at: string | null; rows: CachedMember[] } {
  return read(MEMBERS, { at: null, rows: [] })
}

export async function refreshMemberCache(): Promise<number> {
  const rows: CachedMember[] = []
  for (let from = 0; ; from += 1000) {
    const page = (await q(supabase.from('member_overview').select('id, name, code, phone, status, paid_until, due_paise')
      .is('deleted_at', null).order('code').range(from, from + 999))) as CachedMember[]
    rows.push(...page)
    if (page.length < 1000) break
  }
  write(MEMBERS, { at: new Date().toISOString(), rows })
  return rows.length
}

export function findOffline(text: string): CachedMember[] {
  const t = text.trim().toLowerCase()
  if (!t) return []
  const digits = t.replace(/\D/g, '')
  return cachedMembers().rows.filter((m) => m.code.toLowerCase() === t || m.id === t
    || m.name.toLowerCase().includes(t) || (digits.length >= 4 && m.phone.includes(digits))).slice(0, 8)
}

export function pending(): Pending[] {
  return read<Pending[]>(QUEUE, [])
}

export function queueCheckIn(m: CachedMember): Pending {
  const p: Pending = { key: crypto.randomUUID(), member_id: m.id, name: m.name, code: m.code, at: new Date().toISOString() }
  write(QUEUE, [...pending(), p])
  return p
}

let syncing = false
export async function syncPending(): Promise<SyncResult | null> {
  if (syncing || pending().length === 0 || !navigator.onLine) return null
  syncing = true
  const result: SyncResult = { synced: 0, refused: [] }
  try {
    for (const p of pending()) {
      try {
        const r = await rpc<{ ok: boolean; reason?: string }>('check_in', { p_member: p.member_id, p_method: 'offline', p_at: p.at })
        if (r.ok) result.synced++
        else result.refused.push({ name: p.name, at: p.at, reason: r.reason ?? 'Refused' })
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e)
        // Network trouble: stop and try again later. Anything else is a real refusal.
        if (/fetch|network/i.test(msg)) break
        result.refused.push({ name: p.name, at: p.at, reason: msg })
      }
      write(QUEUE, pending().filter((x) => x.key !== p.key))
    }
  } finally {
    syncing = false
  }
  return result
}

export function isNetworkError(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e)
  return !navigator.onLine || /failed to fetch|networkerror|load failed|network request failed/i.test(msg)
}
