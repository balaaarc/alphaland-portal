import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Button, ErrorBox, Field, Input, Select, Textarea } from './ui'
import { useLookup } from '../lib/settings'
import { q, supabase } from '../lib/supabase'

export type MemberRow = {
  id?: string; name: string; phone: string; email: string | null; gender: string | null; dob: string | null
  address: string | null; emergency_name: string | null; emergency_phone: string | null; category: string
  source: string | null; blood_group: string | null; medical_notes: string | null; id_proof_type: string | null
  id_proof_number: string | null; whatsapp_opt_in: boolean; marketing_opt_in: boolean; notes: string | null
  privacy_accepted_at?: string | null; waiver_signed_at?: string | null
}

const blank: MemberRow = {
  name: '', phone: '', email: null, gender: null, dob: null, address: null, emergency_name: null, emergency_phone: null,
  category: 'general', source: 'walk_in', blood_group: null, medical_notes: null, id_proof_type: null, id_proof_number: null,
  whatsapp_opt_in: true, marketing_opt_in: false, notes: null,
}

export default function MemberForm({ initial, onSaved }: { initial?: Partial<MemberRow>; onSaved: (id: string) => void }) {
  const [m, setM] = useState<MemberRow>({ ...blank, ...initial })
  const [consent, setConsent] = useState(Boolean(initial?.privacy_accepted_at))
  const [waiver, setWaiver] = useState(Boolean(initial?.waiver_signed_at))
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const cats = useLookup('member_category')
  const sources = useLookup('lead_source')
  const qc = useQueryClient()
  const set = (k: keyof MemberRow) => (e: { target: { value: string } }) => setM({ ...m, [k]: e.target.value === '' ? null : e.target.value })

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setError(null)
    try {
      const phone = m.phone.replace(/[\s-]/g, '')
      const row = {
        ...m, phone, name: m.name.trim(), email: m.email?.trim() || null,
        privacy_accepted_at: consent ? (initial?.privacy_accepted_at ?? new Date().toISOString()) : null,
        waiver_signed_at: waiver ? (initial?.waiver_signed_at ?? new Date().toISOString()) : null,
      }
      delete (row as { id?: string }).id
      let id = m.id
      if (id) await q(supabase.from('members').update(row).eq('id', id))
      else id = (await q(supabase.from('members').insert(row).select('id').single())).id as string
      qc.invalidateQueries({ queryKey: ['members'] })
      qc.invalidateQueries({ queryKey: ['member', id] })
      onSaved(id!)
    } catch (err) { setError(err) } finally { setBusy(false) }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Full name *"><Input required value={m.name} onChange={set('name')} autoFocus /></Field>
        <Field label="Phone (WhatsApp) *"><Input required inputMode="tel" value={m.phone} onChange={set('phone')} placeholder="98765 43210" /></Field>
        <Field label="Email" hint="Receipts and reminders go here for free."><Input type="email" value={m.email ?? ''} onChange={set('email')} /></Field>
        <Field label="Gender">
          <Select value={m.gender ?? ''} onChange={set('gender')}>
            <option value="">—</option><option value="male">Male</option><option value="female">Female</option><option value="other">Other</option>
          </Select>
        </Field>
        <Field label="Date of birth"><Input type="date" value={m.dob ?? ''} onChange={set('dob')} /></Field>
        <Field label="Category" hint="Drives automatic discounts such as student or senior.">
          <Select value={m.category} onChange={set('category')}>
            {(cats.data ?? []).map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </Select>
        </Field>
        <Field label="How did they find us?">
          <Select value={m.source ?? ''} onChange={set('source')}>
            <option value="">—</option>
            {(sources.data ?? []).map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </Select>
        </Field>
        <Field label="Blood group"><Input value={m.blood_group ?? ''} onChange={set('blood_group')} /></Field>
        <Field label="Address" className="sm:col-span-2"><Input value={m.address ?? ''} onChange={set('address')} /></Field>
        <Field label="Emergency contact name"><Input value={m.emergency_name ?? ''} onChange={set('emergency_name')} /></Field>
        <Field label="Emergency contact phone"><Input inputMode="tel" value={m.emergency_phone ?? ''} onChange={set('emergency_phone')} /></Field>
        <Field label="ID proof type"><Input value={m.id_proof_type ?? ''} onChange={set('id_proof_type')} placeholder="Aadhaar, licence…" /></Field>
        <Field label="ID proof number" hint="Last 4 digits are enough."><Input value={m.id_proof_number ?? ''} onChange={set('id_proof_number')} /></Field>
        <Field label="Medical notes" className="sm:col-span-2"><Textarea rows={2} value={m.medical_notes ?? ''} onChange={set('medical_notes')} placeholder="Injuries, conditions, medication" /></Field>
        <Field label="Notes" className="sm:col-span-2"><Textarea rows={2} value={m.notes ?? ''} onChange={set('notes')} /></Field>
      </div>
      <div className="space-y-2 text-sm">
        <label className="flex gap-2"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> Member agreed to the privacy notice (DPDP Act consent)</label>
        <label className="flex gap-2"><input type="checkbox" checked={waiver} onChange={(e) => setWaiver(e.target.checked)} /> Health declaration and liability waiver signed</label>
        <label className="flex gap-2"><input type="checkbox" checked={m.whatsapp_opt_in} onChange={(e) => setM({ ...m, whatsapp_opt_in: e.target.checked })} /> OK to send reminders and receipts on WhatsApp</label>
        <label className="flex gap-2"><input type="checkbox" checked={m.marketing_opt_in} onChange={(e) => setM({ ...m, marketing_opt_in: e.target.checked })} /> OK to send offers</label>
      </div>
      <ErrorBox error={error} />
      <Button variant="primary" className="w-full" disabled={busy}>{busy ? 'Saving…' : m.id ? 'Save changes' : 'Add member'}</Button>
    </form>
  )
}
