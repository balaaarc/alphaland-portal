import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Badge, Input } from './ui'
import { q, supabase } from '../lib/supabase'

export type Picked = { id: string; name: string; code: string; phone: string; status: string }

/** Type a name, phone or code and pick a member. */
export default function MemberPicker({ value, onChange, placeholder }: { value: Picked | null; onChange: (m: Picked | null) => void; placeholder?: string }) {
  const [text, setText] = useState('')
  const t = text.replace(/[,()%*]/g, ' ').trim()
  const found = useQuery({
    queryKey: ['member-pick', t],
    enabled: t.length >= 2,
    queryFn: async () => (await q(supabase.from('member_overview').select('id, name, code, phone, status')
      .or(`name.ilike.%${t}%,phone.ilike.%${t.replace(/\s/g, '')}%,code.ilike.%${t}%`).order('name').limit(6))) as Picked[],
  })
  if (value) {
    return (
      <div className="flex items-center justify-between rounded-lg border border-line bg-panel2 px-3 py-2">
        <span><b>{value.name}</b> <span className="text-xs text-mute">{value.code} · {value.phone}</span></span>
        <button className="text-sm text-mute hover:text-ink" onClick={() => onChange(null)}>Change</button>
      </div>
    )
  }
  return (
    <div>
      <Input value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder ?? 'Search name, phone or code'} aria-label="Find member" />
      {(found.data ?? []).length > 0 && (
        <div className="mt-1 divide-y divide-line rounded-lg border border-line">
          {found.data!.map((m) => (
            <button key={m.id} type="button" className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-panel2" onClick={() => { onChange(m); setText('') }}>
              <span><b>{m.name}</b> <span className="text-xs text-mute">{m.code} · {m.phone}</span></span><Badge>{m.status}</Badge>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
