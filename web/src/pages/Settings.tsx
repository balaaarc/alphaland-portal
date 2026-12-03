import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Card, ErrorBox, Field, Input, Notice, PageHeader, Select, Table, Tabs, Td, Textarea } from '../components/ui'
import { useAuth } from '../lib/auth'
import { dateTime, money, rupees, toPaise } from '../lib/format'
import { useSettings } from '../lib/settings'
import QRCode from 'qrcode'
import { q, supabase } from '../lib/supabase'

type Tab = 'business' | 'rules' | 'roles' | 'templates' | 'lists' | 'audit'

const LABELS: Record<string, string> = {
  gst_enabled: 'Charge GST', rate_percent: 'GST rate %', inclusive: 'Prices include GST', sac: 'SAC code', round_to_rupee: 'Round totals to the rupee',
  expiring_days: 'Show "expiring" this many days before the end', renewal_start: 'Renewals start', grace_days_for_dues: 'Days of grace before dues block check-in',
  block_checkin_on_dues: 'Block check-in when dues are overdue', average_visit_minutes: 'Average visit length (minutes), for "in the gym now"',
  member: 'Member code format', invoice: 'Invoice number format', receipt: 'Receipt number format',
  renewal_days_before: 'Renewal reminders, days before the end', expired_days_after: 'Expired reminders, days after', dues_every_days: 'Dues reminder every N days (0 = off)',
  birthday: 'Birthday wishes', quiet_start: 'Quiet hours start', quiet_end: 'Quiet hours end',
  expense_approval_above_paise: 'Expenses above this need a partner (₹)', require_mfa: 'Two-step login for owner, partners and managers',
  pt: 'Personal training', lockers: 'Lockers', shop: 'Shop', classes: 'Classes', gst: 'GST', leads: 'Enquiries', equipment: 'Equipment', feedback: 'Feedback',
  credit_note: 'Credit note (refund) number format', trial_days: 'Free trial length (days)',
  winback_days: 'Win-back list: expired within this many days', inactive_days: 'Churn risk: no visit for this many days',
  booking_days_ahead: 'Members can book this many days ahead', cancel_hours_before: 'Members can cancel up to this many hours before', members_can_book: 'Members can book classes themselves',
  allow_negative_stock: 'Allow selling with no stock recorded', default_gst_percent: 'Default GST % on products',
  offline_max_days: 'Accept offline check-ins up to this many days old', self_checkin: 'Members can check themselves in with the gym QR', gym_qr_token: 'Gym QR code secret',
  latitude: 'Gym latitude (for self check-in)', longitude: 'Gym longitude', radius_m: 'Members must be within this many metres',
  enabled: 'Switched on', provider: 'Provider', fee_as_expense: 'Record gateway fees as expenses', link_expiry_days: 'Payment links expire after (days)', members_can_renew: 'Members can renew online',
  phone_number_id: 'WhatsApp phone number ID (from Meta)', business_number: 'WhatsApp Business number',
}
const SECTIONS: { key: string; title: string; hint?: string }[] = [
  { key: 'membership', title: 'Membership rules' },
  { key: 'tax', title: 'Tax', hint: 'Turn GST on only if the gym is GST-registered. Ask your accountant about the rate and SAC code.' },
  { key: 'reminders', title: 'Reminders' },
  { key: 'numbering', title: 'Numbering', hint: '{SEQ:4} is a 4-digit counter; {FY} is the financial year, e.g. 2026-27, and restarts the counter each April.' },
  { key: 'finance', title: 'Finance' },
  { key: 'security', title: 'Security' },
  { key: 'features', title: 'Modules' },
  { key: 'retention', title: 'Retention lists' },
  { key: 'classes', title: 'Classes' },
  { key: 'shop', title: 'Shop' },
  { key: 'checkin', title: 'Check-in', hint: 'For self check-in, print the gym QR code below and put it at the entrance. Add the gym location to stop check-ins from home.' },
  { key: 'online_payments', title: 'Online payments (Razorpay)', hint: 'Switch on after the Razorpay keys are added as Supabase secrets (docs/SETUP.md, step 10). Razorpay keeps about 2% per payment.' },
  { key: 'whatsapp_api', title: 'WhatsApp inbox', hint: 'Needs a WhatsApp Business API number (docs/SETUP.md, step 12). The one-tap WhatsApp links work without it.' },
]

