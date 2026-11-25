import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseAmount, gpEquivalent, normalizeCoins } from '../app/coins.js'

test('coins: a value, evaluated', () => {
  assert.equal(parseAmount('15', 15), 15)
  assert.equal(parseAmount('10+10', 0), 20)
  assert.equal(parseAmount('7-2', 0), 5)
  assert.equal(parseAmount(' 3 + 4 ', 0), 7)
})

test('coins: a leading sign is a delta on the current value', () => {
  assert.equal(parseAmount('+5', 15), 20)
  assert.equal(parseAmount('-3', 15), 12)
  assert.equal(parseAmount('+ 4', 1), 5)
})

test('coins: empty and unreadable roll back', () => {
  for (const bad of ['', '   ', 'abc', '5x', '+', '-', '1*2', '(3)']) {
    assert.equal(parseAmount(bad, 15), null, `'${bad}' should roll back`)
  }
})

test('coins: clamped to the amount a field can hold', () => {
  assert.equal(parseAmount('-99', 5), 0)
  assert.equal(parseAmount('9999999999', 0), 999999)
})

test('coins: gp equivalent is display only and never rounds a purse away', () => {
  // 100cp = 1gp, 10sp = 1gp, 2ep = 1gp, +15gp, 1pp = 10gp
  assert.equal(gpEquivalent({ cp: 100, sp: 10, ep: 2, gp: 15, pp: 1 }), 28)
  assert.deepEqual(normalizeCoins({ gp: 3 }), { cp: 0, sp: 0, ep: 0, gp: 3, pp: 0 })
})
