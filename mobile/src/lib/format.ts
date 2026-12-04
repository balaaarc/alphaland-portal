// Same display rules as the web portal (web/src/lib/format.ts): paise, IST dates.
const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2, minimumFractionDigits: 0 })

/** 123456 paise -> "₹1,234.56"; whole rupees show no decimals. */
export function money(paise: number | null | undefined): string {
  if (paise == null) return '—'
  return inr.format(Number(paise) / 100)
}

/** ISO date or timestamp -> dd-mm-yyyy (IST). */
export function date(d: string | null | undefined): string {
  if (!d) return '—'
  const dt = /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(d + 'T00:00:00+05:30') : new Date(d)
  return dt.toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/\//g, '-')
}

export function dateTime(d: string | null | undefined): string {
  if (!d) return '—'
  return new Date(d).toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }).replace(/\//g, '-')
}

/** Today in IST as yyyy-mm-dd. */
export function today(now: Date = new Date()): string {
  return now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
}

export function addDays(iso: string, n: number): string {
  const d = new Date(iso + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** "Mon 7 Dec" for a class date. */
export function dayLabel(iso: string): string {
  return new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
}

/** "18:30:00" -> "6:30 PM" */
export function time12(t: string): string {
  const [h, m] = t.split(':').map(Number)
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

/**
 * The gym's printed QR holds a link like https://portal/me?checkin=<token>.
 * Returns the token, or null for any other code (for example a member card).
 */
export function gymQrToken(raw: string): string | null {
  const m = /[?&]checkin=([A-Za-z0-9_-]{8,})/.exec(raw.trim())
  return m ? m[1] : null
}