export default function Settings() {
  const { can } = useAuth()
  const [tab, setTab] = useState<Tab>('business')
  return (
    <>
      <PageHeader title="Settings" subtitle="Every change is saved with who made it and when." />
      <Tabs value={tab} onChange={setTab} tabs={[
        { value: 'business', label: 'Business' }, { value: 'rules', label: 'Rules' },
        ...(can('roles.write') ? [{ value: 'roles' as Tab, label: 'Roles' }] : []),
        { value: 'templates', label: 'Message templates' }, { value: 'lists', label: 'Lists' },
        ...(can('audit.read') ? [{ value: 'audit' as Tab, label: 'Audit log' }] : []),
      ]} />
      {tab === 'business' && <Business />}
      {tab === 'rules' && <div className="grid gap-4 lg:grid-cols-2">{SECTIONS.map((s) => <JsonSection key={s.key} sKey={s.key} title={s.title} hint={s.hint} />)}<GymQr /></div>}
      {tab === 'roles' && <Roles />}
      {tab === 'templates' && <Templates />}
      {tab === 'lists' && <Lists />}
      {tab === 'audit' && <Audit />}
    </>
  )
}

// The QR code members scan at the entrance to check themselves in.
function GymQr() {
  const s = useSettings()
  const token = String(s.data?.checkin?.gym_qr_token ?? '')
  const url = `${window.location.origin}/me?checkin=${token}`
  const [src, setSrc] = useState('')
  useEffect(() => { if (token) QRCode.toDataURL(url, { margin: 1, width: 600 }).then(setSrc) }, [token, url])
  if (!token) return null
  return (
    <Card title="Gym check-in QR">
      <div className="flex flex-wrap items-center gap-4">
        {src && <img src={src} alt="Gym check-in QR code" className="h-40 w-40 rounded bg-white p-1" />}
        <div className="space-y-2 text-sm text-mute">
          <p>Members scan this with their phone camera, sign in once, and are checked in. It works only when self check-in is switched on above.</p>
          <p>If a printed copy is misused, change the secret above and print the new code.</p>
          {src && <a href={src} download="gym-checkin-qr.png"><Button size="sm">Download to print</Button></a>}
        </div>
      </div>
    </Card>
  )
}

function useSave(key: string) {
  const qc = useQueryClient()
  return async (value: unknown) => {
    await q(supabase.from('settings').update({ value }).eq('key', key))
    qc.invalidateQueries({ queryKey: ['settings'] })
  }
}

function Business() {
  const s = useSettings()
  const save = useSave('business')
  const [b, setB] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState<unknown>(null)
  useEffect(() => { if (s.data?.business) setB(s.data.business as Record<string, string>) }, [s.data])
  const fields: [string, string][] = [['name', 'Gym name'], ['address', 'Address'], ['phone', 'Phone'], ['email', 'Email'], ['whatsapp_number', 'Gym WhatsApp number'],
    ['upi_id', 'UPI ID (shown on invoices and reminders)'], ['gstin', 'GSTIN'], ['working_hours', 'Working hours'], ['logo_url', 'Logo URL'], ['invoice_footer', 'Invoice footer']]
  return (
    <Card>
      <div className="grid gap-3 sm:grid-cols-2">
        {fields.map(([k, l]) => <Field key={k} label={l} className={k === 'address' || k === 'invoice_footer' ? 'sm:col-span-2' : ''}><Input value={b[k] ?? ''} onChange={(e) => setB({ ...b, [k]: e.target.value })} /></Field>)}
      </div>
      <ErrorBox error={msg instanceof Error ? msg : null} />
      {msg === 'ok' && <Notice tone="good">Saved.</Notice>}
      <Button variant="primary" className="mt-3" onClick={async () => { try { await save(b); setMsg('ok') } catch (e) { setMsg(e) } }}>Save</Button>
    </Card>
  )
}

