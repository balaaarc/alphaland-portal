import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addDays, date, gymQrToken, money, time12, today } from './format.ts'

test('money shows rupees from paise', () => {
  assert.equal(money(150000), '₹1,500')
  assert.equal(money(123456), '₹1,234.56')
  assert.equal(money(null), '—')
})

test('dates are shown in IST', () => {
  assert.equal(date('2026-12-04'), '04-12-2026')
  assert.equal(date('2026-12-03T20:00:00Z'), '04-12-2026')
  assert.equal(today(new Date('2026-12-03T19:00:00Z')), '2026-12-04')
  assert.equal(addDays('2026-12-30', 3), '2027-01-02')
})

test('time12', () => {
  assert.equal(time12('07:00:00'), '7:00 AM')
  assert.equal(time12('18:30'), '6:30 PM')
  assert.equal(time12('00:05'), '12:05 AM')
  assert.equal(time12('12:00'), '12:00 PM')
})

test('gym QR token is read from the printed link only', () => {
  assert.equal(gymQrToken('https://alphaland.pages.dev/me?checkin=AbC123xyz_-9'), 'AbC123xyz_-9')
  assert.equal(gymQrToken('https://x.in/me?a=1&checkin=abcdefgh12'), 'abcdefgh12')
  assert.equal(gymQrToken('ALG-0001'), null)
  assert.equal(gymQrToken('https://x.in/me?checkin=short'), null)
})
