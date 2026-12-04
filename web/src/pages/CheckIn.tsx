import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Camera, CameraOff, CheckCircle2, ScanLine, WifiOff, XCircle } from 'lucide-react'
import { Avatar, Badge, Button, Card, Empty, Input, PageHeader, Table, Td, cx } from '../components/ui'
import { useAuth } from '../lib/auth'
import { date, dateTime, money } from '../lib/format'
import { cachedMembers, findOffline, isNetworkError, pending, queueCheckIn, refreshMemberCache, syncPending, type CachedMember, type SyncResult } from '../lib/offline'
import { q, rpc, supabase } from '../lib/supabase'

type Result = { ok: boolean; offline?: boolean; already?: boolean; reason?: string; overridden?: boolean; can_override?: boolean
  member?: { id: string; name: string; code: string; status: string; plan: string | null; paid_until: string | null; due_paise: number } }

declare global {
  interface Window { BarcodeDetector?: new (o: { formats: string[] }) => { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> } }
}

export default function CheckIn() {
  const { can } = useAuth()
  const qc = useQueryClient()
  const [code, setCode] = useState('')
  const [result, setResult] = useState<Result | null>(null)
  const [matches, setMatches] = useState<{ id: string; name: string; code: string; phone: string; status: string }[]>([])
  const [camera, setCamera] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const busy = useRef(false)
  const [online, setOnline] = useState(navigator.onLine)
  const [waiting, setWaiting] = useState(pending().length)
  const [sync, setSync] = useState<SyncResult | null>(null)

  // Keep a copy of the member list for offline use, and send saved check-ins when back online.
  useEffect(() => {
    const doSync = async () => {
      const r = await syncPending()
      if (r) { setSync(r); qc.invalidateQueries({ queryKey: ['checkins-today'] }) }
      setWaiting(pending().length)
    }
    const up = () => { setOnline(true); doSync() }
    const down = () => setOnline(false)
    window.addEventListener('online', up); window.addEventListener('offline', down)
    const age = cachedMembers().at
    if (navigator.onLine && (!age || Date.now() - new Date(age).getTime() > 15 * 60_000)) refreshMemberCache().catch(() => undefined)
    doSync()
    const t = setInterval(() => { if (navigator.onLine) { doSync(); refreshMemberCache().catch(() => undefined) } }, 15 * 60_000)
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); clearInterval(t) }
  }, [qc])

  function offlineCheckIn(m: CachedMember | undefined) {
    if (!m) { setResult({ ok: false, offline: true, reason: 'No internet, and this member is not in the saved list.' }); beep(false); return }
    queueCheckIn(m)
    setWaiting(pending().length)
    const fine = ['active', 'expiring'].includes(m.status) && (!m.paid_until || m.paid_until >= new Date().toISOString().slice(0, 10))
    setResult({ ok: true, offline: true, member: { ...m, plan: null },
      reason: fine ? 'Saved on this device; it will sync when the internet is back.'
        : `Saved, but their last known status was "${m.status}". Check before letting them in.` })
    setMatches([]); setCode('')
    beep(fine)
  }

  const recent = useQuery({
    queryKey: ['checkins-today'],
    refetchInterval: 30_000,
    queryFn: async () => (await q(supabase.from('attendance').select('id, checked_in_at, method, overridden, members(id, name, code)')
      .gte('checked_in_at', new Date(Date.now() - 12 * 3600_000).toISOString()).order('checked_in_at', { ascending: false }).limit(30))) as unknown as
      { id: string; checked_in_at: string; method: string; overridden: boolean; members: { id: string; name: string; code: string } }[],
  })

  async function run(args: { p_code?: string; p_member?: string; p_method: string; p_override?: boolean }) {
    if (busy.current) return
    busy.current = true
    try {
      const r = await rpc<Result>('check_in', args)
      setResult(r); setMatches([]); setCode('')
      if (r.ok) { qc.invalidateQueries({ queryKey: ['checkins-today'] }); beep(true) } else beep(false)
    } catch (e) {
      if (isNetworkError(e)) {
        setOnline(false)
        const rows = cachedMembers().rows
        offlineCheckIn(args.p_member ? rows.find((m) => m.id === args.p_member) : findOffline(args.p_code ?? '')[0])
      } else {
        setResult({ ok: false, reason: e instanceof Error ? e.message : String(e) })
      }
    } finally {
      busy.current = false
      inputRef.current?.focus()
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const t = code.trim()
    if (!t) return
    // A member code checks in at once; anything else searches by name or phone.
    if (/^[A-Za-z]+-?\d+$/.test(t)) return run({ p_code: t, p_method: 'manual' })
    if (!navigator.onLine) {
      const found = findOffline(t)
      if (found.length === 1) return offlineCheckIn(found[0])
      setMatches(found); setResult(null); return
    }
    const clean = t.replace(/[,()%*]/g, ' ')
    const rows = await q(supabase.from('member_overview').select('id, name, code, phone, status')
      .or(`name.ilike.%${clean}%,phone.ilike.%${clean.replace(/\s/g, '')}%`).limit(8))
    if (rows.length === 1) return run({ p_member: rows[0].id, p_method: 'manual' })
    setMatches(rows); setResult(null)
  }

  // Camera QR scanning where the browser supports BarcodeDetector (Chrome on Android, Edge, recent Safari)
  useEffect(() => {
    if (!camera) return
    let stream: MediaStream | null = null
    let stop = false
    ;(async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
        if (!videoRef.current) return
        videoRef.current.srcObject = stream
        await videoRef.current.play()
        const det = new window.BarcodeDetector!({ formats: ['qr_code'] })
        let last = ''
        while (!stop) {
          const codes = await det.detect(videoRef.current).catch(() => [])
          const v = codes[0]?.rawValue
          if (v && v !== last) { last = v; await run({ p_code: v, p_method: 'qr' }); setTimeout(() => { last = '' }, 4000) }
          await new Promise((r) => setTimeout(r, 300))
        }
      } catch {
        setCamera(false)
        setResult({ ok: false, reason: 'Could not open the camera. Allow camera access, or type the member code.' })
      }
    })()
    return () => { stop = true; stream?.getTracks().forEach((t) => t.stop()) }
  }, [camera]) // eslint-disable-line react-hooks/exhaustive-deps

  const scanSupported = typeof window !== 'undefined' && 'BarcodeDetector' in window

  return (
    <>
      <PageHeader title="Check-in" subtitle="Scan the member's QR card, or type their code, name or phone." />
      {(!online || waiting > 0) && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-warn/40 bg-warn/10 px-3.5 py-2.5 text-sm text-warn backdrop-blur-md" role="status">
          <WifiOff size={16} />
          {!online ? 'No internet. Check-ins are saved on this device' : 'Sending saved check-ins'}
          {waiting > 0 && ` (${waiting} waiting)`}.
          {!online && cachedMembers().at && <span className="text-mute">Member list saved {dateTime(cachedMembers().at)}.</span>}
        </div>
      )}
      {sync && (sync.synced > 0 || sync.refused.length > 0) && (
        <Card className="mb-4" title="Offline check-ins sent" actions={<Button size="sm" variant="ghost" onClick={() => setSync(null)}>Dismiss</Button>}>
          <p className="text-sm">{sync.synced} saved. {sync.refused.length > 0 && `${sync.refused.length} were refused by the rules:`}</p>
          {sync.refused.map((r, i) => <div key={i} className="text-sm text-warn">{r.name} at {dateTime(r.at)}: {r.reason}</div>)}
        </Card>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <Card>
            <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <ScanLine size={20} className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-brand" />
                <Input ref={inputRef} autoFocus value={code} onChange={(e) => setCode(e.target.value)} placeholder="ALG-0001, name or phone" aria-label="Member code, name or phone" className="h-14! pl-12 text-lg" />
              </div>
              <Button variant="primary" className="h-14! px-6 text-base">Check in</Button>
            </form>
            {scanSupported && (
              <div className="mt-3">
                <Button onClick={() => setCamera(!camera)}>{camera ? <><CameraOff size={16} /> Stop camera</> : <><Camera size={16} /> Scan with camera</>}</Button>
                {camera && <video ref={videoRef} className="mt-3 w-full rounded-lg" muted playsInline />}
              </div>
            )}
            {matches.length > 0 && (
              <div className="mt-3 divide-y divide-line overflow-hidden rounded-xl border border-line bg-panel2">
                {matches.map((m) => (
                  <button key={m.id} className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-panel2"
                    onClick={() => navigator.onLine ? run({ p_member: m.id, p_method: 'manual' }) : offlineCheckIn(cachedMembers().rows.find((c) => c.id === m.id))}>
                    <span><b>{m.name}</b> <span className="text-xs text-mute">{m.code} · {m.phone}</span></span><Badge>{m.status}</Badge>
                  </button>
                ))}
              </div>
            )}
          </Card>

          {result && (
            <div className={cx('glass animate-rise relative overflow-hidden rounded-3xl p-6 text-center sm:p-8', result.ok ? 'border-good/40!' : 'border-bad/40!')} role="status">
              <div aria-hidden className={cx('pointer-events-none absolute -top-16 left-1/2 h-48 w-72 -translate-x-1/2 rounded-full blur-3xl', result.ok ? 'bg-good/25' : 'bg-bad/25')} />
              <div className={cx('relative mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full border', result.ok ? 'border-good/40 bg-good/15 text-good' : 'border-bad/40 bg-bad/15 text-bad')}>
                {result.ok ? <CheckCircle2 size={34} /> : <XCircle size={34} />}
              </div>
              <div className={cx('relative font-display text-5xl font-extrabold uppercase italic', result.ok ? 'text-good' : 'text-bad')}>
                {result.ok ? (result.already ? 'Already in' : result.offline ? 'Saved offline' : 'Welcome!') : 'Not allowed'}
              </div>
              {result.member && (
                <div className="relative mt-3">
                  <Link to={`/members/${result.member.id}`} className="text-xl font-semibold hover:text-brand">{result.member.name}</Link>
                  <div className="text-sm text-mute">{result.member.code} · {result.member.plan ?? (result.offline ? result.member.status : 'no plan')} · till {date(result.member.paid_until)}</div>
                  {result.member.due_paise > 0 && <div className="mt-2 inline-block rounded-xl border border-warn/30 bg-warn/10 px-3 py-1 text-sm font-semibold text-warn">Balance due {money(result.member.due_paise)}</div>}
                </div>
              )}
              {result.reason && <div className="relative mt-2 text-sm">{result.reason}</div>}
              <div className="relative">
                {!result.ok && result.can_override && result.member && (
                  <Button className="mt-4" onClick={() => run({ p_member: result.member!.id, p_method: 'manual', p_override: true })}>Let in anyway</Button>
                )}
                {!result.ok && result.member && can('sales.create') && (
                  <Link to={`/members/${result.member.id}?sell=1`}><Button variant="primary" className="mt-4 ml-2">Renew now</Button></Link>
                )}
              </div>
            </div>
          )}
        </div>

        <Card title="Recent check-ins">
          <Table head={['Time', 'Member', '']} empty={recent.data?.length === 0 && <Empty>No check-ins yet today.</Empty>}>
            {(recent.data ?? []).map((a) => (
              <tr key={a.id}>
                <Td className="whitespace-nowrap text-mute">{dateTime(a.checked_in_at).split(', ')[1]}</Td>
                <Td><Link to={`/members/${a.members.id}`} className="flex items-center gap-2.5"><Avatar name={a.members.name} size="sm" /><span><span className="block font-medium">{a.members.name}</span><span className="text-xs text-mute">{a.members.code}</span></span></Link></Td>
                <Td>{a.overridden && <Badge tone="pending">override</Badge>} <span className="text-xs uppercase text-mute">{a.method}</span></Td>
              </tr>
            ))}
          </Table>
        </Card>
      </div>
    </>
  )
}

function beep(ok: boolean) {
  try {
    const ctx = new AudioContext()
    const o = ctx.createOscillator()
    o.frequency.value = ok ? 880 : 220
    o.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + (ok ? 0.12 : 0.35))
  } catch { /* no audio */ }
}