function JsonSection({ sKey: k, title, hint }: { sKey: string; title: string; hint?: string }) {
  const s = useSettings()
  const save = useSave(k)
  const [v, setV] = useState<Record<string, unknown>>({})
  const [msg, setMsg] = useState<unknown>(null)
  useEffect(() => { if (s.data?.[k]) setV(s.data[k]) }, [s.data, k])
  const isMoney = (f: string) => f.endsWith('_paise')
  return (
    <Card title={title}>
      {hint && <p className="mb-3 text-xs text-mute">{hint}</p>}
      <div className="space-y-3">
        {Object.entries(v).map(([f, val]) => {
          const label = LABELS[f] ?? f.replace(/_/g, ' ')
          if (typeof val === 'boolean') return <label key={f} className="flex gap-2 text-sm"><input type="checkbox" checked={val} onChange={(e) => setV({ ...v, [f]: e.target.checked })} /> {label}</label>
          if (f === 'renewal_start') return <Field key={f} label={label}><Select value={String(val)} onChange={(e) => setV({ ...v, [f]: e.target.value })}><option value="after_expiry">The day after the current plan ends</option><option value="today">On the day of payment</option></Select></Field>
          if (Array.isArray(val)) return <Field key={f} label={label} hint="Comma separated"><Input value={val.join(', ')} onChange={(e) => setV({ ...v, [f]: e.target.value.split(',').map((x) => Number(x.trim())).filter((x) => !Number.isNaN(x) && x > 0) })} /></Field>
          if (typeof val === 'number') return <Field key={f} label={label}><Input inputMode="decimal" value={isMoney(f) ? rupees(val) : String(val)} onChange={(e) => setV({ ...v, [f]: isMoney(f) ? toPaise(e.target.value) ?? 0 : Number(e.target.value) || 0 })} /></Field>
          return <Field key={f} label={label}><Input value={String(val ?? '')} onChange={(e) => setV({ ...v, [f]: e.target.value })} /></Field>
        })}
      </div>
      <ErrorBox error={msg instanceof Error ? msg : null} />
      {msg === 'ok' && <div className="mt-2"><Notice tone="good">Saved.</Notice></div>}
      <Button variant="primary" className="mt-3" onClick={async () => {
        // An emptied box means "not set", not an empty text.
        try { await save(Object.fromEntries(Object.entries(v).map(([f, x]) => [f, x === '' ? null : x]))); setMsg('ok') } catch (e) { setMsg(e) }
      }}>Save</Button>
    </Card>
  )
}

