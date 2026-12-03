import { describe, expect, it } from 'vitest'
import { addDays, date, money, render, toPaise, whatsappLink } from './format'

describe('money', () => {
  it('formats paise in Indian style', () => {
    expect(money(10000000)).toBe('₹1,00,000')
    expect(money(123456)).toBe('₹1,234.56')
    expect(money(null)).toBe('—')
  })
  it('parses rupees typed at the counter', () => {
    expect(toPaise('1,200')).toBe(120000)
    expect(toPaise('₹ 99.5')).toBe(9950)
    expect(toPaise('12.345')).toBeNull()
    expect(toPaise('abc')).toBeNull()
  })
})

describe('dates', () => {
  it('shows dd-mm-yyyy', () => expect(date('2026-12-03')).toBe('03-12-2026'))
  it('adds days across months', () => expect(addDays('2026-12-30', 3)).toBe('2027-01-02'))
})

describe('whatsapp', () => {
  it('adds the India code and encodes the text', () => {
    expect(whatsappLink('98765 43210', 'Hi & bye')).toBe('https://wa.me/919876543210?text=Hi%20%26%20bye')
  })
  it('fills template placeholders', () => {
    expect(render('Hi {{member_name}}, due {{due_amount}}', { member_name: 'Arun', due_amount: 500 })).toBe('Hi Arun, due 500')
  })
})
