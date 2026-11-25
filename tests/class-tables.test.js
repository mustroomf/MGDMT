/**
 * The printed class tables, one number at a time.
 *
 * Every array below is transcribed from the SRD 5.2.1 "Class Features" table for
 * that class, 20 entries, level 1 first. If the pack and the book disagree, this
 * file fails — that is the whole point: a wrong cantrip count or slot row is
 * invisible at the table until someone tries to cast the spell they should have.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'
import { blankCharacter, fillChoices } from '../app/create.js'
import { derive, maxAtLevel, resourceMax } from '../engine/derive.js'
import { allNodes } from '../engine/choices.js'
import { knownSpells, preparedLevelled } from '../engine/magic.js'

const content = loadContent(join(import.meta.dirname, '..', 'packs'))
const at = (table, level) => maxAtLevel(table, level)
const PACK = 'srd-5.2.1'
const def = (id) => content.get(`${PACK}:${id}`)

// ---------------------------------------------------------------- cantrips

const CANTRIPS = {
  bard: [2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4],
  cleric: [3, 3, 3, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5],
  druid: [2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4],
  sorcerer: [4, 4, 4, 5, 5, 5, 5, 5, 5, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6],
  warlock: [2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4],
  wizard: [3, 3, 3, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5],
}

test('tables: cantrips known, level by level', () => {
  for (const [klass, printed] of Object.entries(CANTRIPS)) {
    const table = def(klass).casting.cantripsKnown
    printed.forEach((want, index) => {
      assert.equal(at(table, index + 1), want, `${klass} level ${index + 1} knows ${want} cantrips`)
    })
  }
})

// ---------------------------------------------------------------- prepared

const PREPARED = {
  bard: [4, 5, 6, 7, 9, 10, 11, 12, 14, 15, 16, 16, 17, 17, 18, 18, 19, 20, 21, 22],
  cleric: [4, 5, 6, 7, 9, 10, 11, 12, 14, 15, 16, 16, 17, 17, 18, 18, 19, 20, 21, 22],
  druid: [4, 5, 6, 7, 9, 10, 11, 12, 14, 15, 16, 16, 17, 17, 18, 18, 19, 20, 21, 22],
  paladin: [2, 3, 4, 5, 6, 6, 7, 7, 9, 9, 10, 10, 11, 11, 12, 12, 14, 14, 15, 15],
  ranger: [2, 3, 4, 5, 6, 6, 7, 7, 9, 9, 10, 10, 11, 11, 12, 12, 14, 14, 15, 15],
  sorcerer: [2, 4, 6, 7, 9, 10, 11, 12, 14, 15, 16, 16, 17, 17, 18, 18, 19, 20, 21, 22],
  warlock: [2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 11, 11, 12, 12, 13, 13, 14, 14, 15, 15],
  wizard: [4, 5, 6, 7, 9, 10, 11, 12, 14, 15, 16, 16, 17, 18, 19, 21, 22, 23, 24, 25],
}

test('tables: prepared spells, level by level', () => {
  for (const [klass, printed] of Object.entries(PREPARED)) {
    const table = def(klass).casting.prepared
    printed.forEach((want, index) => {
      assert.equal(at(table, index + 1), want, `${klass} level ${index + 1} prepares ${want}`)
    })
  }
})

// ---------------------------------------------------------------- slots

/** Full-caster slots: [1st, 2nd, ...] per level, exactly as printed. */
const FULL_SLOTS = [
  [2], [3], [4, 2], [4, 3], [4, 3, 2], [4, 3, 3], [4, 3, 3, 1], [4, 3, 3, 2],
  [4, 3, 3, 3, 1], [4, 3, 3, 3, 2], [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1],
  [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1, 1], [4, 3, 3, 3, 3, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 3, 2, 2, 1, 1],
]

const HALF_SLOTS = [
  [2], [2], [3], [3], [4, 2], [4, 2], [4, 3], [4, 3], [4, 3, 2], [4, 3, 2],
  [4, 3, 3], [4, 3, 3], [4, 3, 3, 1], [4, 3, 3, 1], [4, 3, 3, 2], [4, 3, 3, 2],
  [4, 3, 3, 3, 1], [4, 3, 3, 3, 1], [4, 3, 3, 3, 2], [4, 3, 3, 3, 2],
]

/** Warlock: Pact Magic — slot count and the level those slots are cast at. */
const PACT = {
  count: [1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4],
  level: [1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5],
}

const slotRow = (table, level) => {
  const row = at(table, level) ?? {}
  const out = []
  for (let i = 1; i <= 9; i++) out.push(row[i] ?? 0)
  while (out.length && out[out.length - 1] === 0) out.pop()
  return out
}

test('tables: spell slots, level by level', () => {
  for (const klass of ['bard', 'cleric', 'druid', 'sorcerer', 'wizard']) {
    FULL_SLOTS.forEach((want, index) => {
      assert.deepEqual(slotRow(def(klass).casting.slots, index + 1), want,
        `${klass} level ${index + 1} slots`)
    })
  }
  for (const klass of ['paladin', 'ranger']) {
    HALF_SLOTS.forEach((want, index) => {
      assert.deepEqual(slotRow(def(klass).casting.slots, index + 1), want,
        `${klass} level ${index + 1} slots`)
    })
  }
})

test('tables: pact magic gives few slots that are all one level', () => {
  const table = def('warlock').casting.slots
  PACT.count.forEach((count, index) => {
    const row = at(table, index + 1)
    const used = Object.entries(row).filter(([, n]) => n > 0)
    assert.equal(used.length, 1, `warlock level ${index + 1} has one slot level`)
    assert.equal(used[0][0], String(PACT.level[index]),
      `warlock level ${index + 1} casts at slot level ${PACT.level[index]}`)
    assert.equal(used[0][1], count, `warlock level ${index + 1} has ${count} slots`)
  })
})

