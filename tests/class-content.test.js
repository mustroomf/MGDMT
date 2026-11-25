/**
 * Class machinery that the SRD needs and the first four classes never did:
 * pools that are not a table, an AC that replaces the base, and casters who
 * prepare from their whole class list instead of a spellbook.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { readTree } from '../dev/fs-tree.js'
import { buildContent } from '../engine/packs.js'
import { derive } from '../engine/derive.js'
import { preparedSpells, spellPool } from '../engine/magic.js'
import { pendingNodes } from '../engine/choices.js'
import { defaultEquipped } from '../engine/schema.js'

const content = buildContent(readTree(join(import.meta.dirname, 'fixtures')))

const BRAWLER = 'classpack:brawler'
const CHANTER = 'classpack:chanter'

function char(classId, over = {}) {
  return {
    id: 'c1',
    name: 'Test',
    ruleset: '5.5',
    level: 1,
    classes: [{ classId, level: 1 }],
    species: null,
    background: null,
    abilities: { str: 12, dex: 14, con: 16, int: 10, wis: 10, cha: 10 },
    picks: {},
    items: [],
    equipped: defaultEquipped(),
    config: { feats: true, multiclassing: false, hpMode: 'average' },
    ...over,
  }
}

const resource = (sheet, id) => sheet.resources.find((r) => r.id === id)

// ------------------------------------------------------------------- pools

test('a per-level pool is the multiplier times the class level', () => {
  const doc = char(BRAWLER, { level: 3, classes: [{ classId: BRAWLER, level: 3 }] })
  assert.equal(resource(derive(doc, content), 'reservoir').max, 15)
})

test('a pool can be the ability modifier, with a floor of one', () => {
  const weak = derive(char(CHANTER, { abilities: { ...char().abilities, cha: 8 } }), content)
  const strong = derive(char(CHANTER, { abilities: { ...char().abilities, cha: 16 } }), content)
  assert.equal(resource(strong, 'inspiration').max, 3)
  assert.equal(resource(weak, 'inspiration').max, 1, 'a negative modifier still leaves one use')
})

test('a table pool still wins over the new shapes', () => {
  const doc = char(BRAWLER, { level: 6, classes: [{ classId: BRAWLER, level: 6 }] })
  assert.equal(resource(derive(doc, content), 'fury').max, 4)
})

test('a per-level pool can start at a later level', () => {
  const one = derive(char(BRAWLER), content)
  const two = derive(char(BRAWLER, { level: 2, classes: [{ classId: BRAWLER, level: 2 }] }), content)
  assert.equal(resource(one, 'focus'), undefined, 'no focus points before level 2')
  assert.equal(resource(two, 'focus').max, 2)
})

test('a class can raise speed from a table', () => {
  const at = (level) => derive(char(BRAWLER, { level, classes: [{ classId: BRAWLER, level }] }), content).speed
  assert.equal(at(1), 30)
  assert.equal(at(2), 40)
  assert.equal(at(6), 45)
  assert.equal(at(18), 60)
})

test('a question with no possible answers is not asked', () => {
  const doc = char(CHANTER, { level: 2, classes: [{ classId: CHANTER, level: 2 }] })
  const ids = pendingNodes(doc, content).map((n) => n.id)
  assert.ok(!ids.includes('chanter.l2.extra'), 'an empty pool would only ever be a yellow row you cannot clear')
  // …while a question that does have answers is still listed
  assert.ok(ids.includes('chanter.l1.cantrips') || ids.includes('chanter.l1.prepared'))
})

// --------------------------------------------------------- unarmored defense

test('unarmored defense adds the named ability to the unarmored base', () => {
  // 10 + dex 2 + con 3
  assert.equal(derive(char(BRAWLER), content).ac, 15)
})

test('armour replaces unarmored defense rather than adding to it', () => {
  const doc = char(BRAWLER, {
    items: [{ uid: 'u0', itemId: 'classpack:leather', qty: 1 }],
    equipped: { ...defaultEquipped(), torso: 'u0' },
  })
  // leather 11 + dex 2 — con plays no part once you are wearing something
  assert.equal(derive(doc, content).ac, 13)
})

test('a class without the trait keeps the plain base', () => {
  assert.equal(derive(char(CHANTER), content).ac, 12)
})

// ------------------------------------------------- preparing from the list

test('a list caster may prepare a spell it never picked', () => {
  const doc = char(CHANTER, {
    picks: { 'chanter.l1.cantrips': ['classpack:chime'] },
    prepared: ['classpack:verse'],
  })
  const prepared = preparedSpells(doc, content).map((s) => s.id)
  assert.ok(prepared.includes('verse'), 'verse is on the chanter list, so it can be prepared')
  assert.ok(!prepared.includes('call'), 'call is on the list but was not prepared today')
  assert.ok(prepared.includes('chime'), 'cantrips are always ready')
})

test('the pool is the class list, and it stops at the class', () => {
  const pool = spellPool(char(CHANTER), content).map((s) => s.id).sort()
  // level 1+ only: a cantrip is known, never prepared, so it is not in the pool
  assert.deepEqual(pool, ['call', 'verse'])
  assert.ok(!pool.includes('outsider_bolt'), 'another class list stays out of the pool')
})

test('a cantrip from the list still has to be picked', () => {
  const doc = char(CHANTER, { picks: { 'chanter.l1.cantrips': ['classpack:hum'] } })
  const known = preparedSpells(doc, content).map((s) => s.id)
  assert.deepEqual(known.sort(), ['hum'], 'hum was picked; chime was not')
})

test('without an explicit prepared list the picks are what is prepared', () => {
  const doc = char(CHANTER, {
    picks: {
      'chanter.l1.cantrips': ['classpack:chime'],
      'chanter.l1.prepared': ['classpack:call'],
    },
  })
  const prepared = preparedSpells(doc, content).map((s) => s.id)
  assert.deepEqual(prepared.sort(), ['call', 'chime'])
})
