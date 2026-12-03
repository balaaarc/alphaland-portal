import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Camera, CameraOff } from 'lucide-react'
import { Badge, Button, Card, Empty, Input, PageHeader, Table, Td, cx } from '../components/ui'
import { useAuth } from '../lib/auth'
import { date, dateTime, money } from '../lib/format'
import { q, rpc, supabase } from '../lib/supabase'

type Result = { ok: boolean; already?: boolean; reason?: string; overridden?: boolean; can_override?: boolean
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
      setResult({ ok: false, reason: e instanceof Error ? e.message : String(e) })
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
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <Card>
            <form onSubmit={submit} className="flex gap-2">
              <Input ref={inputRef} autoFocus value={code} onChange={(e) => setCode(e.target.value)} placeholder="ALG-0001, name or phone" aria-label="Member code, name or phone" />
              <Button variant="primary">Check in</Button>
            </form>
            {scanSupported && (
              <div className="mt-3">
                <Button onClick={() => setCamera(!camera)}>{camera ? <><CameraOff size={16} /> Stop camera</> : <><Camera size={16} /> Scan with camera</>}</Button>
                {camera && <video ref={videoRef} className="mt-3 w-full rounded-lg" muted playsInline />}
              </div>
            )}
            {matches.length > 0 && (
              <div className="mt-3 divide-y divide-line rounded-lg border border-line">
                {matches.map((m) => (
                  <button key={m.id} className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-panel2" onClick={() => run({ p_member: m.id, p_method: 'manual' })}>
                    <span><b>{m.name}</b> <span className="text-xs text-mute">{m.code} · {m.phone}</span></span><Badge>{m.status}</Badge>
                  </button>
                ))}
              </div>
            )}
          </Card>

          {result && (
            <div className={cx('rounded-2xl border p-6 text-center', result.ok ? 'border-good/50 bg-good/10' : 'border-bad/50 bg-bad/10')} role="status">
              <div className={cx('text-3xl font-bold', result.ok ? 'text-good' : 'text-bad')}>
                {result.ok ? (result.already ? 'Already in' : 'Welcome!') : 'Not allowed'}
              </div>
              {result.member && (
                <div className="mt-2">
                  <Link to={`/members/${result.member.id}`} className="text-xl font-semibold hover:text-brand">{result.member.name}</Link>
                  <div className="text-sm text-mute">{result.member.code} · {result.member.plan ?? 'no plan'} · till {date(result.member.paid_until)}</div>
                  {result.member.due_paise > 0 && <div className="mt-1 text-warn">Balance due {money(result.member.due_paise)}</div>}
                </div>
              )}
              {result.reason && <div className="mt-2 text-sm">{result.reason}</div>}
              {!result.ok && result.can_override && result.member && (
                <Button className="mt-3" onClick={() => run({ p_member: result.member!.id, p_method: 'manual', p_override: true })}>Let in anyway</Button>
              )}
              {!result.ok && result.member && can('sales.create') && (
                <Link to={`/members/${result.member.id}?sell=1`}><Button variant="primary" className="mt-3 ml-2">Renew now</Button></Link>
              )}
            </div>
          )}
        </div>

        <Card title="Recent check-ins">
          <Table head={['Time', 'Member', '']} empty={recent.data?.length === 0 && <Empty>No check-ins yet today.</Empty>}>
            {(recent.data ?? []).map((a) => (
              <tr key={a.id}>
                <Td className="whitespace-nowrap text-mute">{dateTime(a.checked_in_at).split(', ')[1]}</Td>
                <Td><Link to={`/members/${a.members.id}`} className="font-medium">{a.members.name}</Link> <span className="text-xs text-mute">{a.members.code}</span></Td>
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
