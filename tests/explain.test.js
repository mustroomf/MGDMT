/**
 * Every number explains itself.
 *
 * The registry is only useful if the thing on screen reads it. These tests pin
 * the two ends: the read helpers agree with the sheet, and the screens print
 * what the helpers return — so a card and a tooltip cannot drift from the total.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'
import { derive } from '../engine/derive.js'
import { entriesFor, inlineSum, markersFor, rowsFor, totalOf } from '../engine/modifiers.js'
import { actionGroups } from '../engine/actions.js'
import { describeItem } from '../app/screens/inventory.js'

const content = loadContent(join(import.meta.dirname, '..', 'packs'))

function fighter(over = {}) {
  return {
    id: 'x',
    name: 'X',
    ruleset: '5.1',
    level: 5,
    classes: [{ classId: 'srd-5.2.1:fighter', level: 5 }],
    species: null,
    background: null,
    abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 10, cha: 8 },
    picks: {},
    items: [
      { uid: 'a', itemId: 'srd-5.2.1:longsword', qty: 1 },
      { uid: 'b', itemId: 'srd-5.2.1:dagger', qty: 1 },
    ],
    equipped: { main_hand: 'a', off_hand: 'b' },
    coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
    config: { feats: true, multiclassing: false, hpMode: 'average' },
    ...over,
  }
}

test('explain: the per-weapon totals are the sheet’s own numbers', () => {
  const sheet = derive(fighter(), content)
  for (const attack of sheet.attacks) {
    assert.equal(totalOf(sheet, 'attack', { slot: attack.slot }), attack.toHit.total, attack.name)
  }
})

test('explain: an off-hand attack keeps its to-hit bonus and loses its damage bonus', () => {
  const sheet = derive(fighter(), content)
  const main = sheet.attacks.find((a) => a.slot === 'main_hand')
  const off = sheet.attacks.find((a) => a.slot === 'off_hand')
  assert.equal(totalOf(sheet, 'damage', { slot: main.slot }), 3)
  assert.equal(totalOf(sheet, 'damage', { slot: off.slot }), 0, 'the Light rule, not a bug')
  assert.equal(totalOf(sheet, 'attack', { slot: off.slot }), off.toHit.total)
})

test('explain: rows read in the order the arithmetic is written', () => {
  const sheet = derive(fighter(), content)
  assert.deepEqual(
    rowsFor(sheet, 'attack', { slot: 'main_hand', fmt: (n) => (n >= 0 ? `+${n}` : String(n)) }),
    [{ label: 'Strength', value: '+3' }, { label: 'Proficiency', value: '+3' }],
  )
  const ac = rowsFor(sheet, 'ac', { fmt: (n) => `+${n}` })
  assert.ok(ac.length >= 2, 'AC is not a bare number')
  assert.equal(ac[0].label, 'Base')
})

test('explain: a marker is not a number, and never appears in a total', () => {
  // Same character twice: level 4, one longsword, nothing else different. Only
  // the Grappler feat separates them, and only as a marker.
  const doc = fighter({
    level: 4,
    classes: [{ classId: 'srd-5.2.1:fighter', level: 4 }],
    picks: {},
    items: [{ uid: 'a', itemId: 'srd-5.2.1:longsword', qty: 1 }],
    equipped: { main_hand: 'a' },
  })
  const grappler = fighter({
    level: 4,
    classes: [{ classId: 'srd-5.2.1:fighter', level: 4 }],
    picks: { 'fighter.l4.asi': ['feat'], 'fighter.l4.asi/feat': ['grappler'] },
    items: [{ uid: 'a', itemId: 'srd-5.2.1:longsword', qty: 1 }],
    equipped: { main_hand: 'a' },
  })
  const sheet = derive(grappler, content)
  const plain = derive(doc, content)
  const markers = markersFor(sheet, 'attack', { slot: 'main_hand' })
  assert.equal(markers.length, 1)
  assert.equal(markers[0].kind, 'advantage')
  assert.equal(totalOf(sheet, 'attack', { slot: 'main_hand' }),
    totalOf(plain, 'attack', { slot: 'main_hand' }), 'the marker changes nothing')
})

test('explain: entries with no slot apply to every weapon', () => {
  const sheet = derive(fighter(), content)
  const both = entriesFor(sheet, 'attack', { slot: 'off_hand' })
  assert.ok(both.length >= 2)
  assert.ok(both.every((entry) => entry.for === 'off_hand' || entry.for == null))
})

test('explain: the item card names the parts instead of a bare total', () => {
  const doc = fighter()
  const sheet = derive(doc, content)
  const sword = content.get('srd-5.2.1:longsword')
  const lines = describeItem(sword, doc, sheet, content, { weightLine: false })
  const hitLine = lines.find((line) => line.includes('to hit'))
  assert.ok(hitLine, `expected a to-hit line, got: ${lines.join(' | ')}`)
  assert.match(hitLine, /\+6 to hit/)
  assert.match(hitLine, /Strength \+3/, 'and the arithmetic that made it')
  assert.match(hitLine, /Proficiency \+3/)
  assert.equal(inlineSum(sheet, 'attack', { slot: 'main_hand', fmt: (n) => `+${n}` }).length, 2)
})

test('explain: the spellbook’s attack rows print the same to-hit as the sheet', () => {
  const doc = fighter()
  const sheet = derive(doc, content)
  const rows = actionGroups(doc, sheet, content).flatMap((group) => group.entries)
  const sword = rows.find((row) => row.id === 'attack:main_hand')
  assert.match(sword.detail, /^\+6/)
  assert.match(sword.detail, /1d8 slashing/)
})
