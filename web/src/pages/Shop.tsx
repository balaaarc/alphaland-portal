import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Minus, Plus, ShoppingBag } from 'lucide-react'
import MemberPicker, { type Picked } from '../components/MemberPicker'
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Modal, Notice, PageHeader, Select, Stat, Table, Tabs, Td } from '../components/ui'
import { useAuth } from '../lib/auth'
import { downloadCsv } from '../lib/csv'
import { money, monthStart, rupees, today, toPaise } from '../lib/format'
import { useLookup } from '../lib/settings'
import { q, rpc, supabase } from '../lib/supabase'

type Product = { id: string; name: string; category: string; sku: string | null; price_paise: number; cost_paise?: number; gst_percent: number | null; stock: number; reorder_level: number; active: boolean }
type Tab = 'sell' | 'products' | 'report'

function useProducts() {
  const { can } = useAuth()
  return useQuery({
    queryKey: ['products'],
    // The desk sees prices and stock; buying costs are for whoever manages the shop.
    queryFn: async () => (await q(supabase.from('products').select(can('shop.manage') ? '*' : 'id, name, category, sku, price_paise, gst_percent, stock, reorder_level, active').order('name'))) as unknown as Product[],
  })
}

export default function Shop() {
  const { can } = useAuth()
  const [tab, setTab] = useState<Tab>('sell')
  return (
    <>
      <PageHeader title="Shop" subtitle="Supplements, shakes and merchandise." />
      <Tabs<Tab> value={tab} onChange={setTab} tabs={[
        ...(can('shop.sell') ? [{ value: 'sell' as Tab, label: 'Sell' }] : []), { value: 'products', label: 'Products & stock' },
        ...(can('shop.manage') ? [{ value: 'report' as Tab, label: 'Sales & margin' }] : []),
      ]} />
      {tab === 'sell' && can('shop.sell') && <Sell />}
      {tab === 'products' && <Products />}
      {tab === 'report' && <Report />}
    </>
  )
}