function Roles() {
  const qc = useQueryClient()
  const roles = useQuery({ queryKey: ['roles-full'], queryFn: async () => (await q(supabase.from('roles').select('*').order('key'))) as { key: string; name: string; discount_max_percent: number; discount_max_paise: number }[] })
  const perms = useQuery({ queryKey: ['permissions'], queryFn: async () => (await q(supabase.from('permissions').select('*').order('key'))) as { key: string; description: string; requires_mfa: boolean }[] })
  const rp = useQuery({ queryKey: ['role-permissions'], queryFn: async () => (await q(supabase.from('role_permissions').select('*'))) as { role: string; permission: string }[] })
  const [error, setError] = useState<unknown>(null)
  const has = (r: string, p: string) => r === 'owner' || !!rp.data?.some((x) => x.role === r && x.permission === p)
  async function toggle(r: string, p: string) {
    try {
      if (has(r, p)) await q(supabase.from('role_permissions').delete().eq('role', r).eq('permission', p))
      else await q(supabase.from('role_permissions').insert({ role: r, permission: p }))
      qc.invalidateQueries({ queryKey: ['role-permissions'] })
    } catch (e) { setError(e) }
  }
  async function limit(r: string, field: string, value: number) {
    try { await q(supabase.from('roles').update({ [field]: value }).eq('key', r)); qc.invalidateQueries({ queryKey: ['roles-full'] }) } catch (e) { setError(e) }
  }
  const list = roles.data ?? []
  return (
    <Card>
      <ErrorBox error={error} />
      <Notice>The owner always has every permission. 🔒 marks permissions that also need two-step login.</Notice>
      <Table head={['Permission', ...list.map((r) => r.name)]}>
        <tr><Td className="text-mute">Counter discount limit %</Td>{list.map((r) => <Td key={r.key}><Input className="w-20" inputMode="decimal" defaultValue={r.discount_max_percent} disabled={r.key === 'owner'} onBlur={(e) => limit(r.key, 'discount_max_percent', Number(e.target.value) || 0)} /></Td>)}</tr>
        <tr><Td className="text-mute">…or up to ₹</Td>{list.map((r) => <Td key={r.key}><Input className="w-24" inputMode="decimal" defaultValue={rupees(r.discount_max_paise)} disabled={r.key === 'owner'} onBlur={(e) => limit(r.key, 'discount_max_paise', toPaise(e.target.value) ?? 0)} /></Td>)}</tr>
        {(perms.data ?? []).map((p) => (
          <tr key={p.key}>
            <Td>{p.description} {p.requires_mfa && '🔒'}<div className="text-xs text-mute">{p.key}</div></Td>
            {list.map((r) => <Td key={r.key}><input type="checkbox" aria-label={`${r.name}: ${p.description}`} checked={has(r.key, p.key)} disabled={r.key === 'owner'} onChange={() => toggle(r.key, p.key)} /></Td>)}
          </tr>
        ))}
      </Table>
      <p className="mt-2 text-xs text-mute">Discount limits now: {list.filter((r) => r.key !== 'owner').map((r) => `${r.name} ${r.discount_max_percent}% or ${money(r.discount_max_paise)}`).join(' · ')}</p>
    </Card>
  )
}

function Templates() {
  const qc = useQueryClient()
  const t = useQuery({ queryKey: ['templates-all'], queryFn: async () => (await q(supabase.from('message_templates').select('*').order('event').order('channel'))) as { id: string; event: string; channel: string; language: string; subject: string | null; body: string; active: boolean }[] })
  const [error, setError] = useState<unknown>(null)
  return (
    <div className="space-y-3">
      <Notice>Placeholders: {'{{member_name}} {{member_code}} {{plan}} {{expiry_date}} {{days_left}} {{due_amount}} {{gym_name}} {{upi_id}} {{invoice_number}} {{amount}}'}</Notice>
      <ErrorBox error={error} />
      {(t.data ?? []).map((x) => (
        <Card key={x.id} title={<span className="capitalize">{x.event.replace('_', ' ')} · {x.channel}</span>}>
          {x.channel !== 'whatsapp' && <Field label="Subject / title"><Input defaultValue={x.subject ?? ''} onBlur={async (e) => { try { await q(supabase.from('message_templates').update({ subject: e.target.value }).eq('id', x.id)) } catch (er) { setError(er) } }} /></Field>}
          <Field label="Message" className="mt-2"><Textarea rows={3} defaultValue={x.body} onBlur={async (e) => { try { await q(supabase.from('message_templates').update({ body: e.target.value }).eq('id', x.id)); qc.invalidateQueries({ queryKey: ['templates'] }) } catch (er) { setError(er) } }} /></Field>
        </Card>
      ))}
    </div>
  )
}

