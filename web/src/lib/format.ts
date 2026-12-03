const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2, minimumFractionDigits: 0 })

/** 123456 paise -> "₹1,234.56"; whole rupees show no decimals. */
export function money(paise: number | null | undefined): string {
  if (paise == null) return '—'
  return inr.format(Number(paise) / 100)
}

/** "1,234.50" or "1234" typed by a person -> paise. Returns null when not a number. */
export function toPaise(rupees: string | number): number | null {
  const s = String(rupees).replace(/[₹,\s]/g, '')
  if (s === '' || !/^-?\d+(\.\d{1,2})?$/.test(s)) return null
  return Math.round(Number(s) * 100)
}

export function rupees(paise: number | null | undefined): string {
  if (paise == null) return ''
  return (Number(paise) / 100).toFixed(paise % 100 === 0 ? 0 : 2)
}

/** ISO date or timestamp -> dd-mm-yyyy (IST). */
export function date(d: string | Date | null | undefined): string {
  if (!d) return '—'
  const dt = typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(d + 'T00:00:00+05:30') : new Date(d)
  return dt.toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/\//g, '-')
}

export function dateTime(d: string | null | undefined): string {
  if (!d) return '—'
  return new Date(d).toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }).replace(/\//g, '-')
}

/** Today in IST as yyyy-mm-dd. */
export function today(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
}

export function addDays(iso: string, n: number): string {
  const d = new Date(iso + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export function monthStart(iso: string = today()): string {
  return iso.slice(0, 8) + '01'
}

export function monthLabel(iso: string): string {
  return new Date(iso.slice(0, 7) + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

/** Click-to-chat link that opens WhatsApp on the gym phone with the message filled in. */
export function whatsappLink(phone: string, text: string): string {
  let digits = phone.replace(/\D/g, '')
  if (digits.length === 10) digits = '91' + digits
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
}

export function render(template: string, vars: Record<string, string | number | null | undefined>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, k: string) => (vars[k] == null ? '' : String(vars[k])))
}
