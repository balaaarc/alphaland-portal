import { describe, expect, it } from 'vitest'
import { isoDate, parseCsv, toObjects } from './csv'

describe('csv', () => {
  it('reads quoted fields with commas and new lines', () => {
    expect(parseCsv('name,notes\r\n"Ravi, K","line 1\nline 2"\r\n')).toEqual([['name', 'notes'], ['Ravi, K', 'line 1\nline 2']])
  })
  it('skips blank lines and keys rows by header', () => {
    const rows = parseCsv('Name,Mobile No\nAsha,98765 43210\n\n')
    expect(toObjects(rows, (h) => (h === 'mobile_no' ? 'phone' : h))).toEqual([{ name: 'Asha', phone: '98765 43210' }])
  })
  it('turns Indian dates into ISO dates', () => {
    expect(isoDate('5/1/2027')).toBe('2027-01-05')
    expect(isoDate('2027-01-05')).toBe('2027-01-05')
  })
})