function Lists() {
  const qc = useQueryClient()
  const rows = useQuery({ queryKey: ['lookups-all'], queryFn: async () => (await q(supabase.from('lookups').select('*').order('list').order('sort'))) as { list: string; value: string; label: string; sort: number; active: boolean }[] })
  const [adding, setAdding] = useState<Record<string, string>>({})
  const [error, setError] = useState<unknown>(null)
  const lists = [...new Set((rows.data ?? []).map((r) => r.list))]
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <ErrorBox error={error} />
      {lists.map((l) => (
        <Card key={l} title={<span className="capitalize">{l.replace(/_/g, ' ')}</span>}>
          {(rows.data ?? []).filter((r) => r.list === l).map((r) => (
            <label key={r.value} className="flex items-center justify-between border-b border-line py-1.5 text-sm">
              <span className={r.active ? '' : 'text-mute line-through'}>{r.label}</span>
              <input type="checkbox" checked={r.active} aria-label={`${r.label} active`} onChange={async (e) => { await q(supabase.from('lookups').update({ active: e.target.checked }).eq('list', l).eq('value', r.value)); qc.invalidateQueries() }} />
            </label>
          ))}
          <div className="mt-2 flex gap-2">
            <Input placeholder="Add…" value={adding[l] ?? ''} onChange={(e) => setAdding({ ...adding, [l]: e.target.value })} />
            <Button onClick={async () => {
              const label = (adding[l] ?? '').trim(); if (!label) return
              try { await q(supabase.from('lookups').insert({ list: l, value: label.toLowerCase().replace(/[^a-z0-9]+/g, '_'), label, sort: 50 })); setAdding({ ...adding, [l]: '' }); qc.invalidateQueries() } catch (e) { setError(e) }
            }}>Add</Button>
          </div>
        </Card>
      ))}
    </div>
  )
}

function Audit() {
  const [table, setTable] = useState('')
  const log = useQuery({
    queryKey: ['audit', table],
    queryFn: async () => {
      let qy = supabase.from('audit_log').select('id, at, actor, table_name, op, row_id, old_row, new_row').order('at', { ascending: false }).limit(100)
      if (table) qy = qy.eq('table_name', table)
      return (await q(qy)) as { id: number; at: string; actor: string | null; table_name: string; op: string; row_id: string; old_row: Record<string, unknown> | null; new_row: Record<string, unknown> | null }[]
    },
  })
  const staff = useQuery({ queryKey: ['staff-names'], queryFn: async () => (await q(supabase.from('staff').select('user_id, name'))) as { user_id: string | null; name: string }[] })
  const who = (id: string | null) => (id ? staff.data?.find((s) => s.user_id === id)?.name ?? 'Unknown user' : 'System')
  const diff = (o: Record<string, unknown> | null, n: Record<string, unknown> | null) => {
    if (!o || !n) return ''
    return Object.keys(n).filter((k) => k !== 'updated_at' && JSON.stringify(o[k]) !== JSON.stringify(n[k])).map((k) => `${k}: ${JSON.stringify(o[k])} → ${JSON.stringify(n[k])}`).join('; ')
  }
  return (
    <Card actions={<Select className="w-auto" value={table} onChange={(e) => setTable(e.target.value)} aria-label="Table">
      <option value="">All</option>{['members', 'subscriptions', 'invoices', 'payments', 'expenses', 'plans', 'plan_prices', 'discount_rules', 'settings', 'staff', 'role_permissions', 'stakeholder_shares', 'settlements', 'payslips'].map((t) => <option key={t}>{t}</option>)}
    </Select>}>
      <Table head={['When', 'Who', 'What', 'Change']}>
        {(log.data ?? []).map((a) => (
          <tr key={a.id}>
            <Td className="whitespace-nowrap">{dateTime(a.at)}</Td><Td>{who(a.actor)}</Td>
            <Td><span className="capitalize">{a.op.toLowerCase()}</span> {a.table_name}</Td>
            <Td className="max-w-md truncate text-xs text-mute" >{a.op === 'UPDATE' ? diff(a.old_row, a.new_row) : String((a.new_row ?? a.old_row)?.name ?? (a.new_row ?? a.old_row)?.number ?? a.row_id)}</Td>
          </tr>
        ))}
      </Table>
    </Card>
  )
}