function Sell() {
  const qc = useQueryClient()
  const products = useProducts()
  const modes = useLookup('payment_mode')
  const [cart, setCart] = useState<Record<string, number>>({})
  const [member, setMember] = useState<Picked | null>(null)
  const [walkIn, setWalkIn] = useState('')
  const [discount, setDiscount] = useState('')
  const [mode, setMode] = useState('cash')
  const [paid, setPaid] = useState('')
  const [filter, setFilter] = useState('')
  const [error, setError] = useState<unknown>(null)
  const [done, setDone] = useState<{ invoice_id: string; number: string; total_paise: number } | null>(null)
  const [key, setKey] = useState(() => crypto.randomUUID())
  const list = (products.data ?? []).filter((p) => p.active && (!filter || p.name.toLowerCase().includes(filter.toLowerCase())))
  const lines = Object.entries(cart).filter(([, n]) => n > 0).map(([id, n]) => ({ p: products.data!.find((x) => x.id === id)!, n })).filter((l) => l.p)
  const subtotal = lines.reduce((s, l) => s + l.p.price_paise * l.n, 0)
  const disc = toPaise(discount || '0') ?? 0
  const estimate = Math.max(subtotal - disc, 0)
  const add = (id: string, d: number) => setCart((c) => ({ ...c, [id]: Math.max((c[id] ?? 0) + d, 0) }))

  async function checkout() {
    setError(null)
    try {
      const amount = paid === '' ? estimate : toPaise(paid)
      if (amount == null) throw new Error('Enter the amount paid.')
      const r = await rpc<{ invoice_id: string; number: string; total_paise: number }>('sell_products', {
        p_items: lines.map((l) => ({ product_id: l.p.id, quantity: l.n })), p_member: member?.id ?? null,
        p_customer_name: member ? null : walkIn || null, p_discount_paise: disc,
        p_payments: amount > 0 ? [{ mode, amount_paise: amount }] : [], p_idempotency_key: key,
      })
      setDone(r); setCart({}); setMember(null); setWalkIn(''); setDiscount(''); setPaid(''); setKey(crypto.randomUUID())
      qc.invalidateQueries({ queryKey: ['products'] })
    } catch (e) { setError(e) }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
      <Card>
        <Input className="mb-3" placeholder="Find a product" value={filter} onChange={(e) => setFilter(e.target.value)} />
        {!products.isLoading && list.length === 0 && <Empty>No products yet. Add them under Products & stock.</Empty>}
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((p) => (
            <button key={p.id} disabled={p.stock <= 0} onClick={() => add(p.id, 1)} className="rounded-lg border border-line p-3 text-left hover:border-brand disabled:opacity-40">
              <div className="font-medium">{p.name}</div>
              <div className="flex justify-between text-sm"><span>{money(p.price_paise)}</span><span className={p.stock <= p.reorder_level ? 'text-warn' : 'text-mute'}>{p.stock} left</span></div>
            </button>
          ))}
        </div>
      </Card>
      <Card title={<span className="flex items-center gap-2"><ShoppingBag size={18} /> Bill</span>}>
        {done && <Notice tone="good">Sold. <Link className="underline" to={`/invoices/${done.invoice_id}`} target="_blank">Invoice {done.number}</Link> for {money(done.total_paise)}.</Notice>}
        {lines.length === 0 ? <Empty>Tap products to add them.</Empty> : (
          <div className="space-y-2">
            {lines.map((l) => (
              <div key={l.p.id} className="flex items-center justify-between gap-2 text-sm">
                <span className="flex-1">{l.p.name}</span>
                <Button size="sm" variant="ghost" onClick={() => add(l.p.id, -1)} aria-label="One less"><Minus size={14} /></Button>
                <span className="num w-6 text-center">{l.n}</span>
                <Button size="sm" variant="ghost" onClick={() => add(l.p.id, 1)} aria-label="One more" disabled={l.n >= l.p.stock}><Plus size={14} /></Button>
                <span className="num w-20 text-right">{money(l.p.price_paise * l.n)}</span>
              </div>
            ))}
            <div className="space-y-3 border-t border-line pt-3">
              <MemberPicker value={member} onChange={setMember} placeholder="Member (optional)" />
              {!member && <Input placeholder="Or customer name (walk-in)" value={walkIn} onChange={(e) => setWalkIn(e.target.value)} />}
              <div className="grid grid-cols-2 gap-2">
                <Field label="Discount ₹"><Input inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} /></Field>
                <Field label="Paid by"><Select value={mode} onChange={(e) => setMode(e.target.value)}>{(modes.data ?? []).map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</Select></Field>
              </div>
              <Field label="Amount paid ₹" hint="Leave empty if the bill is paid in full. Less than the bill leaves a balance on the member.">
                <Input inputMode="decimal" value={paid} placeholder={rupees(estimate)} onChange={(e) => setPaid(e.target.value)} /></Field>
              <div className="flex justify-between font-semibold"><span>Total</span><span className="num">{money(estimate)}</span></div>
              <p className="text-xs text-mute">GST, if switched on, is worked out on the invoice.</p>
              <ErrorBox error={error} />
              <Button variant="primary" className="w-full" onClick={checkout}>Complete sale</Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  )
}

function Products() {
  const { can } = useAuth()
  const qc = useQueryClient()
  const products = useProducts()
  const cats = useLookup('product_category')
  const [edit, setEdit] = useState<Partial<Product> | null>(null)
  const [stock, setStock] = useState<{ p: Product; kind: 'buy' | 'adjust' } | null>(null)
  const refresh = () => qc.invalidateQueries({ queryKey: ['products'] })
  const low = (products.data ?? []).filter((p) => p.active && p.stock <= p.reorder_level)
  return (
    <Card actions={can('shop.manage') && <Button size="sm" variant="primary" onClick={() => setEdit({ category: 'supplements', active: true, reorder_level: 2 })}><Plus size={16} /> Add product</Button>}>
      {low.length > 0 && <Notice tone="warn">Running low: {low.map((p) => `${p.name} (${p.stock})`).join(', ')}</Notice>}
      <Table head={['Product', 'Price', ...(can('shop.manage') ? ['Avg cost', 'Margin'] : []), 'Stock', '']} empty={(products.data ?? []).length === 0 && <Empty>No products yet.</Empty>}>
        {(products.data ?? []).map((p) => (
          <tr key={p.id} className={p.active ? '' : 'opacity-50'}>
            <Td><b>{p.name}</b><div className="text-xs text-mute">{cats.data?.find((c) => c.value === p.category)?.label ?? p.category}{p.sku ? ` · ${p.sku}` : ''}</div></Td>
            <Td className="num">{money(p.price_paise)}</Td>
            {can('shop.manage') && <><Td className="num">{money(p.cost_paise)}</Td>
              <Td className="num">{p.price_paise > 0 ? `${Math.round(100 * (p.price_paise - (p.cost_paise ?? 0)) / p.price_paise)}%` : '—'}</Td></>}
            <Td className="num">{p.stock <= p.reorder_level ? <Badge tone="pending">{p.stock}</Badge> : p.stock}</Td>
            <Td className="whitespace-nowrap">{can('shop.manage') && <>
              <Button size="sm" variant="ghost" onClick={() => setStock({ p, kind: 'buy' })}>Buy stock</Button>
              <Button size="sm" variant="ghost" onClick={() => setStock({ p, kind: 'adjust' })}>Adjust</Button>
              <Button size="sm" variant="ghost" onClick={() => setEdit(p)}>Edit</Button></>}</Td>
          </tr>
        ))}
      </Table>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit product' : 'Add product'}>
        {edit && <ProductForm p={edit} onDone={() => { setEdit(null); refresh() }} />}
      </Modal>
      <Modal open={!!stock} onClose={() => setStock(null)} title={stock ? `${stock.kind === 'buy' ? 'Buy stock' : 'Adjust stock'}: ${stock.p.name}` : ''}>
        {stock && <StockForm p={stock.p} kind={stock.kind} onDone={() => { setStock(null); refresh() }} />}
      </Modal>
    </Card>
  )
}

function ProductForm({ p, onDone }: { p: Partial<Product>; onDone: () => void }) {
  const cats = useLookup('product_category')
  const [f, setF] = useState({ name: p.name ?? '', category: p.category ?? 'supplements', sku: p.sku ?? '', price: rupees(p.price_paise ?? null),
    gst: p.gst_percent == null ? '' : String(p.gst_percent), reorder: String(p.reorder_level ?? 2), active: p.active ?? true })
  const [error, setError] = useState<unknown>(null)
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Name" className="col-span-2"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Category"><Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{(cats.data ?? []).map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</Select></Field>
        <Field label="Code / barcode"><Input value={f.sku} onChange={(e) => setF({ ...f, sku: e.target.value })} /></Field>
        <Field label="Selling price ₹"><Input inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></Field>
        <Field label="GST %" hint="Empty uses the shop default."><Input inputMode="decimal" value={f.gst} onChange={(e) => setF({ ...f, gst: e.target.value })} /></Field>
        <Field label="Warn when stock is at or below"><Input inputMode="numeric" value={f.reorder} onChange={(e) => setF({ ...f, reorder: e.target.value.replace(/\D/g, '') })} /></Field>
      </div>
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> For sale</label>
      {!p.id && <p className="text-xs text-mute">Stock starts at zero; use Buy stock to add what you have, with its cost.</p>}
      <ErrorBox error={error} />
      <Button variant="primary" className="w-full" onClick={async () => {
        try {
          const price = toPaise(f.price); if (price == null || !f.name.trim()) throw new Error('Enter a name and a price.')
          const row = { name: f.name.trim(), category: f.category, sku: f.sku || null, price_paise: price, gst_percent: f.gst === '' ? null : Number(f.gst), reorder_level: Number(f.reorder || 0), active: f.active }
          if (p.id) await q(supabase.from('products').update(row).eq('id', p.id)); else await q(supabase.from('products').insert(row))
          onDone()
        } catch (e) { setError(e) }
      }}>Save</Button>
    </div>
  )
}

function StockForm({ p, kind, onDone }: { p: Product; kind: 'buy' | 'adjust'; onDone: () => void }) {
  const modes = useLookup('payment_mode')
  const [f, setF] = useState({ qty: '', cost: rupees(p.cost_paise ?? null), vendor: '', mode: 'cash', reason: '' })
  const [error, setError] = useState<unknown>(null)
  return (
    <div className="space-y-3">
      <p className="text-sm text-mute">In stock now: {p.stock}.</p>
      {kind === 'buy' ? (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Quantity bought"><Input inputMode="numeric" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value.replace(/\D/g, '') })} autoFocus /></Field>
          <Field label="Cost per unit ₹"><Input inputMode="decimal" value={f.cost} onChange={(e) => setF({ ...f, cost: e.target.value })} /></Field>
          <Field label="Supplier"><Input value={f.vendor} onChange={(e) => setF({ ...f, vendor: e.target.value })} /></Field>
          <Field label="Paid with"><Select value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}>{(modes.data ?? []).map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</Select></Field>
          <p className="col-span-2 text-xs text-mute">The purchase is added to expenses as Shop stock.</p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Add (+) or remove (−)"><Input value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value.replace(/[^\d-]/g, '') })} placeholder="-2" autoFocus /></Field>
          <Field label="Reason"><Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="Damaged, count correction" /></Field>
        </div>
      )}
      <ErrorBox error={error} />
      <Button variant="primary" className="w-full" onClick={async () => {
        try {
          if (kind === 'buy') {
            const cost = toPaise(f.cost); if (!Number(f.qty) || cost == null) throw new Error('Enter the quantity and cost.')
            await rpc('stock_purchase', { p_product: p.id, p_quantity: Number(f.qty), p_unit_cost_paise: cost, p_vendor: f.vendor || null, p_mode: f.mode })
          } else {
            await rpc('stock_adjust', { p_product: p.id, p_change: Number(f.qty), p_reason: f.reason })
          }
          onDone()
        } catch (e) { setError(e) }
      }}>Save</Button>
    </div>
  )
}

type ReportRow = { product_id: string; name: string; category: string; sold: number; revenue_paise: number; cost_paise: number; margin_paise: number; stock: number; stock_value_paise: number }

function Report() {
  const [from, setFrom] = useState(monthStart())
  const [to, setTo] = useState(today())
  const r = useQuery({ queryKey: ['shop-report', from, to], queryFn: () => rpc<ReportRow[]>('shop_report', { p_from: from, p_to: to }) })
  const t = useMemo(() => (r.data ?? []).reduce((a, x) => ({ rev: a.rev + Number(x.revenue_paise), cost: a.cost + Number(x.cost_paise), value: a.value + Number(x.stock_value_paise) }), { rev: 0, cost: 0, value: 0 }), [r.data])
  return (
    <>
      <Card className="mb-4">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="From"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="To"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          <Button onClick={() => downloadCsv(`shop-${from}-${to}.csv`, [['Product', 'Sold', 'Revenue', 'Cost', 'Margin', 'Stock', 'Stock value'],
            ...(r.data ?? []).map((x) => [x.name, x.sold, rupees(x.revenue_paise), rupees(x.cost_paise), rupees(x.margin_paise), x.stock, rupees(x.stock_value_paise)])])}>Download CSV</Button>
        </div>
      </Card>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Stat label="Sales (before GST)" value={money(t.rev)} />
        <Stat label="Margin" value={money(t.rev - t.cost)} hint={t.rev ? `${Math.round(100 * (t.rev - t.cost) / t.rev)}% of sales` : undefined} tone="good" />
        <Stat label="Stock on the shelf, at cost" value={money(t.value)} />
      </div>
      <Card>
        <ErrorBox error={r.error} />
        <Table head={['Product', 'Sold', 'Sales', 'Cost', 'Margin', 'Stock']} empty={(r.data ?? []).length === 0 && <Empty>No sales in this period.</Empty>}>
          {(r.data ?? []).map((x) => (
            <tr key={x.product_id}><Td className="font-medium">{x.name}</Td><Td className="num">{x.sold}</Td><Td className="num">{money(x.revenue_paise)}</Td>
              <Td className="num">{money(x.cost_paise)}</Td><Td className="num">{money(x.margin_paise)}</Td><Td className="num">{x.stock}</Td></tr>
          ))}
        </Table>
      </Card>
    </>
  )
}