// ---------------------------------------------------------------- attacks

const ATTACKS = {
  barbarian: [1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
  bard: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
  cleric: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
  fighter: [1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3, 3, 4],
  monk: [1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
  paladin: [1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
  ranger: [1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
  rogue: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
  sorcerer: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
  warlock: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
  wizard: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
}

test('tables: attacks per Attack action', () => {
  for (const [klass, printed] of Object.entries(ATTACKS)) {
    const table = def(klass).attackCount ?? { 1: 1 }
    printed.forEach((want, index) => {
      assert.equal(at(table, index + 1), want, `${klass} level ${index + 1} attacks ${want}×`)
    })
  }
})

// ---------------------------------------------------------------- resources

test('tables: rage uses follow the printed column', () => {
  const printed = [2, 2, 3, 3, 3, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 6, 6, 6, 6]
  const rage = def('barbarian').resources.find((r) => r.id === 'rage')
  printed.forEach((want, index) => {
    assert.equal(at(rage.max, index + 1), want, `barbarian level ${index + 1} has ${want} rages`)
  })
})

test('tables: monk focus points are one per level from 2', () => {
  const focus = def('monk').resources.find((r) => r.id === 'focus')
  assert.ok(focus, 'the monk has a focus pool')
  assert.equal(resourceMax(focus.max, 1), 0, 'nothing before level 2')
  for (let level = 2; level <= 20; level++) {
    assert.equal(resourceMax(focus.max, level), level, `monk level ${level} has ${level} focus points`)
  }
})

test('tables: sorcery points are the class level, from 2', () => {
  const points = def('sorcerer').resources.find((r) => r.id === 'sorcery_points')
  assert.ok(points, 'the sorcerer has sorcery points')
  assert.equal(resourceMax(points.max, 1), 0, 'nothing before level 2')
  for (let level = 2; level <= 20; level++) {
    assert.equal(resourceMax(points.max, level), level, `sorcerer level ${level} has ${level} points`)
  }
})

test('tables: lay on hands is five points per paladin level', () => {
  const pool = def('paladin').resources.find((r) => r.id === 'lay_on_hands')
  for (let level = 1; level <= 20; level++) {
    assert.equal(resourceMax(pool.max, level), level * 5, `paladin level ${level} has ${level * 5} points`)
  }
})

test('tables: second wind and channel divinity use counts', () => {
  const wind = [2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4]
  const second = def('fighter').resources.find((r) => r.id === 'second_wind')
  assert.ok(second, 'the fighter has Second Wind')
  wind.forEach((want, index) => {
    assert.equal(resourceMax(second.max, index + 1), want,
      `fighter level ${index + 1} has ${want} uses of Second Wind`)
  })

  const channel = def('cleric').resources.find((r) => r.id === 'channel_divinity')
  const clericRows = [0, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 4, 4, 4]
  for (let level = 2; level <= 20; level++) {
    assert.equal(resourceMax(channel.max, level), clericRows[level - 1], `cleric level ${level} channel divinity`)
  }
})

// ------------------------------------------------- what the pack actually does

/** Drop the subclass pick, so nothing is granted beside the printed column. */
function withoutSubclass(doc, content) {
  const picks = { ...doc.picks }
  for (const node of allNodes(doc, content)) {
    if (node.kind === 'subclass') delete picks[node.id]
  }
  return { ...doc, picks }
}


function character(klass, level) {
  return fillChoices(blankCharacter(content, {
    name: 'T',
    classes: [{ classId: `${PACK}:${klass}`, level }],
    abilities: { str: 12, dex: 12, con: 12, int: 12, wis: 16, cha: 14 },
  }), content)
}

test('tables: filling a class to level 20 lands exactly on the prepared column', () => {
  for (const [klass, printed] of Object.entries(PREPARED)) {
    for (let level = 1; level <= 20; level++) {
      // No subclass: this test is about the printed *prepared* column, and a
      // domain or patron that grants spells would add entries beside the column
      // (and make picks spent on the same spell redundant, by design).
      const doc = withoutSubclass(character(klass, level), content)

      const ready = preparedLevelled(doc, content).againstCap.length
      assert.equal(ready, printed[level - 1],
        `${klass} level ${level} has ${printed[level - 1]} spells ready, sheet says ${ready}`)
    }
  }
})

test('tables: the cantrip column is exactly what the sheet knows', () => {
  for (const [klass, printed] of Object.entries(CANTRIPS)) {
    for (let level = 1; level <= 20; level++) {
      const doc = character(klass, level)
      const got = knownSpells(doc, content).filter((spell) => spell.level === 0).length
      assert.equal(got, printed[level - 1], `${klass} level ${level} knows ${printed[level - 1]} cantrips`)
    }
  }
})

test('tables: Mystic Arcanum adds one spell of each level, outside the cap', () => {
  const doc = character('warlock', 17)
  const { againstCap, beyond } = preparedLevelled(doc, content)
  const cap = derive(doc, content).spellcasting.preparedCount

  // `beyond` is everything always prepared, and since b47 that includes the
  // patron's granted table (a Fiend warlock at 17 has ten of them). The arcanum
  // is the part above the pact ladder, so that is what this test pins.
  assert.deepEqual(beyond.map((spell) => spell.level).filter((level) => level >= 6).sort(), [6, 7, 8, 9],
    'one spell of each arcanum level, always ready')
  assert.ok(againstCap.length <= cap,
    `${againstCap.length} pact spells must fit the cap of ${cap}`)
  assert.equal(againstCap.length, 14, 'and the pact list is the printed 14')
})
