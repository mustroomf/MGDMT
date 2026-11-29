/**
 * Hit points: the SRD offers a fixed number *or* rolling, so the total is a
 * number a table may type in. The derived value never disappears — an override
 * that hides what it replaced is a bug report waiting to happen.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'
import { derive } from '../engine/derive.js'
import { validateCharacter } from '../engine/schema.js'

const content = loadContent(join(import.meta.dirname, '..', 'packs'))

function fighter(over = {}) {
  return {
    id: 'h',
    name: 'H',
    ruleset: '5.1',
    level: 5,
    classes: [{ classId: 'srd-5.2.1:fighter', level: 5 }],
    species: null,
    background: null,
    abilities: { str: 12, dex: 12, con: 14, int: 10, wis: 10, cha: 8 },
    picks: {},
    items: [],
    equipped: {},
    coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
    config: { feats: true, multiclassing: false, hpMode: 'average' },
    hp: { current: 1 },
    ...over,
  }
}

test('hp: with nothing typed in, the maximum is the derived one', () => {
  const sheet = derive(fighter(), content)
  assert.equal(sheet.hpMax, sheet.hpMaxDerived)
  assert.equal(sheet.hpMaxOverridden, false)
  // 10 + CON 2 at level 1, then (6 + 2) four times
  assert.equal(sheet.hpMaxDerived, 12 + 8 * 4)
})

test('hp: a typed-in maximum wins, and the derived one is still reported', () => {
  const doc = fighter({ hp: { current: 1, max: 52 } })
  const sheet = derive(doc, content)
  assert.equal(sheet.hpMax, 52)
  assert.equal(sheet.hpMaxDerived, 44)
  assert.equal(sheet.hpMaxOverridden, true)
})

test('hp: clearing the override hands the number back to the derivation', () => {
  const overridden = fighter({ hp: { current: 1, max: 52 } })
  const cleared = { ...overridden, hp: { current: 1 } }
  const sheet = derive(cleared, content)
  assert.equal(sheet.hpMax, 44)
  assert.equal(sheet.hpMaxOverridden, false)
})

test('hp: a maximum of zero or a fraction is refused at validation', () => {
  assert.throws(() => validateCharacter(fighter({ hp: { current: 1, max: 0 } }), content), /hp\.max/)
  assert.throws(() => validateCharacter(fighter({ hp: { current: 1, max: 12.5 } }), content), /hp\.max/)
  assert.throws(() => validateCharacter(fighter({ hp: { current: 1, max: -3 } }), content), /hp\.max/)
})

test('hp: a species hit point grant stays in the derived number, not the override', () => {
  // Dwarven Toughness is +1 per level, so five levels carry five hit points the
  // class row never mentions. They belong to the derived total, not to hp.max.
  const doc = fighter({ species: 'srd-5.2.1:dwarf', hp: { current: 1 } })
  const sheet = derive(doc, content)
  assert.equal(sheet.hpMaxDerived, 44 + 5)
})
