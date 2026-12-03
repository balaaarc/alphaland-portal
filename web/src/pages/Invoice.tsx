import { useQuery } from '@tanstack/react-query'
import { useParams } from 'react-router-dom'
import { Button, ErrorBox, Loading } from '../components/ui'
import { date, money } from '../lib/format'
import { useSettings } from '../lib/settings'
import { q, supabase } from '../lib/supabase'

type Inv = {
  id: string; number: string; issued_on: string; subtotal_paise: number; discount_paise: number; taxable_paise: number; tax_paise: number
  round_off_paise: number; total_paise: number; paid_paise: number; status: string; tax_snapshot: { gst_enabled?: boolean; rate_percent?: number; inclusive?: boolean; gstin?: string; sac?: string }
  members: { name: string; code: string; phone: string; address: string | null }
  invoice_lines: { id: string; description: string; unit_paise: number; discount_paise: number; amount_paise: number }[]
  payments: { id: string; receipt_number: string; paid_on: string; amount_paise: number; mode: string; reference: string | null }[]
  applied_discounts: { name: string; amount_paise: number }[]
}

/** Printable invoice; "Save as PDF" in the browser's print dialog makes the PDF for free. */
export default function Invoice() {
  const { id = '' } = useParams()
  const settings = useSettings()
  const inv = useQuery({
    queryKey: ['invoice', id],
    queryFn: async () => (await q(supabase.from('invoices').select('*, members(name, code, phone, address), invoice_lines(*), payments(*), applied_discounts(name, amount_paise)').eq('id', id).single())) as unknown as Inv,
  })
  if (inv.error) return <div className="p-6"><ErrorBox error={inv.error} /></div>
  if (!inv.data || !settings.data) return <Loading />
  const i = inv.data
  const b = settings.data.business as Record<string, string>
  const gst = i.tax_snapshot?.gst_enabled
  const half = Math.round(i.tax_paise / 2)

  return (
    <div className="mx-auto max-w-3xl bg-white p-8 text-black print:p-0">
      <div className="no-print mb-6 flex gap-2"><Button variant="primary" onClick={() => window.print()}>Print or save as PDF</Button></div>
      <div className="flex items-start justify-between gap-4 border-b-4 border-[#ffc400] pb-4">
        <div className="flex items-center gap-3">
          <img src={b.logo_url || '/logo-mark.png'} alt="" className="h-14 w-14 rounded bg-black p-1" />
          <div>
            <div className="text-xl font-bold">{b.name}</div>
            <div className="max-w-xs text-xs text-gray-600">{b.address}</div>
            <div className="text-xs text-gray-600">{[b.phone, b.email].filter(Boolean).join(' · ')}</div>
            {gst && i.tax_snapshot.gstin && <div className="text-xs">GSTIN: {i.tax_snapshot.gstin}</div>}
          </div>
        </div>
        <div className="text-right">
          <div className="text-lg font-bold">{gst ? 'TAX INVOICE' : 'INVOICE'}</div>
          <div className="text-sm">{i.number}</div>
          <div className="text-sm">Date: {date(i.issued_on)}</div>
          {i.status === 'cancelled' && <div className="mt-1 font-bold text-red-600">CANCELLED</div>}
        </div>
      </div>
      <div className="my-4 text-sm">
        <div className="text-gray-600">Billed to</div>
        <div className="font-semibold">{i.members.name} ({i.members.code})</div>
        <div>{i.members.phone}</div>
        {i.members.address && <div>{i.members.address}</div>}
      </div>
      <table className="w-full text-sm">
        <thead><tr className="border-b border-gray-300 text-left"><th className="py-2">Description{gst && i.tax_snapshot.sac ? ` (SAC ${i.tax_snapshot.sac})` : ''}</th><th className="py-2 text-right">Price</th><th className="py-2 text-right">Discount</th><th className="py-2 text-right">Amount</th></tr></thead>
        <tbody>
          {i.invoice_lines.map((l) => (
            <tr key={l.id} className="border-b border-gray-200"><td className="py-2">{l.description}</td><td className="py-2 text-right">{money(l.unit_paise)}</td><td className="py-2 text-right">{l.discount_paise ? `−${money(l.discount_paise)}` : '—'}</td><td className="py-2 text-right">{money(l.amount_paise)}</td></tr>
          ))}
        </tbody>
      </table>
      <div className="mt-4 ml-auto w-72 space-y-1 text-sm">
        <Row k="Subtotal" v={money(i.subtotal_paise)} />
        {i.applied_discounts.map((d, n) => <Row key={n} k={d.name} v={`−${money(d.amount_paise)}`} />)}
        {gst && <>
          <Row k="Taxable value" v={money(i.taxable_paise)} />
          <Row k={`CGST ${(i.tax_snapshot.rate_percent ?? 18) / 2}%`} v={money(half)} />
          <Row k={`SGST ${(i.tax_snapshot.rate_percent ?? 18) / 2}%`} v={money(i.tax_paise - half)} />
        </>}
        {i.round_off_paise !== 0 && <Row k="Round off" v={money(i.round_off_paise)} />}
        <div className="flex justify-between border-t border-gray-400 pt-1 text-base font-bold"><span>Total</span><span>{money(i.total_paise)}</span></div>
        <Row k="Paid" v={money(i.paid_paise)} />
        <div className="flex justify-between font-semibold"><span>Balance due</span><span>{money(i.total_paise - i.paid_paise)}</span></div>
      </div>
      {i.payments.length > 0 && (
        <div className="mt-6 text-xs text-gray-700">
          <div className="font-semibold">Payments received</div>
          {i.payments.map((p) => <div key={p.id}>{p.receipt_number} · {date(p.paid_on)} · {p.mode.toUpperCase()} · {money(p.amount_paise)}{p.reference ? ` · ${p.reference}` : ''}</div>)}
        </div>
      )}
      <div className="mt-8 border-t border-gray-300 pt-3 text-center text-xs text-gray-600">{b.invoice_footer}{b.upi_id && <> · UPI: {b.upi_id}</>}</div>
    </div>
  )
}

function Row({ k, v }: { k: string; v: string }) {
  return <div className="flex justify-between"><span className="text-gray-600">{k}</span><span>{v}</span></div>
}
